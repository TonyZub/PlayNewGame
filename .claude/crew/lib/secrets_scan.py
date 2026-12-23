"""Проверка на секреты: файлы, версии в коммитах для пуша, сообщения коммитов, тексты комментариев.
Сам секрет не выводится — только файл, строка и тип."""
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

# PublicKeyToken=<hex> — публичный токен ключа сборки .NET (имена типов в настройках Unity), не секрет
_KEY = r"(?:api[_-]?key|secret[_-]?key|access[_-]?token|auth[_-]?token|(?<!publickey)token|secret|passw(?:or)?d|pwd)"
# Схема URL не длиннее 32 знаков: с `*` поиск на длинной строке данных без '://' (_typelessdata в .asset Unity)
# перебирал её с каждой позиции до конца — время росло квадратом длины (13 минут на HushMoney).
_SCHEME = r"[A-Za-z][A-Za-z0-9+.-]{0,31}://"
SECRET_PATTERNS = [  # crew-allow-secret (сами шаблоны)
    ("url_creds", re.compile(_SCHEME + r"(?P<user>[^/\s:@'\"]+):(?P<pw>[^/\s@'\"]+)@")),
    ("url_token", re.compile(_SCHEME + r"[A-Za-z0-9_\-.]{16,}@")),
    ("private_key", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("github_token", re.compile(r"gh[pousr]_[A-Za-z0-9]{36}|github_pat_\w{20,}")),
    ("api_key", re.compile(r"\bsk-[A-Za-z0-9_-]{20,}")),
    ("bearer", re.compile(r"(?i)\bbearer\s+[A-Za-z0-9_\-.=]{20,}")),
    # значение-URL проверяют шаблоны выше; здесь — литерал-секрет
    ("key_value", re.compile(rf"(?i){_KEY}[\"']?\s*[:=]\s*[\"'](?![A-Za-z][A-Za-z0-9+.-]*://)[^\s\"']{{8,}}[\"']")),
]
# В коде (`var token = cts.Token;`) значение без кавычек — выражение, а не секрет; в конфигах и .env — секрет.
UNQUOTED = ("key_value",
            re.compile(rf"(?i){_KEY}[\"']?\s*[:=]\s*(?![A-Za-z][A-Za-z0-9+.-]*://)[A-Za-z0-9_\-+/.=!@#$%^&*]{{8,}}"))
CODE_SUFFIXES = {".cs", ".py", ".js", ".ts", ".shader", ".hlsl", ".cginc", ".compute", ".java", ".kt", ".cpp", ".c",
                 ".h", ".go", ".rs", ".gd", ".lua", ".uxml", ".uss"}
ALLOW_MARKER = "crew-allow-secret"  # учебный пример; действует только в тестах харнеса (.claude/crew/tests/)
ALLOW_DIRS = (".claude/crew/tests/", ".claude/crew/project_tests/")  # тесты набора и тесты проекта
SKIP_SUFFIXES = {".png", ".jpg", ".jpeg", ".psd", ".tga", ".exr", ".tif", ".tiff", ".blend", ".blend1", ".fbx",
                 ".obj", ".glb", ".wav", ".ogg", ".mp3", ".ttf", ".otf", ".zip", ".dll", ".exe", ".onnx", ".bin",
                 ".sentis", ".gguf", ".7z", ".unitypackage", ".mp4", ".mov"}


def _decode(data: bytes) -> str | None:
    """Текст файла или None для двоичного. UTF-16 с BOM (PowerShell 5.1 `>`) — тоже текст."""
    if data[:2] in (b"\xff\xfe", b"\xfe\xff"):
        return data.decode("utf-16", "replace")
    if b"\0" in data[:8192]:
        return None
    return data.decode("utf-8", "replace")


# Явные заглушки в документации (`https://user:pass@host`) — не секрет; настоящий пароль за ними не спрятать.
PLACEHOLDER_USERS = {"user", "username", "login", "логин", "name", "имя"}
PLACEHOLDER_PASSWORDS = {"pass", "password", "pwd", "pa55", "pa55word", "пароль"}


def _is_placeholder(m: re.Match) -> bool:
    d = m.groupdict()
    return d.get("user", "").casefold() in PLACEHOLDER_USERS and d.get("pw", "").casefold() in PLACEHOLDER_PASSWORDS


def scan_text(text: str, code: bool = False, allow_marker: bool = False) -> list[tuple[int, str]]:
    patterns = SECRET_PATTERNS if code else [*SECRET_PATTERNS, UNQUOTED]
    found = []
    for n, line in enumerate(text.splitlines(), 1):
        if allow_marker and ALLOW_MARKER in line:
            continue
        for kind, rx in patterns:
            if any(not _is_placeholder(m) for m in rx.finditer(line)):
                found.append((n, kind))
                break
    return found


def _scan_named(text: str, path: str) -> list[tuple[int, str]]:
    p = path.replace("\\", "/")
    return scan_text(text, code=Path(p).suffix.casefold() in CODE_SUFFIXES,
                     allow_marker=p.startswith(ALLOW_DIRS))


def _scan_file(root: Path, f: Path) -> list[tuple[Path, int, str]]:
    try:
        text = _decode(f.read_bytes())
    except OSError:
        return []
    if text is None:
        return []
    try:
        rel = f.relative_to(root).as_posix()
    except ValueError:
        rel = f.as_posix()
    return [(f, n, kind) for n, kind in _scan_named(text, rel)]


def scan_secrets(root: Path, files: list[Path]) -> list[tuple[Path, int, str]]:
    """Находки (файл, строка, тип) в файлах рабочего дерева. Файлы читаются в 16 потоков: на диске Windows из WSL
    или контейнера чтение по одному упирается в задержку каждого файла (HushMoney: 56 с против 4 с)."""
    todo = [f for f in files if f.suffix.casefold() not in SKIP_SUFFIXES]
    with ThreadPoolExecutor(16) as pool:
        return [hit for hits in pool.map(lambda f: _scan_file(root, f), todo) for hit in hits]


def _range(git: list[str]) -> list[str]:
    has_upstream = subprocess.run([*git, "rev-parse", "--verify", "-q", "@{u}"], capture_output=True).returncode == 0
    return ["@{u}..HEAD"] if has_upstream else ["--all"]


def scan_history(root: Path) -> list[tuple[str, int, str]]:
    """Коммиты, которые уйдут в пуш (@{u}..HEAD, без upstream — вся история): версии файлов и сообщения.
    Секрет, закоммиченный и удалённый следующим коммитом, всё равно уехал бы на GitHub."""
    git = ["git", "-C", str(root)]
    rng = _range(git)
    found = []
    log = subprocess.run([*git, "log", "--format=%H%x00%B%x01", *rng], capture_output=True)
    for entry in log.stdout.decode("utf-8", "replace").split("\x01"):
        sha, _, msg = entry.strip("\n").partition("\x00")
        if sha:
            # проза («token: refreshed»): только явные форматы секретов, как в коде
            found += [(f"commit-msg {sha[:8]}", n, kind) for n, kind in scan_text(msg, code=True)]
    r = subprocess.run([*git, "rev-list", "--objects", *rng], capture_output=True)
    if r.returncode != 0:
        return found
    objects = {}
    for line in r.stdout.decode("utf-8", "replace").splitlines():
        sha, _, path = line.partition(" ")
        if path and Path(path).suffix.casefold() not in SKIP_SUFFIXES:
            objects.setdefault(sha, path)
    if not objects:
        return found
    # одним процессом: git cat-file --batch
    out = subprocess.run([*git, "cat-file", "--batch"], input="\n".join(objects).encode() + b"\n",
                         capture_output=True).stdout
    pos = 0
    while pos < len(out):
        nl = out.index(b"\n", pos)
        header = out[pos:nl].decode("utf-8", "replace").split()
        pos = nl + 1
        if len(header) < 3:  # "<sha> missing"
            continue
        sha, kind, size = header[0], header[1], int(header[2])
        body, pos = out[pos:pos + size], pos + size + 1
        if kind != "blob":
            continue
        text = _decode(body)
        if text is not None:
            path = objects.get(sha, "")
            found += [(f"{path} @{sha[:8]}", n, k) for n, k in _scan_named(text, path)]
    return found
