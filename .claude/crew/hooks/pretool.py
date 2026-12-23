#!/usr/bin/env python3
"""PreToolUse-хук crew: зоны записи ролей и брони редакторов (`editors` в roles.json). Без CREW_ROLE ничего не делает.

Расширение проекта — `.claude/crew/project_rules.py` (необязательно):
    check(ctx) -> str | None                            причина отказа или None; ctx — crewlib.RuleContext
                                                        (старая форма check(tool, args, role, cfg) тоже работает)
    mcp_write_paths(tool, args) -> list[str]            пути записи вызова MCP редактора (от его project_path)
"""
import ast
import json
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
import crewlib  # noqa: E402
from messages import t  # noqa: E402

FILE_TOOLS = {"Edit", "Write", "NotebookEdit"}
PATCH_TOOLS = {"apply_patch"}
SHELL_TOOLS = {"Bash", "PowerShell", "shell", "shell_command", "exec_command"}
PATCH_PATH_RE = re.compile(r"^\*\*\*\s+(?:Add File|Update File|Delete File|Move to):\s*(.+?)\s*$", re.M)
# Запись из оболочки: команда, которая пишет, или перенаправление в файл проекта редактора. Эвристика:
# ложное срабатывание лишь берёт бронь, как Edit/Write. Слова в кавычках (текст коммита) — не команды.
WRITE_CMD = re.compile(r"\bsed\s+(?:-\w*i|--in-place)|\bperl\s+-\w*i|\btee\b|(?<![-.])\b(?:cp|mv|rm|rmdir|touch|mkdir|ln|install|"
                       r"truncate|dd|patch|unzip|rsync)\b|\bnode\b|"
                       r"\bgit\s+(?:checkout|restore|stash|reset|clean|apply|mv|rm)\b|"
                       r"\b(?:Set-Content|Add-Content|Out-File|Copy-Item|Move-Item|Remove-Item|New-Item)\b", re.I)
PY_WRITE_API = re.compile(r"open\([^)]*['\"][wax]b?\+?['\"]|\.write_(?:text|bytes)\(|\bshutil\.(?:copy\w*|move|rmtree)\b|"
                          r"\bos\.(?:remove|unlink|rename|replace|rmdir|makedirs|mkdir)\b|\.(?:unlink|rmdir|touch|mkdir|rename)\(")
PYTHON = re.compile(r"\bpython3?\b", re.I)
QUOTED = re.compile(r"'[^']*'|\"(?:[^\"\\]|\\.)*\"")
REDIRECT = re.compile(r"(?<![<>&\d])\d?>>?\s*([^\s;&|<>]+)")
ASSIGN = re.compile(r"(?<![\w$])([A-Za-z_]\w*)=(\"[^\"]*\"|'[^']*'|[^\s;&|<>]*)")
VAR = re.compile(r"\$(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))")
HEREDOC_BODY = re.compile(r"<<-?\s*(['\"]?)(\w+)\1[^\n]*\n.*?^\s*\2\s*$", re.S | re.M)
CD = re.compile(r"(?<![\w.-])(?:cd|pushd)\s+(\"[^\"]*\"|'[^']*'|[^\s;&|()]+)")
NOT_RELATIVE = re.compile(r"[/\\~]|\$(?!PWD\b|\{PWD\})|[A-Za-z]:")  # абсолютный путь или неизвестная переменная
PY_INLINE = re.compile(r"\bpython3?(?:\s+-(?!c\b)[A-Za-z]+)*\s+(?:-c\b|-(?=\s|$))", re.I)  # код в самой команде
SHELL_READER = re.compile(r"(?<![\w.-])(?:(?:ba|z|da|k)?sh|pwsh|powershell)(?![\w.-])", re.I)  # bash <<EOF: тело — команды
ARG = re.compile(r"""(?:'[^']*'|"(?:[^"\\]|\\.)*"|[^\s;&|<>'"])+""")
REDIR_ANY = re.compile(r"\d*(?:>>?|<)&?\s*[^\s;&|<>]*")
LAST_TARGET = {"cp", "ln", "install", "rsync"}  # пишут только в последний аргумент
ARGS_ELSEWHERE = re.compile(r"\bxargs\b|\bparallel\b|(?<![\w-])-exec(?:dir)?\b")  # аргументы придут из конвейера


def _blank(text: str) -> str:
    return re.sub(r"[^\n]", " ", text)


def _join_lines(text: str) -> str:
    """Перенос строки через «\\» — одна команда; длина та же."""
    return text.replace("\\\n", "  ")


def _code_out(cmd: str) -> str:
    """Тело heredoc — текст или код другого языка (python, заметка для cat), не команды оболочки; кроме тела, которое
    читает сама оболочка (bash <<EOF, cat <<EOF | sh). Длина и строки сохраняются: позиции совпадают с командой."""
    def body(m: re.Match) -> str:
        line = cmd[cmd.rfind("\n", 0, m.start()) + 1:m.start()] + m.group(0).split("\n", 1)[0]
        return m.group(0) if SHELL_READER.search(line) else _blank(m.group(0))
    return HEREDOC_BODY.sub(body, cmd)


def _shell_text(cmd: str) -> str:
    """Команда как её видит оболочка: без кода heredoc и без строк в кавычках (текст коммита — не команды)."""
    return QUOTED.sub(lambda m: _blank(m.group(0)), _code_out(cmd))


def _dir_first(name: str, opt: str) -> bool:
    """Флаг, после которого цель — не последний аргумент: -t DIR (и в связке -rt) у cp/ln/install, install -d,
    rsync --remove-source-files (удаляет источник). У rsync -t — сохранить время, не цель."""
    if opt.startswith("--"):
        return opt.startswith(("--target", "--remove-source"))
    flags = opt[1:]
    return ("t" in flags and name != "rsync") or (name == "install" and "d" in flags)


def _targets_write(cmd: str, shell: str, in_project) -> bool:
    """Команда записи пишет в проект: смотрим её цели. У cp, ln, install, rsync — последний аргумент (cp из проекта
    в scratchpad — чтение проекта), у остальных (mv, rm, sed -i, tee…) — все. Цель неизвестна (переменная, аргументы
    из конвейера через xargs или find -exec, их нет совсем) — считаем записью: ложная бронь лучше пропуска."""
    cmd, shell = _join_lines(cmd), _join_lines(shell)
    for m in WRITE_CMD.finditer(shell):
        name = m.group(0).split()[0].casefold()
        if name in ("git", "node"):
            return True
        if ARGS_ELSEWHERE.search(re.split(r"[\n;|&]", shell[:m.start()])[-1]):
            return True
        end = re.search(r"[\n;|&]", shell[m.end():])
        text = REDIR_ANY.sub(" ", cmd[m.end():m.end() + end.start() if end else len(cmd)])
        tokens = [t for t in ARG.findall(text) if t != "--"]
        args = [t.strip("'\"") for t in tokens if not t.startswith("-")]
        opts = [t for t in tokens if t.startswith("-")]
        if not args:
            if name == "tee":
                continue
            return True
        if name == "dd":
            targets = [a for a in args if a.startswith("of=")]
        elif name in LAST_TARGET and not any(_dir_first(name, o) for o in opts):
            targets = args[-1:]
        else:
            targets = args
        if any("$" in a or "`" in a or a == "{}" or in_project(a) for a in targets):
            return True
    return False


def _expand_vars(cmd: str) -> str:
    """Подставить переменные, заданные в самой команде (P=game/…; cat a > $P/x), — иначе цель записи не видна."""
    shell = HEREDOC_BODY.sub(" ", cmd)  # присваивания в коде heredoc (python и т. п.) — не переменные оболочки
    values = {m.group(1): m.group(2).strip("'\"") for m in ASSIGN.finditer(shell)}
    return VAR.sub(lambda m: values.get(m.group(1) or m.group(2), m.group(0)), cmd) if values else cmd


def _acquire(editor: str, role: str, cfg: dict, root: Path, now) -> str | None:
    rec = crewlib.acquire(editor, role, cfg, root, now)
    return crewlib.busy_text(editor, rec, cfg.get("lang")) if rec else None


def _project_ref(spec: dict) -> re.Pattern:
    """Упоминание проекта редактора в команде, кроме служебных папок (ignore_dirs)."""
    proj = re.escape(spec["project_path"].strip("/\\")).replace("/", r"[/\\]+")
    # граница пути: «Game» — это Game/…, ./Game, /abs/Game, но не gameplay, endgame или game_ideas
    return re.compile(r"(?<![\w.-])" + proj + r"(?![\w-])(?:[/\\]+([A-Za-z0-9_.-]+))?", re.I)


def _segments(cmd: str, inside: bool, in_project) -> list[tuple[bool, str]]:
    """Части команды между cd с признаком «выполняется в папке проекта». cd внутри heredoc — код, не оболочка."""
    bodies = [m.span() for m in HEREDOC_BODY.finditer(cmd)]
    parts, start = [], 0
    for m in CD.finditer(cmd):
        if any(a <= m.start() < b for a, b in bodies):
            continue
        parts.append((inside, cmd[start:m.start()]))
        target = m.group(1).strip("'\"")
        if in_project(target):
            inside = True
        elif NOT_RELATIVE.match(target):
            inside = False  # ушли из проекта; относительный cd (Scripts, ..) оставляет, где были
        start = m.end()
    parts.append((inside, cmd[start:]))
    return parts


def _writes_here(part: str) -> bool:
    """Часть команды выполняется в папке проекта: запись по относительному пути — запись в проект."""
    shell = _join_lines(_shell_text(part))  # код heredoc и строки — не оболочка
    if any(not NOT_RELATIVE.match(x) for x in REDIRECT.findall(shell)):
        return True
    for m in WRITE_CMD.finditer(shell):
        args = re.split(r"[\n;|&]", shell[m.end():], maxsplit=1)[0].split()
        if any(not (a.startswith("-") or NOT_RELATIVE.match(a) or set(a) & set("<>")) for a in args):
            return True
    if not PYTHON.search(shell):
        return False
    # код в команде (python3 - <<EOF, -c) пишет, только если вызывает запись; скрипт из файла не виден — считаем записью
    return bool(PY_WRITE_API.search(part)) if PY_INLINE.search(shell) else True


PY_SCRIPT = re.compile(r"\bpython3?(?:\.exe)?\b([^\n|;&]*)", re.I)
SCRIPT_MAX = 1_000_000
# вызовы записи: какие аргументы — куда пишут (номера позиционных; "self" — объект метода, Path(...).write_text)
_WRITE_ARGS = {"copy": (1,), "copy2": (1,), "copyfile": (1,), "copytree": (1,), "move": (0, 1), "rmtree": (0,),
               "remove": (0,), "unlink": (0,), "rmdir": (0,), "removedirs": (0,), "makedirs": (0,), "mkdir": (0,),
               "rename": (0, 1), "renames": (0, 1)}
_WRITE_METHODS = {"write_text", "write_bytes", "unlink", "rmdir", "touch", "mkdir", "rename", "symlink_to", "hardlink_to"}
# вызовы, склеивающие путь из частей: os.path.join(R, 'game', …), Path('game', …), Path(R).joinpath('game', …)
_PATH_CALLS = {"join", "joinpath", "Path", "PurePath", "PosixPath", "WindowsPath", "PurePosixPath", "PureWindowsPath"}


def _script_paths(cmd: str) -> list[str]:
    """Файлы .py, которые команда запускает интерпретатором python."""
    found = []
    for m in PY_SCRIPT.finditer(HEREDOC_BODY.sub(" ", cmd)):
        tok = next((x.strip("'\"") for x in m.group(1).split() if x.strip("'\"").lower().endswith(".py")), None)
        if tok:
            found.append(tok)
    return found


def _write_targets(call: ast.Call) -> list[ast.AST]:
    """Выражения, куда вызов пишет (путь файла или папки); пусто — вызов не пишет."""
    f, args = call.func, call.args
    name = f.id if isinstance(f, ast.Name) else f.attr if isinstance(f, ast.Attribute) else ""
    if name == "open":
        method = isinstance(f, ast.Attribute) and not (isinstance(f.value, ast.Name) and f.value.id in ("io", "codecs"))
        rest = args if method else args[1:]
        mode = next((k.value for k in call.keywords if k.arg == "mode"), rest[0] if rest else None)
        writes = isinstance(mode, ast.Constant) and isinstance(mode.value, str) and bool(set(mode.value) & set("wax+"))
        return ([f.value] if method else args[:1]) if writes else []
    if isinstance(f, ast.Attribute) and isinstance(f.value, ast.Name) and f.value.id in ("shutil", "os") \
            and name in _WRITE_ARGS:
        return [args[i] for i in _WRITE_ARGS[name] if i < len(args)]
    if isinstance(f, ast.Attribute) and name in _WRITE_METHODS:
        return [f.value]
    return []


def _cat(a: list, b: list, sep: str) -> list:
    """Склеить два ряда частей пути; None — часть, неизвестная до запуска: через неё строки не склеиваются."""
    if a and b and isinstance(a[-1], str) and isinstance(b[0], str):
        return a[:-1] + [a[-1] + sep + b[0]] + b[1:]
    return a + b


def _fold(node) -> list:
    """Части пути, который строит выражение, по порядку: 'game' + '/x', R / 'game' / 'x', os.path.join(R, 'game', 'x')."""
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return [node.value]
    if isinstance(node, ast.BinOp) and isinstance(node.op, (ast.Add, ast.Div)):
        return _cat(_fold(node.left), _fold(node.right), "" if isinstance(node.op, ast.Add) else "/")
    if not isinstance(node, ast.Call):
        return [None]
    f = node.func
    name = f.id if isinstance(f, ast.Name) else f.attr if isinstance(f, ast.Attribute) else ""
    seq = (ast.List, ast.Tuple)
    if name == "join" and isinstance(f, ast.Attribute) and isinstance(f.value, ast.Constant) \
            and isinstance(f.value.value, str):  # '/'.join(['game', 'x'])
        sep, parts = f.value.value, [e for a in node.args for e in (a.elts if isinstance(a, seq) else [a])]
    elif name in _PATH_CALLS:
        sep = "/"
        parts = ([f.value] if name == "joinpath" else []) + [
            e for a in node.args
            for e in (a.value.elts if isinstance(a, ast.Starred) and isinstance(a.value, seq) else [a])]
    else:
        return [None]
    out: list = []
    for part in parts:
        out = _cat(out, _fold(part), sep)
    return out or [None]


def _py_writes_project(code: str, in_project) -> bool:
    """Код python пишет в проект: путь проекта (строкой или через переменные) — в цели вызова записи."""
    try:
        tree = ast.parse(code)
    except (SyntaxError, ValueError, RecursionError, MemoryError):
        return in_project(code) and bool(PY_WRITE_API.search(code))
    links = []  # (цели присваивания, значение): переменная берёт путь проекта из значения
    for n in ast.walk(tree):
        if isinstance(n, (ast.Assign, ast.AnnAssign, ast.AugAssign, ast.NamedExpr)) and n.value is not None:
            links.append((n.targets if isinstance(n, ast.Assign) else [n.target], n.value))
        elif isinstance(n, (ast.For, ast.AsyncFor, ast.comprehension)):
            links.append(([n.target], n.iter))
        elif isinstance(n, (ast.With, ast.AsyncWith)):
            links += [([i.optional_vars], i.context_expr) for i in n.items if i.optional_vars is not None]
    # помощник def edit(path, …): open(path, 'w') — путь приходит аргументом вызова edit(B + '/A.cs')
    params = {n.name: [a.arg for a in n.args.posonlyargs + n.args.args] for n in ast.walk(tree)
              if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))}
    for n in ast.walk(tree):
        if isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and n.func.id in params:
            names = params[n.func.id]
            links += [([ast.Name(id=p)], a) for p, a in zip(names, n.args)]
            links += [([ast.Name(id=k.arg)], k.value) for k in n.keywords if k.arg in names]
    tainted: set[str] = set()
    try:  # путь проекта, собранный из частей: os.path.join('game', 'HM', …) — ни одна строка сама не путь проекта
        built = {id(x) for x in ast.walk(tree) if isinstance(x, (ast.BinOp, ast.Call))
                 and any(isinstance(s, str) and in_project(s) for s in _fold(x))}
    except RecursionError:
        return in_project(code) and bool(PY_WRITE_API.search(code))

    def hits(node) -> bool:
        return any(isinstance(x, ast.Name) and x.id in tainted or id(x) in built
                   or isinstance(x, ast.Constant) and isinstance(x.value, str) and in_project(x.value)
                   for x in ast.walk(node))

    changed = True
    while changed:
        changed = False
        for targets, value in links:
            names = {x.id for t in targets for x in ast.walk(t) if isinstance(x, ast.Name)} - tainted
            if names and hits(value):
                tainted |= names
                changed = True
    return any(hits(t) for n in ast.walk(tree) if isinstance(n, ast.Call) for t in _write_targets(n))


def _script_writes(cmd: str, in_project, root: Path | None, cwd: Path | None) -> bool:
    """Команда запускает скрипт из файла (вне проекта — путь проекта в команде не виден), который пишет в проект."""
    if root is None:
        return False
    for raw in _script_paths(cmd):
        path = crewlib.normalize_path(raw, root, cwd or root)
        try:
            if path is None or not path.is_file() or path.stat().st_size > SCRIPT_MAX:
                continue
            code = path.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        if _py_writes_project(code, in_project):
            return True
    return False


def _shell_writes(cmd: str, spec: dict, cwd_inside: bool = False, root: Path | None = None,
                  cwd: Path | None = None) -> bool:
    cmd = _expand_vars(cmd)
    ref = _project_ref(spec)
    ignored = {d.casefold() for d in spec.get("ignore_dirs", [])}

    def in_project(text: str) -> bool:
        return any(not sub or sub.casefold() not in ignored for sub in ref.findall(text))

    if any(inside and _writes_here(part) for inside, part in _segments(cmd, cwd_inside, in_project)):
        return True
    if PYTHON.search(cmd) and _script_writes(cmd, in_project, root, cwd):
        return True
    if not in_project(cmd):
        return False
    shell = _shell_text(cmd)
    if any(in_project(x) for x in REDIRECT.findall(_code_out(cmd))) or _targets_write(cmd, shell, in_project):
        return True
    py_arg = re.search(r"\bpython3?\b[^\n|;&]*" + ref.pattern, cmd, re.I)
    return bool(PYTHON.search(shell) and (py_arg or PY_WRITE_API.search(cmd)))


def _cwd_inside(cwd: Path, root: Path, spec: dict) -> bool:
    """Папка сессии внутри проекта редактора, но не в служебной (ignore_dirs): Bash помнит cd между вызовами."""
    base = root / spec["project_path"]
    if not crewlib._within(cwd, base):
        return False
    first = crewlib._key(cwd)[len(crewlib._key(base)):].strip("/").split("/", 1)[0]
    return first not in {d.casefold() for d in spec.get("ignore_dirs", [])}


RULES_FILE = crewlib.RULES_FILE


def _fixes_rules(tool: str, args: dict, root: Path, cwd: Path) -> bool:
    """Вызов чинит сам project_rules.py — правила к нему не применяются, иначе сломанный файл не исправить."""
    if tool in FILE_TOOLS:
        path = crewlib.normalize_path(args.get("file_path") or args.get("notebook_path") or "", root, cwd)
        return bool(path) and crewlib._key(path) == crewlib._key(root / RULES_FILE)
    return tool in SHELL_TOOLS and "project_rules.py" in str(args.get("command") or "")


def _split_agy_eager_mcp(raw_name: str, cfg: dict | None) -> tuple[str, str] | None:
    """Eager MCP tool Antigravity (`mcp_<server>_<tool>`) → (server, tool); None если не eager MCP."""
    if not raw_name.startswith("mcp_") or raw_name.startswith("mcp__"):
        return None
    rest = raw_name[4:]
    known = {"crew-bus"}
    if isinstance(cfg, dict):
        for spec in (cfg.get("roles") or {}).values():
            if isinstance(spec, dict):
                known.update(s for s in (spec.get("mcp") or []) if isinstance(s, str) and s)
        for spec in (cfg.get("editors") or {}).values():
            if isinstance(spec, dict) and isinstance(spec.get("mcp_prefix"), str) and spec["mcp_prefix"]:
                known.add(spec["mcp_prefix"])
        for tool_name in cfg.get("deny_tools") or {}:
            if isinstance(tool_name, str) and tool_name.startswith("mcp__"):
                parts = tool_name.split("__", 2)
                if len(parts) >= 3 and parts[1]:
                    known.add(parts[1])
    for srv in sorted(known, key=len, reverse=True):
        if rest.startswith(srv + "_") and len(rest) > len(srv) + 1:
            return srv, rest[len(srv) + 1:]
    if "_" in rest:
        srv, tname = rest.split("_", 1)
        if srv and tname:
            return srv, tname
    return None


def _normalize_payload(payload: dict, cfg: dict | None = None) -> tuple[str, dict, bool, str, dict]:
    """(каноническое имя инструмента, аргументы, is_agy, исходное имя, исходные аргументы).

    Antigravity присылает `toolCall: {name, args}` с именами `write_file`/`edit_file`/`run_command`/`call_mcp_tool`/
    `read_resource`/`list_resources` (или eager `mcp_<srv>_<tool>`). Приводим их к каноническому виду
    (`Write`/`Edit`/`Bash`/`mcp__<srv>__<tool>`/`ReadMcpResourceTool`), чтобы единые зоны, брони и
    `project_rules.py` работали на обоих клиентах без правок."""
    if "toolCall" not in payload:
        return payload.get("tool_name", ""), payload.get("tool_input") or {}, False, "", {}
    tc = payload.get("toolCall") or {}
    raw_name = str(tc.get("name") or "")
    raw_args = tc.get("args") if isinstance(tc.get("args"), dict) else {}
    if raw_name == "write_file":
        return "Write", {"file_path": raw_args.get("Path") or raw_args.get("path") or "", **raw_args}, True, raw_name, raw_args
    if raw_name == "edit_file":
        return "Edit", {"file_path": raw_args.get("Path") or raw_args.get("path") or "", **raw_args}, True, raw_name, raw_args
    if raw_name == "run_command":
        return "Bash", {"command": raw_args.get("CommandLine") or raw_args.get("command") or "", **raw_args}, True, raw_name, raw_args
    if raw_name == "call_mcp_tool":
        srv = str(raw_args.get("ServerName") or "")
        tname = str(raw_args.get("ToolName") or "")
        inner = raw_args.get("Arguments") if isinstance(raw_args.get("Arguments"), dict) else {}
        return f"mcp__{srv}__{tname}", inner, True, raw_name, raw_args
    if raw_name == "read_resource":
        srv = str(raw_args.get("ServerName") or raw_args.get("server") or "")
        uri = str(raw_args.get("Uri") or raw_args.get("uri") or "")
        return "ReadMcpResourceTool", {"server": srv, "uri": uri, **raw_args}, True, raw_name, raw_args
    eager = _split_agy_eager_mcp(raw_name, cfg)
    if eager:
        srv, tname = eager
        return f"mcp__{srv}__{tname}", raw_args, True, raw_name, raw_args
    return raw_name, raw_args, True, raw_name, raw_args


def _agy_guards(tool: str, raw_name: str, raw_args: dict, role: str, cfg: dict, root: Path, cwd: Path) -> str | None:
    """Дополнительные проверки для Antigravity (в пару к --settings): изоляция MCP роли, deny_tools, private_read."""
    lang = cfg.get("lang")
    mcp_raw = raw_name in ("call_mcp_tool", "read_resource", "list_resources")
    is_mcp = mcp_raw or tool.startswith("mcp__")
    if role not in cfg["roles"]:
        if is_mcp or raw_name == "read_file":
            return t("hook.unknown_role", lang, role=role, cmd=crewlib.command_name(cfg))
        return None
    if is_mcp:
        if mcp_raw:
            srv = str(raw_args.get("ServerName") or raw_args.get("server") or "")
        else:
            parts = tool.split("__", 2)
            srv = parts[1] if len(parts) >= 3 else ""
        allowed = set(cfg["roles"][role].get("mcp") or []) | {"crew-bus"}
        if srv and srv not in allowed:
            return t("hook.mcp_not_allowed", lang, server=srv, role=role)
    deny_map = cfg.get("deny_tools") or {}
    for key in (tool, raw_name):
        if key in deny_map and role not in deny_map[key]:
            return t("hook.tool_denied", lang, tool=key, role=role)
    if raw_name == "read_file":
        private = cfg.get("private_read") or {}
        if role not in private.get("readers", []):
            path = crewlib.normalize_path(str(raw_args.get("Path") or raw_args.get("path") or ""), root, cwd)
            if path and any(crewlib._within(path, root / p) for p in private.get("paths", [])):
                return t("zone.denied_all", lang)
    return None


def _patch_paths(args: dict) -> list[str]:
    """Извлечь все пути файлов из патча Codex `apply_patch` (Add/Update/Delete File, Move to)."""
    raw = args.get("input") or args.get("patch") or args.get("command") or ""
    if not isinstance(raw, str):
        return []
    return list(dict.fromkeys(PATCH_PATH_RE.findall(raw)))


def _shell_cmd_str(args: dict) -> str:
    raw = args.get("command") if "command" in args else args.get("cmd")
    if isinstance(raw, list):
        return " ".join(str(x) for x in raw)
    return str(raw or "")


def _codex_guards(tool: str, role: str, cfg: dict) -> str | None:
    """Дополнительные проверки для Codex CLI: изоляция MCP-серверов роли и deny_tools."""
    lang = cfg.get("lang")
    if role not in cfg["roles"]:
        if tool.startswith("mcp__"):
            return t("hook.unknown_role", lang, role=role, cmd=crewlib.command_name(cfg))
        return None
    if tool.startswith("mcp__"):
        parts = tool.split("__", 2)
        srv = parts[1] if len(parts) >= 3 else ""
        allowed = set(cfg["roles"][role].get("mcp") or []) | {"crew-bus"}
        if srv and srv not in allowed:
            return t("hook.mcp_not_allowed", lang, server=srv, role=role)
    deny_map = cfg.get("deny_tools") or {}
    if tool in deny_map and role not in deny_map[tool]:
        return t("hook.tool_denied", lang, tool=tool, role=role)
    return None


def decide(payload: dict, role: str | None, cfg: dict, root: Path, now: float | None = None) -> str | None:
    """Причина отказа или None. Брони, взятые правилом проекта за этот вызов, при отказе снимаются."""
    if role is None:
        return None
    tool, args, is_agy, raw_name, raw_args = _normalize_payload(payload, cfg)
    cwd = Path(payload.get("cwd") or root)
    ctx = crewlib.RuleContext(tool, args, role, cfg, root, cwd, now)
    if is_agy:
        reason = _agy_guards(tool, raw_name, raw_args, role, cfg, root, cwd)
    elif (os.environ.get("CREW_ROLE_CLI") or os.environ.get("CREW_CLI")) == "codex":
        reason = _codex_guards(tool, role, cfg)
    else:
        reason = None
    if not reason:
        reason = _decide(ctx, now)
    if reason:
        ctx.rollback()
    return reason


def _check(rules, ctx: crewlib.RuleContext) -> str | None:
    if not (rules and hasattr(rules, "check")):
        return None
    if crewlib.rules_call_style(rules.check) == "ctx":
        return rules.check(ctx)
    return rules.check(ctx.tool, ctx.args, ctx.role, ctx.cfg)


def _decide(ctx: crewlib.RuleContext, now: float | None) -> str | None:
    tool, args, role, cfg, root = ctx.tool, ctx.args, ctx.role, ctx.cfg, ctx.root
    lang = cfg.get("lang")
    editors = cfg.get("editors") or {}
    fixing = _fixes_rules(tool, args, root, ctx.cwd)
    try:
        rules = None if fixing else crewlib.load_rules(root)
        reason = _check(rules, ctx)
    except BaseException as e:  # noqa: BLE001 — сломанное расширение (и sys.exit в нём) не должно ни молчать, ни разрешать
        return t("hook.rules_error", lang, error=repr(e), keeper=crewlib.addressee("auto_memory", cfg))
    if reason:
        return reason
    by_prefix = {f"mcp__{spec['mcp_prefix']}__": name for name, spec in editors.items()}
    mcp_editor = next((name for pre, name in by_prefix.items() if tool.startswith(pre)), None)
    if tool not in FILE_TOOLS and tool not in PATCH_TOOLS and tool not in SHELL_TOOLS and mcp_editor is None:
        return None
    if role not in cfg["roles"]:
        return t("hook.unknown_role", lang, role=role, cmd=crewlib.command_name(cfg))
    cwd = ctx.cwd

    if tool in FILE_TOOLS:
        path = crewlib.normalize_path(args.get("file_path") or args.get("notebook_path") or "", root, cwd)
        if path is None:
            return None
        reason = crewlib.check_write(role, path, cfg, root)
        if reason:
            return reason
        for name, spec in editors.items():
            if spec.get("project_path") and crewlib._within(path, root / spec["project_path"]):
                return _acquire(name, role, cfg, root, now)
        return None

    if tool in PATCH_TOOLS:
        for raw in _patch_paths(args):
            path = crewlib.normalize_path(raw, root, cwd)
            if path is None:
                continue
            reason = crewlib.check_write(role, path, cfg, root)
            if reason:
                return reason
            for name, spec in editors.items():
                if spec.get("project_path") and crewlib._within(path, root / spec["project_path"]):
                    lock_err = ctx.acquire(name)
                    if lock_err:
                        return lock_err
        return None

    if tool in SHELL_TOOLS:
        cmd = _shell_cmd_str(args)
        for name, spec in editors.items():
            if spec.get("project_path") and _shell_writes(cmd, spec, _cwd_inside(cwd, root, spec), root, cwd):
                reason = _acquire(name, role, cfg, root, now)
                if reason:
                    return t("hook.shell_needs_lock", lang, editor=name, reason=reason)
        return None

    spec = editors[mcp_editor]
    inner = tool[len(f"mcp__{spec['mcp_prefix']}__"):]
    if inner in spec.get("readonly_tools", []):
        rec = crewlib.lock_status(mcp_editor, cfg, root, now)
        if rec and rec["owner"] == role:
            crewlib.acquire(mcp_editor, role, cfg, root, now)  # чтение держателя продлевает его бронь
        return None
    try:
        paths = rules.mcp_write_paths(tool, args) if rules and hasattr(rules, "mcp_write_paths") else []
    except BaseException as e:  # noqa: BLE001
        return t("hook.rules_error", lang, error=repr(e), keeper=crewlib.addressee("auto_memory", cfg))
    for raw in paths:
        path = crewlib.normalize_path(raw, root, root / spec.get("project_path", ""))  # без папки — от корня
        reason = crewlib.check_write(role, path, cfg, root) if path else None
        if reason:
            return reason
    return _acquire(mcp_editor, role, cfg, root, now)


def _emit(data: dict) -> None:
    # только ASCII: на Windows stdout хука в кодировке локали, кириллица уронила бы вывод
    sys.stdout.write(json.dumps(data, ensure_ascii=True) + "\n")
    sys.stdout.flush()


def main() -> None:
    role = os.environ.get("CREW_ROLE") or None
    if role is None:
        return
    lang, cmd, is_agy = None, "crew", False
    try:
        payload = json.loads(sys.stdin.buffer.read().decode("utf-8"))  # Claude Code и Antigravity пишут UTF-8
        is_agy = "toolCall" in payload
        root = crewlib.root()
        cli = os.environ.get("CREW_ROLE_CLI") or os.environ.get("CREW_CLI") or ("agy" if is_agy else None)
        cfg = crewlib.load_config(root, cli)
        lang, cmd = cfg.get("lang"), crewlib.command_name(cfg)
        reason = decide(payload, role, cfg, root)
    except Exception as e:  # сбой харнеса не блокирует работу, но о нём должен узнать пользователь
        msg = t("hook.internal_error", lang, error=repr(e), cmd=cmd)
        sys.stderr.write(msg.encode("ascii", "backslashreplace").decode("ascii") + "\n")
        if not is_agy:
            _emit({"systemMessage": msg})
        return
    if is_agy:
        _emit({"decision": "deny", "reason": reason} if reason else {"decision": "allow"})
    elif reason:
        _emit({"hookSpecificOutput": {
            "hookEventName": "PreToolUse",
            "permissionDecision": "deny",
            "permissionDecisionReason": reason,
        }})


if __name__ == "__main__":
    main()
