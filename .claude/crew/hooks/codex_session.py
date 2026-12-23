#!/usr/bin/env python3
"""Жизненный цикл сессии-роли в OpenAI Codex CLI (`SessionStart`, `Stop`).

Без `CREW_ROLE` ничего не делает (не мешает обычным сессиям `codex`):
- `SessionStart`: сохраняет `session_id` в `.claude/crew/state/<роль>.codex.session` (для `codex resume`),
  отдаёт промпт роли (`state/gen/prompt-<роль>.codex.md`) и накопившиеся сообщения из шины `state/bus/`
  через `hookSpecificOutput.additionalContext`.
- `Stop`: если во время работы роли пришли входящие сообщения, удерживает цикл (`decision: block`), чтобы роль
  ответила до остановки.
"""
import json
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
import bus  # noqa: E402
import crewlib  # noqa: E402
from messages import t  # noqa: E402


def _write_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{os.getpid()}.tmp")
    tmp.write_text(text, encoding="utf-8")
    for k in range(20):
        try:
            os.replace(tmp, path)
            return
        except PermissionError:
            if k == 19:
                tmp.unlink(missing_ok=True)
                raise
            time.sleep(0.05)


def _role_prompt(role: str, root: Path) -> str:
    for name in (f"prompt-{role}.codex.md", f"prompt-{role}.md"):
        gen = root / ".claude/crew/state/gen" / name
        if gen.is_file():
            return gen.read_text(encoding="utf-8")
    cfg = crewlib.load_config(root, "codex")
    spec = (cfg.get("roles") or {}).get(role) or {}
    parts = [t("crew.role_head", cfg.get("lang"), role=role, project=cfg.get("project") or root.name)]
    parts += [(root / p).read_text(encoding="utf-8") for p in spec.get("prompt") or [] if (root / p).is_file()]
    return "\n\n".join(parts)


def handle(payload: dict, role: str | None, root: Path) -> dict:
    if not role:
        return {}
    event = payload.get("hook_event_name") or payload.get("hookEventName") or ""
    sid = str(payload.get("session_id") or "")
    state = root / ".claude/crew/state"

    if event == "SessionStart":
        with bus.role_lock(root, role):
            bus.set_activity(root, role, "busy", fully_idle=False)
            if sid:
                _write_text(state / f"{role}.codex.session", sid + "\n")
            chunks = []
            prompt = _role_prompt(role, root)
            if prompt:
                chunks.append(prompt)
            msgs = bus.read_inbox(root, role, consume=True)
            if msgs:
                chunks.append("Incoming crew messages:\n" + bus.format_messages(msgs))
        if not chunks:
            return {}
        return {
            "hookSpecificOutput": {
                "hookEventName": "SessionStart",
                "additionalContext": "\n\n".join(chunks),
            }
        }

    if event == "Stop":
        with bus.role_lock(root, role):
            msgs = bus.read_inbox(root, role, consume=True)
            if msgs:
                bus.set_activity(root, role, "busy", fully_idle=False)
                return {"decision": "block", "reason": "Incoming crew messages:\n" + bus.format_messages(msgs)}
            bus.set_activity(root, role, "idle", fully_idle=True)
        return {}

    return {}


def main() -> int:
    role = os.environ.get("CREW_ROLE") or None
    if not role:
        sys.stdout.write("{}\n")
        return 0
    try:
        payload = json.loads(sys.stdin.buffer.read().decode("utf-8"))
        out = handle(payload, role, crewlib.root())
    except Exception as e:  # noqa: BLE001 — fail open, как и pretool.py
        sys.stderr.write(f"codex_session: {e!r}\n")
        out = {}
    sys.stdout.write(json.dumps(out, ensure_ascii=True) + "\n")
    sys.stdout.flush()
    return 0


if __name__ == "__main__":
    sys.exit(main())
