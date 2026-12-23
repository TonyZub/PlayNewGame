"""Файловая шина сообщений между ролями (`.claude/crew/state/bus/<роль>/`).

Работает одинаково для сессий Antigravity (`agy`), Claude Code и гибридных команд:
- `send` атомарно кладёт сообщение в очередь адресата;
- `read_inbox` читает (и забирает) накопившиеся сообщения;
- `wait_for_messages` ждёт прихода сообщения — в `agy` фоновая команда `crew wait` реактивно будит спящую роль;
- `wake_role` будит спящую интерактивную сессию `agy`/`codex` в `psmux`/`tmux`, если она стоит на пустом промпте.
"""
import json
import os
import re
import shutil
import subprocess
import time
import uuid
from pathlib import Path

WAKE_PROMPT = "Process incoming crew messages."
WAKING_COOLDOWN = 10.0  # не слать повторный wake при пачке сообщений, пока роль ещё просыпается
BUSY_STALE_SECONDS = 3.0  # если activity=busy старше этого порога, сверяемся с экраном панели
ROLE_LOCK_STALE = 5.0
ROLE_LOCK_TIMEOUT = 5.0

_ANSI_RE = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]")
_SGR_RE = re.compile(r"\x1b\[([0-9;]*)m")
_RULE_RE = re.compile(r"^[\u2500\u2501\u2550-]{10,}$")


def _bus_dir(root: Path, role: str) -> Path:
    return root / ".claude/crew/state/bus" / role


def _state_dir(root: Path) -> Path:
    return root / ".claude/crew/state"


def _retry(fn, attempts: int = 20):
    for k in range(attempts):
        try:
            return fn()
        except PermissionError:
            if k == attempts - 1:
                raise
            time.sleep(0.05)


def _atomic_write_json(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.{os.getpid()}.{uuid.uuid4().hex[:6]}.tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False) + "\n", encoding="utf-8")
    try:
        _retry(lambda: os.replace(tmp, path))
    except OSError:
        try:
            tmp.unlink(missing_ok=True)
        except OSError:
            pass
        raise


def _read_json(path: Path) -> dict | None:
    try:
        raw = _retry(lambda: path.read_text(encoding="utf-8"))
        data = json.loads(raw)
        return data if isinstance(data, dict) else None
    except (OSError, ValueError):
        return None


class RoleLock:
    """Портативный замок на очередь и состояние роли: убирает гонку между `Stop`-хуком и `wake_role`."""

    def __init__(self, path: Path, stale: float = ROLE_LOCK_STALE, timeout: float = ROLE_LOCK_TIMEOUT):
        self.path = path
        self.stale = stale
        self.timeout = timeout
        self._acquired = False

    def __enter__(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        deadline = time.monotonic() + self.timeout
        while True:
            try:
                os.mkdir(self.path)
                self._acquired = True
                return self
            except (FileExistsError, PermissionError):
                pass
            try:
                if time.time() - os.stat(self.path).st_mtime > self.stale:
                    os.rmdir(self.path)
                    continue
            except OSError:
                pass
            if time.monotonic() >= deadline:
                # Fail open: лучше продолжить без замка, чем повесить хук навсегда
                return self
            time.sleep(0.02)

    def __exit__(self, *exc):
        if self._acquired:
            try:
                os.rmdir(self.path)
            except OSError:
                pass
            self._acquired = False


def role_lock(root: Path, role: str) -> RoleLock:
    return RoleLock(_bus_dir(root, role) / ".lockdir")


def send(root: Path, sender: str, recipient: str, text: str) -> dict:
    """Атомарно положить сообщение в очередь `recipient`."""
    d = _bus_dir(root, recipient)
    d.mkdir(parents=True, exist_ok=True)
    ts_ns = time.time_ns()
    msg_id = f"{ts_ns:020d}-{os.getpid()}-{uuid.uuid4().hex[:6]}"
    msg = {"id": msg_id, "from": sender, "to": recipient, "text": text, "ts": ts_ns / 1e9}
    target = d / f"{msg_id}.json"
    tmp = d / f".{msg_id}.tmp"
    tmp.write_text(json.dumps(msg, ensure_ascii=False) + "\n", encoding="utf-8")
    _retry(lambda: os.replace(tmp, target))
    return msg


def unread_count(root: Path, role: str) -> int:
    d = _bus_dir(root, role)
    if not d.is_dir():
        return 0
    return sum(1 for p in d.iterdir() if p.suffix == ".json" and not p.name.startswith("."))


def read_inbox(root: Path, role: str, consume: bool = True) -> list[dict]:
    """Прочитать сообщения роли по порядку; при consume=True — атомарно забрать через rename (исключает дубль)."""
    d = _bus_dir(root, role)
    if not d.is_dir():
        return []
    files = sorted(p for p in d.iterdir() if p.suffix == ".json" and not p.name.startswith("."))
    out: list[dict] = []
    for p in files:
        target = p
        if consume:
            claimed = d / f".claim-{os.getpid()}-{uuid.uuid4().hex[:6]}-{p.name}"
            try:
                _retry(lambda p=p, c=claimed: os.rename(p, c))
            except FileNotFoundError:
                continue  # уже забрал параллельный читатель (crew wait / Stop hook)
            except OSError:
                continue
            target = claimed
        try:
            raw = _retry(lambda t=target: t.read_text(encoding="utf-8"))
            data = json.loads(raw)
        except (OSError, ValueError):
            data = None
        if consume:
            try:
                _retry(lambda t=target: t.unlink(missing_ok=True))
            except OSError:
                pass
        if isinstance(data, dict) and isinstance(data.get("text"), str):
            out.append(data)
    return out


def _pid_alive(pid: int) -> bool:
    if pid <= 0:
        return False
    if os.name == "nt":
        import ctypes
        k32 = ctypes.WinDLL("kernel32", use_last_error=True)
        k32.OpenProcess.restype = ctypes.c_void_p
        k32.OpenProcess.argtypes = (ctypes.c_ulong, ctypes.c_int, ctypes.c_ulong)
        k32.GetExitCodeProcess.argtypes = (ctypes.c_void_p, ctypes.POINTER(ctypes.c_ulong))
        k32.CloseHandle.argtypes = (ctypes.c_void_p,)
        h = k32.OpenProcess(0x1000, False, pid)
        if not h:
            return ctypes.get_last_error() == 5
        try:
            code = ctypes.c_ulong()
            return bool(k32.GetExitCodeProcess(h, ctypes.byref(code)) and code.value == 259)
        finally:
            k32.CloseHandle(h)
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False
    except PermissionError:
        return True


def has_live_waiter(root: Path, role: str, alive_fn=None) -> bool:
    """Есть ли живой процесс `crew wait`, слушающий очередь `role`."""
    d = _bus_dir(root, role)
    if not d.is_dir():
        return False
    check = alive_fn or _pid_alive
    found = False
    for p in d.glob(".waiter.*"):
        suffix = p.name[len(".waiter."):]
        try:
            pid = int(suffix)
        except ValueError:
            pid = 0
        if pid > 0 and check(pid):
            found = True
        else:
            try:
                p.unlink(missing_ok=True)
            except OSError:
                pass
    return found


def wait_for_messages(root: Path, role: str, timeout: float | None = None, poll: float = 0.25) -> list[dict]:
    """Дождаться хотя бы одного сообщения для `role` (или timeout секунд), забрать и вернуть список."""
    d = _bus_dir(root, role)
    d.mkdir(parents=True, exist_ok=True)
    waiter = d / f".waiter.{os.getpid()}"
    try:
        waiter.write_text(f"{os.getpid()}\n", encoding="utf-8")
    except OSError:
        pass
    deadline = None if timeout is None or timeout <= 0 else time.monotonic() + timeout
    try:
        while True:
            msgs = read_inbox(root, role, consume=True)
            if msgs:
                return msgs
            if deadline is not None and time.monotonic() >= deadline:
                return []
            step = poll if deadline is None else min(poll, max(0.01, deadline - time.monotonic()))
            time.sleep(step)
    finally:
        try:
            waiter.unlink(missing_ok=True)
        except OSError:
            pass


def format_messages(msgs: list[dict]) -> str:
    parts = []
    for m in msgs:
        hhmm = time.strftime("%H:%M:%S", time.localtime(m.get("ts") or time.time()))
        parts.append(f"[{hhmm}] from `{m.get('from', '?')}`:\n{m.get('text', '')}")
    return "\n---\n".join(parts)


# --- состояние активности и пробуждение спящей панели (psmux / tmux) ---------------------------

def _activity_path(root: Path, role: str) -> Path:
    return _state_dir(root) / f"{role}.activity.json"


def set_activity(root: Path, role: str, state: str, *, fully_idle: bool = True,
                 pid: int | None = None, ts: float | None = None) -> None:
    data = {
        "state": state,
        "ts": time.time() if ts is None else ts,
        "fully_idle": bool(fully_idle),
        "pid": os.getpid() if pid is None else pid,
    }
    try:
        _atomic_write_json(_activity_path(root, role), data)
    except OSError:
        pass


def get_activity(root: Path, role: str) -> dict | None:
    return _read_json(_activity_path(root, role))


def clear_activity(root: Path, role: str) -> None:
    try:
        _activity_path(root, role).unlink(missing_ok=True)
    except OSError:
        pass


def _pane_path(root: Path, role: str) -> Path:
    return _state_dir(root) / f"{role}.pane.json"


def record_pane(root: Path, role: str, mux: str, pane: str, session: str = "", socket: str = "") -> None:
    if mux not in ("psmux", "tmux") or not pane:
        return
    try:
        _atomic_write_json(_pane_path(root, role), {
            "mux": mux,
            "pane": pane,
            "session": session,
            "socket": socket,
        })
    except OSError:
        pass


def read_pane(root: Path, role: str) -> dict | None:
    data = _read_json(_pane_path(root, role))
    if not data or data.get("mux") not in ("psmux", "tmux") or not isinstance(data.get("pane"), str) or not data["pane"]:
        return None
    return data


def clear_pane(root: Path, role: str) -> None:
    try:
        _pane_path(root, role).unlink(missing_ok=True)
    except OSError:
        pass


def _strip_ansi(text: str) -> str:
    return _ANSI_RE.sub("", text)


def _is_dim_placeholder(raw_lines: list[str]) -> bool:
    """Проверить, что весь текст после `>`/`❯` в поле ввода — тусклый/серый плейсхолдер (SGR 2 или 90)."""
    started = False
    dim_or_gray = False
    has_text = False
    for line in raw_lines:
        pos = 0
        for m in _SGR_RE.finditer(line):
            seg = _ANSI_RE.sub("", line[pos:m.start()])
            if not started:
                idx = next((i for i, ch in enumerate(seg) if ch in (">", "\u276f")), -1)
                if idx >= 0:
                    started = True
                    seg = seg[idx + 1:]
                else:
                    seg = ""
            if started and seg.strip():
                has_text = True
                if not dim_or_gray:
                    return False
            codes = [c for c in m.group(1).split(";") if c] or ["0"]
            for code in codes:
                if code == "0":
                    dim_or_gray = False
                elif code in ("2", "90"):
                    dim_or_gray = True
                elif code in ("22", "39") or (code.isdigit() and (30 <= int(code) <= 37 or 91 <= int(code) <= 97)):
                    dim_or_gray = False
            pos = m.end()
        tail = _ANSI_RE.sub("", line[pos:])
        if not started:
            idx = next((i for i, ch in enumerate(tail) if ch in (">", "\u276f")), -1)
            if idx >= 0:
                started = True
                tail = tail[idx + 1:]
            else:
                tail = ""
        if started and tail.strip():
            has_text = True
            if not dim_or_gray:
                return False
    return started and has_text


def pane_ready_for_wake(captured_ansi: str, cli: str = "agy") -> str:
    """Определить состояние TUI по захваченному экрану панели (`capture-pane -e -p`).

    Возвращает:
    - `"ready"`     — TUI ждёт ввод и поле ввода пустое (или содержит только плейсхолдер);
    - `"busy"`      — TUI сейчас выполняет ход (`esc to cancel` / `esc to interrupt`);
    - `"typing"`    — TUI ждёт ввод, но пользователь уже что-то набрал в поле ввода;
    - `"not_ready"` — диалог доверия к папке, запрос разрешения, оболочка или неизвестный экран.
    """
    lines = [(raw, _strip_ansi(raw)) for raw in captured_ansi.splitlines()]
    while lines and not lines[-1][1].strip():
        lines.pop()
    if not lines:
        return "not_ready"

    if cli == "agy":
        rules = [i for i, (_, plain) in enumerate(lines) if _RULE_RE.match(plain.strip())]
        footer_slice = lines[rules[-1] + 1:] if rules else lines[-3:]
        footer_lower = "\n".join(plain for _, plain in footer_slice).lower()
        if "esc to cancel" in footer_lower:
            return "busy"
        if "? for shortcuts" not in footer_lower:
            return "not_ready"
        if len(rules) < 2:
            return "not_ready"
        top_rule, bot_rule = rules[-2], rules[-1]
        box = [(raw, plain) for raw, plain in lines[top_rule + 1:bot_rule] if plain.strip()]
        if not box:
            return "not_ready"
        first_plain = box[0][1].lstrip()
        if not first_plain.startswith((">", "\u276f")):
            return "not_ready"
        after_parts = [first_plain[1:].strip()] + [p.strip() for _, p in box[1:]]
        after_text = " ".join(x for x in after_parts if x)
        if not after_text:
            return "ready"
        if "(shift+tab to cycle)" in after_text.lower() or _is_dim_placeholder([r for r, _ in box]):
            return "ready"
        return "typing"

    if cli == "codex":
        tail = lines[-6:]
        tail_lower = "\n".join(plain for _, plain in tail).lower()
        if "esc to interrupt" in tail_lower:
            return "busy"
        for raw, plain in reversed(tail):
            s = plain.strip()
            if s.startswith(("\u203a", ">", "\u276f")):
                after = s[1:].strip()
                if not after or _is_dim_placeholder([raw]):
                    return "ready"
                return "typing"
        return "not_ready"

    return "not_ready"


def _mux_cmd_prefix(pinfo: dict) -> list[str]:
    mux = pinfo["mux"]
    socket = pinfo.get("socket") or ""
    if mux == "tmux" and socket:
        return [mux, "-S", socket]
    return [mux]


def _default_run(cmd: list[str], timeout: float = 5.0) -> tuple[int, str]:
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout)
        return r.returncode, r.stdout
    except (OSError, subprocess.SubprocessError):
        return 1, ""


def resolve_pane(root: Path, role: str, *, local: dict | None = None, cfg: dict | None = None,
                 _runner=None) -> dict | None:
    """Найти панель psmux/tmux для роли: из `<role>.pane.json`, либо по имени окна в сессии из конфига."""
    recorded = read_pane(root, role)
    if recorded:
        if _runner is None and shutil.which(recorded["mux"]) is None:
            return None
        return recorded
    mux = (local or {}).get("mux")
    if mux not in ("psmux", "tmux"):
        return None
    if _runner is None and shutil.which(mux) is None:
        return None
    session = str((local or {}).get("session") or (cfg or {}).get("session") or "crew")
    run = _runner or _default_run
    code, out = run([mux, "list-panes", "-s", "-t", session, "-F", "#{window_name}\t#{pane_id}"])
    if code != 0:
        return None
    matches = []
    for line in out.splitlines():
        if "\t" not in line:
            continue
        wname, pid_str = line.split("\t", 1)
        if wname.strip() == role and pid_str.strip():
            matches.append(pid_str.strip())
    if len(matches) == 1:
        return {"mux": mux, "pane": matches[0], "session": session, "socket": ""}
    return None


def wake_role(root: Path, role: str, *, cli: str = "agy", local: dict | None = None, cfg: dict | None = None,
              settle_timeout: float = 1.5, _runner=None, _sleep=time.sleep, _now=time.time,
              _alive=None) -> str:
    """Разбудить спящую роль `agy`/`codex`, если в её очереди есть непрочитанные сообщения.

    Никогда не шлёт клавиши, если:
    - роль сейчас занята (сообщение заберёт `Stop`-хук);
    - в роли висит живой `crew wait` (сообщение разбудит её реактивно);
    - пользователь набирает текст в поле ввода (`typing`);
    - окно стоит на диалоге доверия / оболочке (`not_ready`);
    - роль уже будили в последние `WAKING_COOLDOWN` секунд (`waking`).
    """
    if os.environ.get("CREW_NO_WAKE") == "1" or cli not in ("agy", "codex"):
        return "skipped"
    if unread_count(root, role) == 0:
        return "consumed"

    if has_live_waiter(root, role, alive_fn=_alive):
        wait_deadline = _now() + 0.6
        while _now() < wait_deadline:
            _sleep(0.1)
            if unread_count(root, role) == 0:
                return "waiting"
            if not has_live_waiter(root, role, alive_fn=_alive):
                break
        else:
            if has_live_waiter(root, role, alive_fn=_alive):
                return "waiting"

    pinfo = resolve_pane(root, role, local=local, cfg=cfg, _runner=_runner)
    if not pinfo:
        return "no_pane"

    with role_lock(root, role):
        if unread_count(root, role) == 0:
            return "consumed"
        act = get_activity(root, role)
        state = (act or {}).get("state")
        act_ts = float((act or {}).get("ts") or 0.0)
        now = _now()
        if state == "waking" and now - act_ts < WAKING_COOLDOWN:
            return "waking"
        if state == "busy" and now - act_ts < BUSY_STALE_SECONDS:
            return "busy"

    run = _runner or _default_run
    prefix = _mux_cmd_prefix(pinfo)
    pane = pinfo["pane"]

    def capture_status() -> str:
        code, out = run([*prefix, "capture-pane", "-e", "-p", "-t", pane])
        if code != 0:
            return "not_ready"
        return pane_ready_for_wake(out, cli=cli)

    status = capture_status()
    if status == "busy":
        if state != "idle":
            return "busy"
        # Stop-хук только что вернул управление; даём TUI короткое окно перерисоваться в `? for shortcuts`
        deadline = _now() + settle_timeout
        while _now() < deadline:
            _sleep(0.15)
            if unread_count(root, role) == 0:
                return "consumed"
            cur = get_activity(root, role)
            if cur and cur.get("state") == "busy":
                return "busy"
            status = capture_status()
            if status != "busy":
                break
        if status == "busy":
            return "busy"

    if status != "ready":
        return status

    with role_lock(root, role):
        if unread_count(root, role) == 0:
            return "consumed"
        act = get_activity(root, role)
        cur_state = (act or {}).get("state")
        cur_ts = float((act or {}).get("ts") or 0.0)
        now = _now()
        if cur_state == "waking" and now - cur_ts < WAKING_COOLDOWN:
            return "waking"
        if cur_state == "busy" and now - cur_ts < BUSY_STALE_SECONDS:
            return "busy"
        set_activity(root, role, "waking", fully_idle=False, ts=now)

    c1, _ = run([*prefix, "send-keys", "-t", pane, "-l", WAKE_PROMPT])
    _sleep(0.15)
    c2, _ = run([*prefix, "send-keys", "-t", pane, "Enter"])
    if c1 != 0 or c2 != 0:
        with role_lock(root, role):
            cur = get_activity(root, role)
            if cur and cur.get("state") == "waking":
                set_activity(root, role, "idle", fully_idle=True, ts=_now())
        return "not_ready"
    return "woken"
