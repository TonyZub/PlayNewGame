"""Тесты хуков Codex: pretool.py (apply_patch, shell, MCP-изоляция) и codex_session.py (SessionStart/Stop)."""
import json
import os
import subprocess
import sys
import unittest

from _util import CREW_DIR, drop_root, make_root

import bus
import crewlib

PRETOOL = CREW_DIR / "hooks/pretool.py"
CODEX_SESSION = CREW_DIR / "hooks/codex_session.py"


class CodexHooksTest(unittest.TestCase):
    def setUp(self):
        self.root = make_root()
        roles_dir = self.root / ".claude/crew/roles"
        roles_dir.mkdir(parents=True, exist_ok=True)
        cfg = crewlib.load_config(self.root)
        for r in cfg["roles"]:
            (roles_dir / f"{r}.md").write_text(f"# {r}\nRole prompt for {r}.\n", encoding="utf-8")

    def tearDown(self):
        drop_root(self.root)

    def run_hook(self, script, payload, role="backend", cli="codex"):
        env = dict(os.environ, CREW_ROOT=str(self.root))
        env.pop("CREW_CLI", None)
        if role is None:
            env.pop("CREW_ROLE", None)
        else:
            env["CREW_ROLE"] = role
        if cli is None:
            env.pop("CREW_ROLE_CLI", None)
        else:
            env["CREW_ROLE_CLI"] = cli
        return subprocess.run(
            [sys.executable, str(script)],
            input=json.dumps(payload),
            env=env, capture_output=True, text=True, timeout=15,
        )

    def test_apply_patch_allows_own_zone_and_denies_foreign(self):
        own_patch = "*** Begin Patch\n*** Add File: server/new.py\n+x = 1\n*** End Patch\n"
        r = self.run_hook(PRETOOL, {
            "hook_event_name": "PreToolUse",
            "tool_name": "apply_patch",
            "tool_input": {"input": own_patch},
            "cwd": str(self.root),
        }, role="backend")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(r.stdout.strip(), "")

        # Патч трогает свою и чужую зону — весь патч отклонён, а бронь редактора откачена
        mixed_patch = (
            "*** Begin Patch\n"
            "*** Update File: game/Source/Server/a.cs\n@@\n+x\n"
            "*** Update File: web/app.tsx\n@@\n+y\n"
            "*** End Patch\n"
        )
        r2 = self.run_hook(PRETOOL, {
            "hook_event_name": "PreToolUse",
            "tool_name": "apply_patch",
            "tool_input": {"input": mixed_patch},
            "cwd": str(self.root),
        }, role="backend")
        self.assertEqual(r2.returncode, 0, r2.stderr)
        out = json.loads(r2.stdout)["hookSpecificOutput"]
        self.assertEqual(out["permissionDecision"], "deny")
        self.assertIn("frontend", out["permissionDecisionReason"])
        # Бронь engine, взятая на первом файле патча, должна быть снята при отказе второго
        self.assertIsNone(crewlib.lock_status("engine", crewlib.load_config(self.root), self.root))

    def test_apply_patch_checks_move_to_and_takes_editor_lock(self):
        move_patch = (
            "*** Begin Patch\n"
            "*** Update File: server/a.py\n"
            "*** Move to: web/stolen.py\n"
            "*** End Patch\n"
        )
        r = self.run_hook(PRETOOL, {
            "hook_event_name": "PreToolUse",
            "tool_name": "apply_patch",
            "tool_input": {"patch": move_patch},
            "cwd": str(self.root),
        }, role="backend")
        out = json.loads(r.stdout)["hookSpecificOutput"]
        self.assertEqual(out["permissionDecision"], "deny")
        self.assertIn("frontend", out["permissionDecisionReason"])

        # Валидный патч в проект редактора берёт бронь
        ed_patch = "*** Begin Patch\n*** Update File: game/Source/Server/a.cs\n@@\n+ok\n*** End Patch\n"
        r2 = self.run_hook(PRETOOL, {
            "hook_event_name": "PreToolUse",
            "tool_name": "apply_patch",
            "tool_input": {"input": ed_patch},
            "cwd": str(self.root),
        }, role="backend")
        self.assertEqual(r2.stdout.strip(), "")
        rec = crewlib.lock_status("engine", crewlib.load_config(self.root), self.root)
        self.assertIsNotNone(rec)
        self.assertEqual(rec["owner"], "backend")

    def test_codex_shell_and_mcp_guards(self):
        # shell_command с cmd-аргументом в проект редактора берёт бронь
        r1 = self.run_hook(PRETOOL, {
            "tool_name": "exec_command",
            "tool_input": {"cmd": "touch game/a.txt"},
            "cwd": str(self.root),
        }, role="backend")
        self.assertEqual(r1.stdout.strip(), "")
        r2 = self.run_hook(PRETOOL, {
            "tool_name": "shell_command",
            "tool_input": {"command": "touch game/b.txt"},
            "cwd": str(self.root),
        }, role="frontend")
        self.assertEqual(json.loads(r2.stdout)["hookSpecificOutput"]["permissionDecision"], "deny")

        # Неразрешённый MCP для harness блокируется
        r3 = self.run_hook(PRETOOL, {
            "tool_name": "mcp__engine__get_state",
            "tool_input": {},
            "cwd": str(self.root),
        }, role="harness")
        out3 = json.loads(r3.stdout)["hookSpecificOutput"]
        self.assertEqual(out3["permissionDecision"], "deny")
        self.assertIn("engine", out3["permissionDecisionReason"])

        # crew-bus разрешён всем
        r4 = self.run_hook(PRETOOL, {
            "tool_name": "mcp__crew-bus__list_roles",
            "tool_input": {},
            "cwd": str(self.root),
        }, role="harness")
        self.assertEqual(r4.stdout.strip(), "")

    def test_codex_session_start_and_stop(self):
        gen = self.root / ".claude/crew/state/gen"
        gen.mkdir(parents=True)
        (gen / "prompt-backend.codex.md").write_text("CODEX_PROMPT_BACKEND", encoding="utf-8")
        bus.send(self.root, "manager", "backend", "[TASK] #12 implement auth")

        r = self.run_hook(CODEX_SESSION, {
            "hook_event_name": "SessionStart",
            "source": "startup",
            "session_id": "sess-codex-99",
        }, role="backend")
        self.assertEqual(r.returncode, 0, r.stderr)
        out = json.loads(r.stdout)["hookSpecificOutput"]
        self.assertEqual(out["hookEventName"], "SessionStart")
        self.assertIn("CODEX_PROMPT_BACKEND", out["additionalContext"])
        self.assertIn("[TASK] #12 implement auth", out["additionalContext"])
        self.assertEqual((self.root / ".claude/crew/state/backend.codex.session").read_text().strip(), "sess-codex-99")
        self.assertEqual(bus.unread_count(self.root, "backend"), 0)

        # Stop с пришедшим сообщением — блокирует остановку и отдаёт текст
        bus.send(self.root, "frontend", "backend", "[ASK] status?")
        r2 = self.run_hook(CODEX_SESSION, {
            "hook_event_name": "Stop",
            "session_id": "sess-codex-99",
        }, role="backend")
        out2 = json.loads(r2.stdout)
        self.assertEqual(out2["decision"], "block")
        self.assertIn("[ASK] status?", out2["reason"])
        self.assertEqual(bus.unread_count(self.root, "backend"), 0)

        # Stop без сообщений — пустой объект
        r3 = self.run_hook(CODEX_SESSION, {"hook_event_name": "Stop", "session_id": "sess-codex-99"}, role="backend")
        self.assertEqual(json.loads(r3.stdout), {})

        # Без CREW_ROLE — no-op
        r4 = self.run_hook(CODEX_SESSION, {"hook_event_name": "SessionStart", "session_id": "x"}, role=None)
        self.assertEqual(json.loads(r4.stdout), {})


if __name__ == "__main__":
    unittest.main()
