"""Тесты хуков Antigravity: pretool.py (двойной формат) и agy_session.py (SessionStart/PreInvocation/Stop)."""
import json
import os
import subprocess
import sys
import unittest

from _util import CREW_DIR, drop_root, make_root

import bus
import crewlib

PRETOOL = CREW_DIR / "hooks/pretool.py"
AGY_SESSION = CREW_DIR / "hooks/agy_session.py"


class AgyHooksTest(unittest.TestCase):
    def setUp(self):
        self.root = make_root()
        roles_dir = self.root / ".claude/crew/roles"
        roles_dir.mkdir(parents=True, exist_ok=True)
        cfg = crewlib.load_config(self.root)
        for r in cfg["roles"]:
            (roles_dir / f"{r}.md").write_text(f"# {r}\nRole prompt for {r}.\n", encoding="utf-8")

    def tearDown(self):
        drop_root(self.root)

    def run_hook(self, script, payload, role="backend", cli="agy"):
        env = dict(os.environ, CREW_ROOT=str(self.root))
        if role is None:
            env.pop("CREW_ROLE", None)
        else:
            env["CREW_ROLE"] = role
        if cli is None:
            env.pop("CREW_CLI", None)
        else:
            env["CREW_CLI"] = cli
        return subprocess.run(
            [sys.executable, str(script)],
            input=json.dumps(payload),
            env=env, capture_output=True, text=True, timeout=15,
        )

    def test_pretool_agy_allows_own_zone_and_denies_foreign(self):
        own = {
            "hookEventName": "PreToolUse",
            "cwd": str(self.root),
            "toolCall": {"id": "1", "name": "write_file", "args": {"Path": str(self.root / "server/a.py"), "Content": "x"}},
        }
        r = self.run_hook(PRETOOL, own, role="backend")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(json.loads(r.stdout)["decision"], "allow")

        foreign = {
            "hookEventName": "PreToolUse",
            "cwd": str(self.root),
            "toolCall": {"id": "2", "name": "edit_file", "args": {"Path": str(self.root / "web/app.tsx")}},
        }
        r2 = self.run_hook(PRETOOL, foreign, role="backend")
        self.assertEqual(r2.returncode, 0, r2.stderr)
        out = json.loads(r2.stdout)
        self.assertEqual(out["decision"], "deny")
        self.assertIn("frontend", out["reason"])

    def test_pretool_agy_noop_without_crew_role(self):
        payload = {
            "hookEventName": "PreToolUse",
            "cwd": str(self.root),
            "toolCall": {"id": "1", "name": "write_file", "args": {"Path": str(self.root / "web/app.tsx")}},
        }
        r = self.run_hook(PRETOOL, payload, role=None)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(r.stdout.strip(), "")

    def test_pretool_agy_shell_write_takes_and_blocks_editor_lock(self):
        cmd_payload = {
            "hookEventName": "PreToolUse",
            "cwd": str(self.root),
            "toolCall": {"id": "1", "name": "run_command", "args": {"CommandLine": "touch game/a.txt"}},
        }
        r1 = self.run_hook(PRETOOL, cmd_payload, role="backend")
        self.assertEqual(json.loads(r1.stdout)["decision"], "allow")
        # Вторая роль получает отказ по брони редактора
        r2 = self.run_hook(PRETOOL, cmd_payload, role="frontend")
        out2 = json.loads(r2.stdout)
        self.assertEqual(out2["decision"], "deny")
        self.assertIn("backend", out2["reason"])

    def test_pretool_agy_call_mcp_tool_normalizes_for_project_rules_and_locks(self):
        (self.root / ".claude/crew/project_rules.py").write_text(
            "def check(ctx):\n"
            "    if ctx.tool == 'mcp__engine__danger' and ctx.args.get('wipe'):\n"
            "        return 'NO_WIPE'\n"
            "    return None\n"
            "def mcp_write_paths(tool, args):\n"
            "    return [args['path']] if 'path' in args else []\n",
            encoding="utf-8",
        )
        # Разрешённый MCP для backend, правило project_rules.py видит mcp__engine__danger
        bad = {
            "hookEventName": "PreToolUse",
            "cwd": str(self.root),
            "toolCall": {"id": "1", "name": "call_mcp_tool",
                         "args": {"ServerName": "engine", "ToolName": "danger", "Arguments": {"wipe": True}}},
        }
        out = json.loads(self.run_hook(PRETOOL, bad, role="backend").stdout)
        self.assertEqual(out["decision"], "deny")
        self.assertEqual(out["reason"], "NO_WIPE")

        # Неразрешённый MCP-сервер для harness (у harness mcp = [])
        unallowed = {
            "hookEventName": "PreToolUse",
            "cwd": str(self.root),
            "toolCall": {"id": "2", "name": "call_mcp_tool",
                         "args": {"ServerName": "engine", "ToolName": "get_state", "Arguments": {}}},
        }
        out2 = json.loads(self.run_hook(PRETOOL, unallowed, role="harness").stdout)
        self.assertEqual(out2["decision"], "deny")
        self.assertIn("engine", out2["reason"])

        # crew-bus разрешён всем ролям
        bus_call = {
            "hookEventName": "PreToolUse",
            "cwd": str(self.root),
            "toolCall": {"id": "3", "name": "call_mcp_tool",
                         "args": {"ServerName": "crew-bus", "ToolName": "list_roles", "Arguments": {}}},
        }
        out3 = json.loads(self.run_hook(PRETOOL, bus_call, role="frontend").stdout)
        self.assertEqual(out3["decision"], "allow")

        # deny_tools тоже блокируется в pretool
        denied = {
            "hookEventName": "PreToolUse",
            "cwd": str(self.root),
            "toolCall": {"id": "4", "name": "call_mcp_tool",
                         "args": {"ServerName": "engine", "ToolName": "run_code", "Arguments": {}}},
        }
        # У backend engine разрешён, но в fixtures deny_tools разрешает mcp__engine__run_code только backend —
        # проверим на manager, дав ему engine в roles.agy.json
        (self.root / ".claude/crew/roles.agy.json").write_text(
            json.dumps({"roles": {"manager": {"mcp": ["engine"]}}}), encoding="utf-8",
        )
        out4 = json.loads(self.run_hook(PRETOOL, denied, role="manager").stdout)
        self.assertEqual(out4["decision"], "deny")

        # Неизвестная роль в CREW_ROLE не должна проходить call_mcp_tool
        unknown_mcp = {
            "hookEventName": "PreToolUse",
            "cwd": str(self.root),
            "toolCall": {"id": "5", "name": "call_mcp_tool",
                         "args": {"ServerName": "other", "ToolName": "do", "Arguments": {}}},
        }
        out5 = json.loads(self.run_hook(PRETOOL, unknown_mcp, role="ghost").stdout)
        self.assertEqual(out5["decision"], "deny")

    def test_pretool_agy_read_and_list_resources_and_eager_mcp(self):
        (self.root / ".claude/crew/project_rules.py").write_text(
            "def check(ctx):\n"
            "    if ctx.tool == 'ReadMcpResourceTool' and ctx.args.get('server') == 'engine' and 'Collider' in str(ctx.args.get('uri', '')):\n"
            "        return 'NO_COLLIDER'\n"
            "    if ctx.tool == 'mcp__engine__danger' and ctx.args.get('wipe'):\n"
            "        return 'NO_WIPE'\n"
            "    return None\n",
            encoding="utf-8",
        )
        # read_resource нормализуется в ReadMcpResourceTool и попадает в project_rules.py
        bad_res = {
            "hookEventName": "PreToolUse",
            "cwd": str(self.root),
            "toolCall": {"id": "1", "name": "read_resource",
                         "args": {"ServerName": "engine", "Uri": "mcp://obj/component/BoxCollider"}},
        }
        out = json.loads(self.run_hook(PRETOOL, bad_res, role="backend").stdout)
        self.assertEqual(out["decision"], "deny")
        self.assertEqual(out["reason"], "NO_COLLIDER")

        # Безопасный ресурс разрешённого сервера проходит
        ok_res = {
            "hookEventName": "PreToolUse",
            "cwd": str(self.root),
            "toolCall": {"id": "2", "name": "read_resource",
                         "args": {"ServerName": "engine", "Uri": "mcp://editor/state"}},
        }
        self.assertEqual(json.loads(self.run_hook(PRETOOL, ok_res, role="backend").stdout)["decision"], "allow")

        # Неразрешённый сервер в read_resource и list_resources блокируется для harness
        self.assertEqual(json.loads(self.run_hook(PRETOOL, ok_res, role="harness").stdout)["decision"], "deny")
        list_res = {
            "hookEventName": "PreToolUse",
            "cwd": str(self.root),
            "toolCall": {"id": "3", "name": "list_resources", "args": {"ServerName": "engine"}},
        }
        self.assertEqual(json.loads(self.run_hook(PRETOOL, list_res, role="harness").stdout)["decision"], "deny")
        self.assertEqual(json.loads(self.run_hook(PRETOOL, list_res, role="backend").stdout)["decision"], "allow")

        # Eager MCP (mcp_<srv>_<tool>) нормализуется в mcp__<srv>__<tool> и проверяется правилами/изоляцией
        eager_bad = {
            "hookEventName": "PreToolUse",
            "cwd": str(self.root),
            "toolCall": {"id": "4", "name": "mcp_engine_danger", "args": {"wipe": True}},
        }
        out_eb = json.loads(self.run_hook(PRETOOL, eager_bad, role="backend").stdout)
        self.assertEqual(out_eb["decision"], "deny")
        self.assertEqual(out_eb["reason"], "NO_WIPE")

        eager_foreign = {
            "hookEventName": "PreToolUse",
            "cwd": str(self.root),
            "toolCall": {"id": "5", "name": "mcp_unityMCP_manage_scene", "args": {}},
        }
        self.assertEqual(json.loads(self.run_hook(PRETOOL, eager_foreign, role="backend").stdout)["decision"], "deny")

    def test_pretool_agy_blocks_private_read(self):
        cfg = crewlib.load_config(self.root)
        cfg["private_read"] = {"paths": ["secret"], "readers": ["manager"]}
        (self.root / ".claude/crew/roles.json").write_text(json.dumps(cfg), encoding="utf-8")
        read_payload = {
            "hookEventName": "PreToolUse",
            "cwd": str(self.root),
            "toolCall": {"id": "1", "name": "read_file", "args": {"Path": str(self.root / "secret/keys.txt")}},
        }
        self.assertEqual(json.loads(self.run_hook(PRETOOL, read_payload, role="backend").stdout)["decision"], "deny")
        self.assertEqual(json.loads(self.run_hook(PRETOOL, read_payload, role="manager").stdout)["decision"], "allow")

    def test_agy_session_start_saves_id_injects_prompt_and_inbox(self):
        gen = self.root / ".claude/crew/state/gen"
        gen.mkdir(parents=True)
        (gen / "prompt-backend.md").write_text("PROMPT_V1_BACKEND", encoding="utf-8")
        bus.send(self.root, "manager", "backend", "[TASK] #10 build api")

        r = self.run_hook(AGY_SESSION, {
            "hookEventName": "SessionStart",
            "conversationId": "conv-123",
            "cwd": str(self.root),
        }, role="backend")
        self.assertEqual(r.returncode, 0, r.stderr)
        out = json.loads(r.stdout)
        texts = [s["systemMessage"]["systemMessage"] for s in out["injectSteps"]]
        self.assertTrue(any("PROMPT_V1_BACKEND" in t for t in texts))
        self.assertTrue(any("[TASK] #10 build api" in t for t in texts))
        self.assertEqual((self.root / ".claude/crew/state/backend.agy.session").read_text().strip(), "conv-123")
        self.assertEqual(bus.unread_count(self.root, "backend"), 0)
        self.assertEqual(bus.get_activity(self.root, "backend")["state"], "busy")

        # PreInvocation без изменений промпта и без сообщений — пустой ответ
        r2 = self.run_hook(AGY_SESSION, {
            "hookEventName": "PreInvocation",
            "conversationId": "conv-123",
            "invocationNum": 0,
        }, role="backend")
        self.assertEqual(json.loads(r2.stdout), {})
        self.assertEqual(bus.get_activity(self.root, "backend")["state"], "busy")

        # Промпт обновился (harness поправил файл роли перед --resume) — PreInvocation доинжектит
        (gen / "prompt-backend.md").write_text("PROMPT_V2_BACKEND", encoding="utf-8")
        r3 = self.run_hook(AGY_SESSION, {
            "hookEventName": "PreInvocation",
            "conversationId": "conv-123",
            "invocationNum": 0,
        }, role="backend")
        out3 = json.loads(r3.stdout)
        self.assertIn("PROMPT_V2_BACKEND", out3["injectSteps"][0]["systemMessage"]["systemMessage"])

        # Stop с непрочитанным сообщением — продолжает цикл с текстом сообщения и остаётся busy
        bus.send(self.root, "frontend", "backend", "[ASK] endpoint?")
        r4 = self.run_hook(AGY_SESSION, {
            "hookEventName": "Stop",
            "conversationId": "conv-123",
            "terminationReason": "NO_TOOL_CALL",
        }, role="backend")
        out4 = json.loads(r4.stdout)
        self.assertEqual(out4["decision"], "continue")
        self.assertIn("[ASK] endpoint?", out4["reason"])
        self.assertEqual(bus.unread_count(self.root, "backend"), 0)
        self.assertEqual(bus.get_activity(self.root, "backend")["state"], "busy")

        # Stop без сообщений — пусто (агент спит -> idle)
        r5 = self.run_hook(AGY_SESSION, {
            "hookEventName": "Stop",
            "conversationId": "conv-123",
            "terminationReason": "NO_TOOL_CALL",
            "fullyIdle": True,
        }, role="backend")
        self.assertEqual(json.loads(r5.stdout), {})
        act = bus.get_activity(self.root, "backend")
        self.assertEqual(act["state"], "idle")
        self.assertTrue(act["fully_idle"])

    def test_agy_session_ignores_subagent_conversations(self):
        gen = self.root / ".claude/crew/state/gen"
        gen.mkdir(parents=True)
        (gen / "prompt-backend.agy.md").write_text("PROMPT_MAIN_BACKEND", encoding="utf-8")

        # Основная сессия сохраняет свой conversationId
        r_main = self.run_hook(AGY_SESSION, {
            "hookEventName": "SessionStart",
            "conversationId": "main-conv-1",
            "rootConversationId": "main-conv-1",
            "cwd": str(self.root),
        }, role="backend")
        self.assertEqual(r_main.returncode, 0, r_main.stderr)
        self.assertEqual((self.root / ".claude/crew/state/backend.agy.session").read_text().strip(), "main-conv-1")

        # Входящее сообщение для роли в шине
        bus.send(self.root, "manager", "backend", "[TASK] #42 for main session")

        # Сабагент (conversationId != rootConversationId) не перезаписывает session, не инжектит промпт и не забирает шину
        for ev in ("SessionStart", "PreInvocation", "Stop"):
            payload = {
                "hookEventName": ev,
                "conversationId": "sub-conv-99",
                "rootConversationId": "main-conv-1",
                "cwd": str(self.root),
            }
            if ev == "PreInvocation":
                payload["invocationNum"] = 0
            elif ev == "Stop":
                payload["terminationReason"] = "NO_TOOL_CALL"
            r_sub = self.run_hook(AGY_SESSION, payload, role="backend")
            self.assertEqual(r_sub.returncode, 0, r_sub.stderr)
            self.assertEqual(json.loads(r_sub.stdout), {})

        self.assertEqual((self.root / ".claude/crew/state/backend.agy.session").read_text().strip(), "main-conv-1")
        self.assertEqual(bus.unread_count(self.root, "backend"), 1)


if __name__ == "__main__":
    unittest.main()
