"""Правила PlayNewGame поверх зон crew.

Жёсткий инвариант спецификации (docs/SPEC.md, раздел 1): в картриджах нет тяжёлых движков и библиотек —
только TypeScript, нативный WebGL2 и Web Audio. Хук не даёт их подтянуть:
  - правка или запись `package.json` (любого), в которой появляется запрещённый пакет;
  - `npm|pnpm|yarn|bun install|i|add …` с запрещённым пакетом в команде оболочки;
  - патч Codex (`apply_patch`), добавляющий такой пакет в `package.json`.
Список — `custom.forbidden_packages` в roles.json: имя целиком или префикс с `/` на конце (`@babylonjs/`).

Ещё: руками не пишется в сборочные папки на любой глубине (`custom.build_dirs`: `node_modules/`, `dist/`…) —
`always_denied_dirs` набора считает пути только от корня, а пакетов и игр в монорепозитории много.
Тесты — project_tests/test_rules.py. Только API ctx (без crewlib): обновление набора не должно ломать правила.
"""
import re

INSTALL = re.compile(
    r"\b(?:npm|pnpm|yarn|bun)(?:\.cmd|\.ps1)?\s+((?:[^;&|\n]*?\s)?(?:i|in|install|add)\b[^;&|\n]*)", re.I)
JSON_KEY = re.compile(r"\"(@?[A-Za-z0-9._\-]+(?:/[A-Za-z0-9._\-]+)?)\"\s*:")
PATCH_FILE = re.compile(r"^\*\*\* (?:Add|Update) File: (.+)$", re.M)


def _forbidden(ctx) -> list[str]:
    items = ctx.custom.get("forbidden_packages") or []
    return [str(x).strip().lower() for x in items if str(x).strip()]


def _hit(name: str, banned: list[str]) -> str | None:
    n = name.strip().lower()
    for b in banned:
        if (b.endswith("/") and n.startswith(b)) or n == b:
            return name
    return None


def _pkg_name(token: str) -> str:
    """`three@0.160` → `three`, `@pixi/app@7` → `@pixi/app`, `npm:three` → `three`."""
    t = token.strip("'\"")
    if t.startswith("npm:"):
        t = t[4:]
    if t.startswith("@"):
        head, _, rest = t[1:].partition("@")
        return "@" + head
    return t.split("@", 1)[0]


def _shell_hits(cmd: str, banned: list[str]) -> list[str]:
    hits = []
    for m in INSTALL.finditer(cmd):
        for tok in m.group(1).split():
            if tok.startswith("-") or tok.lower() in ("i", "in", "install", "add"):
                continue
            name = _pkg_name(tok)
            if name and _hit(name, banned):
                hits.append(name)
    return hits


def _json_hits(text: str, banned: list[str]) -> list[str]:
    return [k for k in JSON_KEY.findall(text or "") if _hit(k, banned)]


def _new_text(args: dict) -> str:
    """Новый текст правки или записи: Claude Code, Antigravity и Codex называют поля по-разному."""
    parts = []
    for key in ("content", "Content", "CodeContent", "new_string", "Replacement", "ReplacementContent"):
        v = args.get(key)
        if isinstance(v, str):
            parts.append(v)
    for key in ("edits", "Edits", "ReplacementChunks"):
        for e in args.get(key) or []:
            if isinstance(e, dict):
                for k in ("new_string", "Replacement", "ReplacementContent"):
                    if isinstance(e.get(k), str):
                        parts.append(e[k])
    return "\n".join(parts)


def _is_package_json(path) -> bool:
    return str(path or "").replace("\\", "/").rsplit("/", 1)[-1].lower() == "package.json"


def _reason(names: list[str]) -> str:
    uniq = ", ".join(dict.fromkeys(names))
    return (f"Запрещённая зависимость: {uniq}. Спецификация (docs/SPEC.md, раздел 1) запрещает тяжёлые движки и "
            f"библиотеки — только TypeScript, нативный WebGL2 и Web Audio. Нужна утилита — напиши её в proc-kit "
            f"(`[ASK]` для `prockit`); считаешь пакет необходимым — `[ASK]` для `core` и `manager`.")


def _build_dir(ctx, path) -> str | None:
    dirs = {str(d).casefold() for d in ctx.custom.get("build_dirs") or []}
    raw = str(path or "")
    try:  # сегменты считаем от корня проекта: папка самого репозитория может называться как угодно
        raw = ctx.normalize_path(raw).relative_to(ctx.root).as_posix() if raw else raw
    except (ValueError, TypeError, AttributeError):
        pass
    segs = raw.replace("\\", "/").split("/")[:-1]
    return next((s for s in segs if s.casefold() in dirs), None)


def _build_reason(seg: str) -> str:
    return (f"`{seg}/` — сборочная папка: её пишут сборка и npm, не руками. Правь исходники и пересобери "
            f"(`npm run build`).")


def check(ctx):
    tool, args = ctx.tool, ctx.args or {}
    if tool in ("Write", "Edit", "MultiEdit"):
        seg = _build_dir(ctx, args.get("file_path"))
        if seg:
            return _build_reason(seg)
    if tool == "apply_patch":
        patch = str(args.get("input") or args.get("patch") or args.get("command") or "")
        for p in re.findall(r"^\*\*\* (?:Add|Update|Delete) File: (.+)$", patch, re.M):
            seg = _build_dir(ctx, p)
            if seg:
                return _build_reason(seg)
    banned = _forbidden(ctx)
    if not banned:
        return None
    if tool in ("Write", "Edit", "MultiEdit") and _is_package_json(args.get("file_path")):
        hits = _json_hits(_new_text(args), banned)
        return _reason(hits) if hits else None
    if tool in ("Bash", "PowerShell", "shell", "shell_command", "exec_command"):
        raw = args.get("command") if "command" in args else args.get("cmd")
        cmd = " ".join(map(str, raw)) if isinstance(raw, list) else str(raw or "")
        hits = _shell_hits(cmd, banned)
        return _reason(hits) if hits else None
    if tool == "apply_patch":
        patch = str(args.get("input") or args.get("patch") or args.get("command") or "")
        if any(_is_package_json(p) for p in PATCH_FILE.findall(patch)):
            added = "\n".join(line[1:] for line in patch.splitlines() if line.startswith("+"))
            hits = _json_hits(added, banned)
            return _reason(hits) if hits else None
    return None
