#!/usr/bin/env python3
"""PostToolUse-хук crew: прячет от Claude логин:пароль в URL (логи, вывод команд) — заменяет на ***@.
Затем, в сессии роли (CREW_ROLE), — необязательная project_rules.clean_output(value) -> value проекта.
Форму вывода инструмента не меняет."""
import json
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
import crewlib  # noqa: E402
from messages import t  # noqa: E402

URL_CREDS = re.compile(r"(\b[a-z][a-z0-9+.-]*://)[^/\s@'\"]+@", re.I)


def clean(value):
    if isinstance(value, str):
        return URL_CREDS.sub(r"\1***@", value)
    if isinstance(value, list):
        return [clean(v) for v in value]
    if isinstance(value, dict):
        return {k: clean(v) for k, v in value.items()}
    return value


def apply_rules(value, role: str | None, root: Path):
    """(вывод, systemMessage): clean_output проекта поверх общей маски. Сбой правила — вывод как был и сообщение."""
    if role is None:
        return value, None
    try:
        rules = crewlib.load_rules(root)
        if not (rules and hasattr(rules, "clean_output")):
            return value, None
        out = rules.clean_output(value)
        json.dumps(out)  # результат должен уйти в Claude как JSON
        return out, None
    except BaseException as e:  # noqa: BLE001 — сломанное правило не должно ни ронять хук, ни снимать маску
        try:
            lang = crewlib.load_config(root).get("lang")
        except Exception:  # noqa: BLE001
            lang = None
        return value, t("hook.clean_output_error", lang, error=repr(e))


def main() -> int:
    try:
        response = json.loads(sys.stdin.read()).get("tool_response")
    except (ValueError, AttributeError):
        return 0  # не наш формат — вывод не трогаем
    cleaned, message = apply_rules(clean(response), os.environ.get("CREW_ROLE") or None, crewlib.root())
    data = {}
    if cleaned != response:
        data["hookSpecificOutput"] = {"hookEventName": "PostToolUse", "updatedToolOutput": cleaned}
    if message:
        data["systemMessage"] = message
    if data:
        print(json.dumps(data, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
