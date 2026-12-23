"""Общая логика crew: конфиг ролей, зоны записи, брони редакторов."""
import json
import os
import re
import tempfile
from pathlib import Path

from messages import t as _t

def root() -> Path:
    env = os.environ.get("CREW_ROOT")
    return Path(env) if env else Path(__file__).resolve().parents[3]


def _merge_roles_cfg(base: dict, overlay: dict) -> dict:
    """Наложить roles.agy.json поверх roles.json: зоны/редакторы наследуются, поля ролей мёрджатся по имени."""
    out = dict(base)
    for k, v in overlay.items():
        if k == "roles" and isinstance(v, dict) and isinstance(base.get("roles"), dict):
            roles = {r: dict(spec) if isinstance(spec, dict) else spec for r, spec in base["roles"].items()}
            for r, spec in v.items():
                if r in roles and isinstance(roles[r], dict) and isinstance(spec, dict):
                    roles[r] = {**roles[r], **spec}
                else:
                    roles[r] = spec
            out["roles"] = roles
        elif k in ("deny_tools", "hook_tools", "custom") and isinstance(v, dict) and isinstance(base.get(k), dict):
            out[k] = {**base[k], **v}
        else:
            out[k] = v
    return out


def read_cli_roles(root: Path, cli: str) -> tuple[dict | None, str | None]:
    """(оверлей, ошибка) для необязательного `.claude/crew/roles.<cli>.json` (например roles.agy.json, roles.codex.json)."""
    if cli == DEFAULT_CLI or cli not in CLIS:
        return None, None
    return _read_json_obj(root / f".claude/crew/roles.{cli}.json")


def read_agy_roles(root: Path) -> tuple[dict | None, str | None]:
    """(оверлей, ошибка) для необязательного `.claude/crew/roles.agy.json`."""
    return read_cli_roles(root, "agy")


def load_config(root: Path, cli: str | None = None) -> dict:
    with open(root / ".claude/crew/roles.json", encoding="utf-8-sig") as f:  # BOM: Блокнот, PowerShell 5.1
        base = json.load(f)
    if cli and cli != DEFAULT_CLI and cli in CLIS:
        overlay, err = read_cli_roles(root, cli)
        if err:
            raise ValueError(f"roles.{cli}.json: {err}")
        if overlay:
            return _merge_roles_cfg(base, overlay)
    return base


def _read_json_obj(path: Path) -> tuple[dict | None, str | None]:
    try:
        text = path.read_text(encoding="utf-8-sig")  # utf-8-sig: PowerShell 5.1 пишет BOM
    except FileNotFoundError:
        return None, None
    except OSError as e:
        return None, str(e)
    try:
        data = json.loads(text)
    except ValueError as e:
        return None, f"не JSON: {e}"
    if not isinstance(data, dict):
        return None, "ожидается JSON-объект"
    return data, None


def read_local(root: Path, cli: str | None = None) -> tuple[dict | None, str | None]:
    """(конфиг, ошибка) для `.claude/crew/local.json` (при cli='agy'|'codex' поверх накладывается `local.<cli>.json`):
    (None, None) — файлов нет, (None, текст) — файл битый. `roles` из local.<cli>.json заменяет список ролей,
    `mcp` и `path_map` дополняют базовые."""
    base, err = _read_json_obj(root / ".claude/crew/local.json")
    if err:
        return None, err
    if not cli or cli == DEFAULT_CLI or cli not in CLIS:
        return base, None
    extra, err = _read_json_obj(root / f".claude/crew/local.{cli}.json")
    if err:
        return None, f"local.{cli}.json: {err}"
    if extra is None:
        return base, None
    if base is None:
        return extra, None
    merged = dict(base)
    for k, v in extra.items():
        if k in ("mcp", "path_map") and isinstance(v, dict) and isinstance(base.get(k), dict):
            merged[k] = {**base[k], **v}
        else:
            merged[k] = v
    return merged, None


def local_config(root: Path, cli: str | None = None) -> dict | None:
    """Машинный конфиг `.claude/crew/local.json` (и `local.<cli>.json` при cli!='claude') или None."""
    return read_local(root, cli)[0]


_URI_PREFIXES = ("file://",)


def native_path(raw: str, platform: str, path_map: dict) -> str:
    """Путь из инструмента (Windows-вид, file://, Git Bash /c/...) → путь в нотации платформы
    (`os.name`: "posix" или "nt") с прямыми слешами. path_map: префикс хоста → префикс в среде Claude."""
    p = raw
    for prefix in _URI_PREFIXES:
        if p.startswith(prefix):
            p = p[len(prefix):]
            break
    if re.match(r"^/[A-Za-z]:[\\/]", p):  # file:///C:/...
        p = p[1:]
    p = p.replace("\\", "/")
    for host, env in sorted(path_map.items(), key=lambda kv: len(kv[0]), reverse=True):
        h = host.replace("\\", "/").rstrip("/")
        if p.casefold() == h.casefold() or p.casefold().startswith(h.casefold() + "/"):
            p = env.replace("\\", "/").rstrip("/") + p[len(h):]
            break
    if platform == "nt":
        m = re.match(r"^/([A-Za-z])(?=/|$)", p)  # /c/... из Git Bash
        if m:
            p = m.group(1).upper() + ":" + (p[2:] or "/")
    return p


def path_map(root: Path) -> dict:
    """path_map из local.json: только строковые пары, остальное отброшено."""
    raw = (local_config(root) or {}).get("path_map")
    return {k: v for k, v in raw.items() if isinstance(k, str) and isinstance(v, str)} if isinstance(raw, dict) else {}


def normalize_path(raw: str, root: Path, cwd: Path) -> Path | None:
    """Абсолютный путь, куда реально ляжет файл (относительный — от cwd), симлинки раскрыты."""
    if not raw:
        return None
    p = native_path(raw, os.name, path_map(root))
    if os.name != "nt" and re.match(r"^[A-Za-z]:/", p):
        return Path(p)  # Windows-путь без соответствия в path_map: вне проекта, в зоны не попадёт
    if not os.path.isabs(p):
        p = os.path.join(str(cwd), p)
    # симлинки: проверяется место, куда запись реально попадёт
    resolved = os.path.realpath(os.path.normpath(p))
    real_root = os.path.realpath(root)
    if _key(resolved) == _key(real_root) or _key(resolved).startswith(_key(real_root) + "/"):
        resolved = str(root) + resolved[len(real_root):]
    return Path(resolved)


def _key(path) -> str:
    # /c — смонтированный диск Windows, на Windows регистр тоже не различается; разделители приводятся к /
    return str(path).replace("\\", "/").casefold().rstrip("/")


def _within(path: Path, base: Path) -> bool:
    p, b = _key(path), _key(base)
    return p == b or p.startswith(b + "/")


def _zones(cfg: dict, root: Path):
    for role, spec in cfg["roles"].items():
        for z in spec["zones"]:
            yield root / z, role
        if cfg.get("sandbox"):
            yield root / cfg["sandbox"] / role, role  # песочница роли
        if cfg.get("plans"):
            yield root / cfg["plans"] / role, role  # спеки и планы superpowers этой роли


def zone_owner(path: Path, cfg: dict, root: Path) -> str | None:
    best, owner = -1, None
    for base, role in _zones(cfg, root):
        if _within(path, base) and len(base.parts) > best:
            best, owner = len(base.parts), role
    return owner


SCHEMA = 2  # версия схемы roles.json, которую знает этот набор (нет ключа schema = 1, это 0.1.x)


def command_name(cfg: dict) -> str:
    """Имя команды проекта (roles.json "command"), по умолчанию crew."""
    return cfg.get("command") or "crew"


def guide_ref(cfg: dict) -> str:
    """Куда слать за настройкой машины: roles.json "onboarding" или раздел «Машина» GUIDE.md ai-crew."""
    return cfg.get("onboarding") or _t("guide.default", cfg.get("lang"))


POWERS = ("release_any_lock", "auto_memory", "set_ready", "set_done")
EFFORTS = ("low", "medium", "high", "xhigh", "max")  # флаг --effort / model_reasoning_effort (roles.<r>.effort)
CLIS = ("claude", "agy", "codex")
OVERLAY_CLIS = ("agy", "codex")
DEFAULT_CLI = "claude"
_DEFAULT_POWERS = {"manager": {"release_any_lock"}, "harness": {"auto_memory"}}  # конфиг без powers = 0.1.x


def default_cli(cfg: dict | None = None, local: dict | None = None, cli_override: str | None = None,
                root: Path | None = None) -> str:
    """Активный движок по умолчанию: --cli / CREW_CLI > local.json > roles.json > единственный local.<cli>.json > claude."""
    for cand in (cli_override, (local or {}).get("cli"), (cfg or {}).get("cli")):
        if cand in CLIS:
            return cand
    if root is not None and local is None and not (root / ".claude/crew/local.json").exists():
        found = [c for c in OVERLAY_CLIS if (root / f".claude/crew/local.{c}.json").is_file()]
        if len(found) == 1:
            return found[0]
    return DEFAULT_CLI


def role_cli(role: str, cfg: dict, local: dict | None = None, cli_override: str | None = None) -> str:
    """Движок роли: явный --cli > roles.<r>.cli > local.cli > roles.json cli > claude."""
    if cli_override in CLIS:
        return cli_override
    spec = (cfg.get("roles") or {}).get(role) or {}
    if isinstance(spec, dict) and spec.get("cli") in CLIS:
        return spec["cli"]
    return default_cli(cfg, local)


def powers(role: str, cfg: dict) -> set[str]:
    """Особые права роли: явный roles.<r>.powers, иначе по имени (manager, harness)."""
    spec = (cfg.get("roles") or {}).get(role) or {}
    if isinstance(spec.get("powers"), list):
        return set(spec["powers"])
    return set(_DEFAULT_POWERS.get(role, set()))


def roles_with(power: str, cfg: dict) -> list[str]:
    return [r for r in cfg.get("roles") or {} if power in powers(r, cfg)]


def addressee(power: str, cfg: dict, with_user: bool = False) -> str:
    """Кому писать по вопросу этого права: «`a`, `b`» (с with_user — «… или пользователь»), без ролей — пользователь."""
    lang = cfg.get("lang")
    roles = ", ".join(f"`{r}`" for r in roles_with(power, cfg))
    if not roles:
        return _t("who.user", lang)
    return _t("who.or_user", lang, roles=roles) if with_user else roles


def memory_dir(root: Path) -> Path:
    """Автопамять Claude Code проекта: <CLAUDE_CONFIG_DIR или ~/.claude>/projects/<путь корня: не буквы и цифры — '-'>/memory."""
    conf = os.environ.get("CLAUDE_CONFIG_DIR") or os.path.join(os.path.expanduser("~"), ".claude")
    return Path(os.path.realpath(conf)) / "projects" / re.sub(r"[^A-Za-z0-9]", "-", str(root)) / "memory"


def check_write(role: str, path: Path, cfg: dict, root: Path) -> str | None:
    name = path.name.casefold()
    if any(name.endswith(s.casefold()) for s in cfg.get("denied_suffixes", [])) \
            or any(_within(path, root / d) for d in cfg.get("always_denied_dirs", [])):
        return _t("zone.denied_all", cfg.get("lang"))
    if any(_within(path, root / s) for s in cfg.get("shared_paths", [])):
        return None
    if not _within(path, root) and _within(path, Path(os.path.realpath(tempfile.gettempdir()))):
        return None  # временные файлы (например текст комментария в issue)
    if "auto_memory" in powers(role, cfg) and _within(path, memory_dir(root)):
        return None  # автопамять одна на проект, лежит вне его; пишет роль с auto_memory (остальным crew её выключает)
    owner = zone_owner(path, cfg, root)
    if owner == role:
        return None
    if owner:
        return _t("zone.foreign", cfg.get("lang"), owner=owner)
    return _t("zone.none", cfg.get("lang"), keeper=addressee("auto_memory", cfg))


STALE_LOCK_SECONDS = 10  # замок держится миллисекунды; старше — брошен упавшим процессом
LOCK_TIMEOUT_SECONDS = 15


def _lock_paths(resource: str, root: Path) -> tuple[Path, Path]:
    d = root / ".claude/crew/locks"
    d.mkdir(parents=True, exist_ok=True)
    return d / f"{resource}.json", d / f"{resource}.lockdir"


def _read_record(path: Path) -> dict | None:
    try:
        rec = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    ok = (isinstance(rec, dict) and isinstance(rec.get("owner"), str) and rec["owner"]
          and all(isinstance(rec.get(k), (int, float)) for k in ("acquired_at", "renewed_at")))
    return rec if ok else None


def _write_record(path: Path, rec: dict | None) -> None:
    if rec is None:
        path.unlink(missing_ok=True)
        return
    import time
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(rec), encoding="utf-8")
    for attempt in range(10):  # Windows: антивирус или индексатор на миг держат файл
        try:
            os.replace(tmp, path)
            return
        except PermissionError:
            if attempt == 9:
                raise
            time.sleep(0.05)


class _DirLock:
    """Переносимый замок (Linux и Windows): атомарное создание каталога. Брошенный снимается по возрасту."""

    def __init__(self, path: Path):
        self.path = path

    def __enter__(self):
        import time
        deadline = time.monotonic() + LOCK_TIMEOUT_SECONDS
        while True:
            try:
                os.mkdir(self.path)
                return self
            except (FileExistsError, PermissionError):  # PermissionError: Windows, каталог в процессе удаления
                pass
            try:
                if time.time() - os.stat(self.path).st_mtime > STALE_LOCK_SECONDS:
                    os.rmdir(self.path)
                    continue
            except OSError:
                pass
            if time.monotonic() > deadline:
                raise TimeoutError(f"замок {self.path} занят дольше {LOCK_TIMEOUT_SECONDS} с")
            time.sleep(0.02)

    def __exit__(self, *exc):
        try:
            os.rmdir(self.path)
        except OSError:
            pass


def _now(now: float | None) -> float:
    import time
    return time.time() if now is None else now


def acquire(resource: str, role: str, cfg: dict, root: Path, now: float | None = None) -> dict | None:
    now = _now(now)
    rec_path, lock_path = _lock_paths(resource, root)
    with _DirLock(lock_path):
        rec = _read_record(rec_path)
        if rec and rec["owner"] != role and now - rec["renewed_at"] < cfg.get("ttl_seconds", 600):
            return rec
        if rec and rec["owner"] == role:
            rec["renewed_at"] = now
        else:
            rec = {"owner": role, "acquired_at": now, "renewed_at": now}
        _write_record(rec_path, rec)
        return None


def release(resource: str, role: str | None, root: Path, lang: str | None = None, cfg: dict | None = None) -> str:
    """Снять бронь: свою, а с правом release_any_lock (без cfg — роль manager, как в 0.1.x) — любую."""
    rec_path, lock_path = _lock_paths(resource, root)
    with _DirLock(lock_path):
        rec = _read_record(rec_path)
        if not rec:
            return _t("lock.free", lang, editor=resource)
        may_any = "release_any_lock" in powers(role, cfg) if cfg is not None and role else role == "manager"
        if role is not None and not may_any and rec["owner"] != role:
            lead = addressee("release_any_lock", cfg, with_user=True) if cfg is not None else _t("who.or_user", lang, roles="`manager`")
            return _t("lock.foreign", lang, editor=resource, owner=rec["owner"], lead=lead)
        _write_record(rec_path, None)
        return _t("lock.released", lang, editor=resource, owner=rec["owner"])


def lock_status(resource: str, cfg: dict, root: Path, now: float | None = None) -> dict | None:
    rec_path, lock_path = _lock_paths(resource, root)
    with _DirLock(lock_path):  # на Windows os.replace падает, если файл открыт на чтение другим процессом
        rec = _read_record(rec_path)
    if rec:
        rec["expired"] = _now(now) - rec["renewed_at"] >= cfg.get("ttl_seconds", 600)
    return rec


def busy_text(editor: str, rec: dict, lang: str | None) -> str:
    import time
    hhmm = lambda ts: time.strftime("%H:%M", time.localtime(ts))  # noqa: E731
    return _t("hook.busy", lang, editor=editor, owner=rec["owner"], since=hhmm(rec["acquired_at"]), renewed=hhmm(rec["renewed_at"]))


def acquire_many(resources: list[str], role: str, cfg: dict, root: Path,
                 now: float | None = None) -> tuple[str | None, dict | None, list[str]]:
    """Взять несколько броней в одном порядке у всех ролей (по имени). Занята одна — снять взятые этим вызовом
    впервые (продлённые свои остаются) и вернуть (занятая, её запись, []); иначе (None, None, взятые впервые)."""
    taken = []
    for name in sorted(set(resources)):
        prev = lock_status(name, cfg, root, now)
        busy = acquire(name, role, cfg, root, now)
        if busy:
            for t in taken:
                release(t, role, root, cfg.get("lang"), cfg)
            return name, busy, []
        if not (prev and prev["owner"] == role):
            taken.append(name)
    return None, None, taken


# --- правила проекта (.claude/crew/project_rules.py) ---------------------------------------------

RULES_FILE = ".claude/crew/project_rules.py"


def load_rules(root: Path):
    """Модуль project_rules.py проекта или None, если файла нет. Ошибки импорта — наружу."""
    import importlib.util
    path = root / RULES_FILE
    if not path.exists():
        return None
    spec = importlib.util.spec_from_file_location("crew_project_rules", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def rules_call_style(fn) -> str:
    """Как звать check: "ctx" — check(ctx) (ровно один обязательный параметр), "legacy" — check(tool, args, role,
    cfg) из 0.1.x (принимает четыре позиционных аргумента). Иначе TypeError."""
    import inspect
    sig = inspect.signature(fn)
    required = [p for p in sig.parameters.values()
                if p.kind in (p.POSITIONAL_ONLY, p.POSITIONAL_OR_KEYWORD) and p.default is p.empty]
    if len(required) == 1:
        return "ctx"
    try:
        sig.bind(None, None, None, None)
        return "legacy"
    except TypeError:
        raise TypeError(f"check{sig}: expected check(ctx) or check(tool, args, role, cfg)") from None


class RuleContext:
    """Что правило проекта получает в check(ctx): вызов, конфиг и стабильные операции набора."""

    def __init__(self, tool: str, args: dict, role: str, cfg: dict, root: Path, cwd: Path, now: float | None = None):
        self.tool, self.args, self.role, self.cfg, self.root, self.cwd = tool, args, role, cfg, root, cwd
        self._now = now
        self.taken: list[str] = []  # брони, взятые за этот вызов впервые — снимаются при отказе

    @property
    def lang(self) -> str | None:
        return self.cfg.get("lang")

    @property
    def custom(self) -> dict:
        return self.cfg.get("custom") or {}

    def acquire(self, *editors: str) -> str | None:
        """Взять брони (одну или несколько); занята хоть одна — ни одной новой не взято, вернуть причину отказа."""
        name, rec, new = acquire_many(list(editors), self.role, self.cfg, self.root, self._now)
        if name:
            return busy_text(name, rec, self.lang)
        self.taken += [e for e in new if e not in self.taken]
        return None

    def lock_status(self, editor: str) -> dict | None:
        return lock_status(editor, self.cfg, self.root, self._now)

    def normalize_path(self, raw: str, base: Path | None = None) -> Path | None:
        return normalize_path(raw, self.root, base or self.cwd)

    def check_write(self, raw: str) -> str | None:
        path = self.normalize_path(raw)
        return check_write(self.role, path, self.cfg, self.root) if path else None

    def rollback(self) -> None:
        for name in self.taken:
            release(name, self.role, self.root, self.lang, self.cfg)
        self.taken = []
