#!/usr/bin/env python3
"""Жизненный цикл сессии-роли в Antigravity (`SessionStart`, `PreInvocation`, `Stop`).

Без `CREW_ROLE` ничего не делает (не мешает обычным сессиям `agy`):
- `SessionStart`: сохраняет `conversationId` в `.claude/crew/state/<роль>.agy.session`, инжектит промпт роли
  (`state/gen/prompt-<роль>.md`) через `injectSteps` и доставляет накопившиеся сообщения из шины `state/bus/`.
- `PreInvocation` (`invocationNum == 0`): если файл промпта роли изменился с прошлой инъекции (правка роли перед
  `--resume`), доинжектит актуальный промпт; если пришли сообщения в шину — доставляет их.
- `Stop`: если во время работы роли пришли входящие сообщения, удерживает цикл (`decision: continue`), чтобы роль
  ответила до перехода в сон.
"""
import hashlib
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
import bus  # noqa: E402
import crewlib  # noqa: E402
from messages import t  # noqa: E402


def _write_text(path: Path, text: str) -> None:
    import time
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{os.getpid()}.tmp")
    tmp.write_text(text, encoding="utf-8")
    for k in range(20):  # Windows: антивирус/индексатор могут на миг держать файл
        try:
            os.replace(tmp, path)
            return
        except PermissionError:
            if k == 19:
                tmp.unlink(missing_ok=True)
                raise
            time.sleep(0.05)


def _role_prompt(role: str, root: Path) -> str:
    for name in (f"prompt-{role}.agy.md", f"prompt-{role}.md"):
        gen = root / ".claude/crew/state/gen" / name
        if gen.is_file():
            return gen.read_text(encoding="utf-8")
    cfg = crewlib.load_config(root, "agy")
    spec = (cfg.get("roles") or {}).get(role) or {}
    parts = [t("crew.role_head", cfg.get("lang"), role=role, project=cfg.get("project") or root.name)]
    parts += [(root / p).read_text(encoding="utf-8") for p in spec.get("prompt") or [] if (root / p).is_file()]
    return "\n\n".join(parts)


def _sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


def _sys_step(text: str) -> dict:
    return {"systemMessage": {"systemMessage": text}}


def _is_subagent(payload: dict) -> bool:
    """Сабагент Antigravity (`invoke_subagent`) получает свой `conversationId` при родительском `rootConversationId`."""
    conv = str(payload.get("conversationId") or "")
    root_conv = str(payload.get("rootConversationId") or "")
    return bool(conv and root_conv and root_conv != conv)


def handle(payload: dict, role: str | None, root: Path) -> dict:
    if not role or _is_subagent(payload):
        return {}
    event = payload.get("hookEventName") or ""
    conv = str(payload.get("conversationId") or "")
    state = root / ".claude/crew/state"
    sha_file = state / f"{role}.agy.prompt.sha"

    if event == "SessionStart":
        with bus.role_lock(root, role):
            bus.set_activity(root, role, "busy", fully_idle=False)
            if conv:
                _write_text(state / f"{role}.agy.session", conv + "\n")
            prompt = _role_prompt(role, root)
            steps = []
            if prompt:
                steps.append(_sys_step(prompt))
                _write_text(sha_file, f"{conv} {_sha(prompt)}\n")
            msgs = bus.read_inbox(root, role, consume=True)
            if msgs:
                steps.append(_sys_step("Incoming crew messages:\n" + bus.format_messages(msgs)))
        return {"injectSteps": steps} if steps else {}

    if event == "PreInvocation":
        if payload.get("invocationNum", 0) != 0:
            return {}
        with bus.role_lock(root, role):
            bus.set_activity(root, role, "busy", fully_idle=False)
            steps = []
            prompt = _role_prompt(role, root)
            marker = f"{conv} {_sha(prompt)}"
            prev = sha_file.read_text(encoding="utf-8").strip() if sha_file.is_file() else ""
            if prompt and prev != marker:
                steps.append(_sys_step(prompt))
                _write_text(sha_file, marker + "\n")
            msgs = bus.read_inbox(root, role, consume=True)
            if msgs:
                steps.append(_sys_step("Incoming crew messages:\n" + bus.format_messages(msgs)))
        return {"injectSteps": steps} if steps else {}

    if event == "Stop":
        reason = payload.get("terminationReason") or ""
        with bus.role_lock(root, role):
            if reason in ("", "NO_TOOL_CALL"):
                msgs = bus.read_inbox(root, role, consume=True)
                if msgs:
                    bus.set_activity(root, role, "busy", fully_idle=False)
                    return {"decision": "continue", "reason": "Incoming crew messages:\n" + bus.format_messages(msgs)}
            bus.set_activity(root, role, "idle", fully_idle=bool(payload.get("fullyIdle", True)))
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
        sys.stderr.write(f"agy_session: {e!r}\n")
        out = {}
    sys.stdout.write(json.dumps(out, ensure_ascii=True) + "\n")
    sys.stdout.flush()
    return 0


if __name__ == "__main__":
    sys.exit(main())
