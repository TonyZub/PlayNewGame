"""Тесты CLI crew под Antigravity: --cli agy, генерация .agents/, build_agy_argv, send/inbox/wait/agents, up."""
import json
import os
import subprocess
import sys
import threading
import time
import unittest
from importlib.machinery import SourceFileLoader
from importlib.util import module_from_spec, spec_from_loader
from pathlib import Path

from _util import CREW_DIR, drop_root, make_root, write_local

import crewlib

CREW = CREW_DIR / "bin/crew"


def load_crew():
    loader = SourceFileLoader("crew_cli_agy", str(CREW))
    mod = module_from_spec(spec_from_loader("crew_cli_agy", loader))
    loader.exec_module(mod)
    return mod


class AgyCliTest(unittest.TestCase):
    def setUp(self):
        self.root = make_root()
        self.crew = load_crew()
        self.crew_dir = self.root / ".claude/crew"
        roles_dir = self.crew_dir / "roles"
        roles_dir.mkdir(parents=True, exist_ok=True)
        cfg = crewlib.load_config(self.root)
        cfg["schema"] = crewlib.SCHEMA
        (self.crew_dir / "roles.json").write_text(json.dumps(cfg, ensure_ascii=False), encoding="utf-8")
        for r in cfg["roles"]:
            (roles_dir / f"{r}.md").write_text(f"# {r}\n", encoding="utf-8")
        write_local(self.root, {
            "python": sys.executable,
            "mux": "none",
            "roles": ["manager", "backend"],
            "mcp": {
                "engine": {"type": "http", "url": "http://127.0.0.1:8090/mcp"},
                "modeler": {"command": "python3", "args": ["-m", "modeler"]},
            },
        })

    def tearDown(self):
        drop_root(self.root)

    def run_cli(self, *args, role=None, cli_env=None, extra_env=None, stdin_text=None):
        env = dict(os.environ, CREW_ROOT=str(self.root))
        env.pop("CREW_ROLE", None)
        env.pop("CREW_CLI", None)
        if role:
            env["CREW_ROLE"] = role
        if cli_env:
            env["CREW_CLI"] = cli_env
        if extra_env:
            env.update(extra_env)
        return subprocess.run(
            [sys.executable, str(CREW), *args],
            input=stdin_text, env=env, capture_output=True, text=True, timeout=20,
        )

    def test_gen_agy_writes_settings_hooks_and_mcp_preserving_user_entries(self):
        # Пользовательские записи в .agents/hooks.json и .agents/mcp_config.json должны сохраниться
        (self.root / ".agents").mkdir()
        (self.root / ".agents/hooks.json").write_text(json.dumps({"my-lint": {"Stop": []}}), encoding="utf-8")
        (self.root / ".agents/mcp_config.json").write_text(
            json.dumps({"mcpServers": {"my-srv": {"url": "http://127.0.0.1:7777/mcp"}}}), encoding="utf-8",
        )
        (self.crew_dir / "roles.agy.json").write_text(json.dumps({
            "roles": {"backend": {"model": "gemini-4-neon-high", "effort": "high"}},
        }), encoding="utf-8")

        r = self.run_cli("--cli", "agy", "gen", "backend")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("agy", r.stdout)
        self.assertIn("gemini-4-neon-high", r.stdout)

        settings = json.loads((self.crew_dir / "state/gen/settings-backend.agy.json").read_text(encoding="utf-8"))
        deny = settings["permissions"]["deny"]
        # backend не имеет права на modeler MCP (у него только engine)
        self.assertIn("mcp(modeler/*)", deny)
        self.assertNotIn("mcp(engine/*)", deny)
        self.assertNotIn("mcp(crew-bus/*)", deny)

        hooks = json.loads((self.root / ".agents/hooks.json").read_text(encoding="utf-8"))
        self.assertIn("my-lint", hooks)
        self.assertIn("ai-crew", hooks)
        self.assertIn("SessionStart", hooks["ai-crew"])
        self.assertIn("PreToolUse", hooks["ai-crew"])
        self.assertIn("PreInvocation", hooks["ai-crew"])
        self.assertIn("Stop", hooks["ai-crew"])

        mcp = json.loads((self.root / ".agents/mcp_config.json").read_text(encoding="utf-8"))["mcpServers"]
        self.assertIn("my-srv", mcp)
        self.assertIn("crew-bus", mcp)
        self.assertEqual(mcp["engine"], {"url": "http://127.0.0.1:8090/mcp"})  # без поля type
        self.assertEqual(mcp["modeler"], {"command": "python3", "args": ["-m", "modeler"]})

        # Промпт AGY лежит в отдельном файле prompt-<роль>.agy.md (не затирает Claude) и содержит подсказку о шине
        prompt = (self.crew_dir / "state/gen/prompt-backend.agy.md").read_text(encoding="utf-8")
        self.assertIn("crew wait", prompt)
        self.assertIn("send_message", prompt)
        self.assertFalse((self.crew_dir / "state/gen/prompt-backend.md").exists())

    def test_build_agy_argv_and_pick_agy_session(self):
        agy_dir = self.root / "agy-data"
        os.environ["ANTIGRAVITY_APP_DATA_DIR"] = str(agy_dir)
        self.addCleanup(os.environ.pop, "ANTIGRAVITY_APP_DATA_DIR", None)

        cfg = crewlib.load_config(self.root, "agy")
        cfg["roles"]["backend"].update(model="gemini-4-neon-high", effort="high")
        local, _ = crewlib.read_local(self.root, "agy")

        self.assertIsNone(self.crew.pick_agy_session("backend", False, self.root))
        argv = self.crew.build_agy_argv("backend", cfg, self.root, None, local)
        self.assertEqual(argv[0], "agy")
        self.assertIn("--dangerously-skip-permissions", argv)
        self.assertIn("--settings", argv)
        self.assertIn("--model", argv)
        self.assertIn("gemini-4-neon-high", argv)
        self.assertNotIn("--resume", argv)

        # Сохранённый conversationId, существующий на диске → --resume
        (self.crew_dir / "state/backend.agy.session").write_text("conv-777\n", encoding="utf-8")
        (agy_dir / "conversations").mkdir(parents=True)
        (agy_dir / "conversations/conv-777.db").write_bytes(b"sqlite")
        self.assertEqual(self.crew.pick_agy_session("backend", False, self.root), "conv-777")
        argv_r = self.crew.build_agy_argv("backend", cfg, self.root, "conv-777", local)
        self.assertEqual(argv_r[-2:], ["--resume", "conv-777"])

        # --new очищает сохранённый id
        self.assertIsNone(self.crew.pick_agy_session("backend", True, self.root))

    def test_up_uses_separate_roles_for_claude_vs_agy(self):
        (self.crew_dir / "local.agy.json").write_text(
            json.dumps({"roles": ["manager", "frontend"]}), encoding="utf-8",
        )
        r_c = self.run_cli("up")
        self.assertEqual(r_c.returncode, 0, r_c.stderr)
        self.assertIn("backend", r_c.stdout)
        self.assertNotIn("frontend", r_c.stdout)

        r_a = self.run_cli("--cli", "agy", "up")
        self.assertEqual(r_a.returncode, 0, r_a.stderr)
        self.assertIn("frontend", r_a.stdout)
        self.assertNotIn("backend", r_a.stdout)

    def test_launch_env_strips_antigravity_parent_vars(self):
        old = os.environ.get("ANTIGRAVITY_CONVERSATION_ID")
        old_root = os.environ.get("ANTIGRAVITY_ROOT_CONVERSATION_ID")
        os.environ["ANTIGRAVITY_CONVERSATION_ID"] = "parent-conv"
        os.environ["ANTIGRAVITY_ROOT_CONVERSATION_ID"] = "parent-root"
        os.environ["ANTIGRAVITY_CSRF_TOKEN"] = "tok"
        self.addCleanup(lambda: (
            os.environ.pop("ANTIGRAVITY_CSRF_TOKEN", None),
            os.environ.__setitem__("ANTIGRAVITY_CONVERSATION_ID", old) if old else os.environ.pop("ANTIGRAVITY_CONVERSATION_ID", None),
            os.environ.__setitem__("ANTIGRAVITY_ROOT_CONVERSATION_ID", old_root) if old_root else os.environ.pop("ANTIGRAVITY_ROOT_CONVERSATION_ID", None),
        ))
        local, _ = crewlib.read_local(self.root, "agy")
        env = self.crew.launch_env("backend", self.root, local, cli="agy")
        self.assertNotIn("ANTIGRAVITY_CONVERSATION_ID", env)
        self.assertNotIn("ANTIGRAVITY_ROOT_CONVERSATION_ID", env)
        self.assertNotIn("ANTIGRAVITY_CSRF_TOKEN", env)
        self.assertNotIn("CREW_CLI", env)
        self.assertEqual(env["CREW_ROLE_CLI"], "agy")
        self.assertEqual(env["CREW_ROLE"], "backend")

    def test_hybrid_up_uses_agy_local_mcp_and_ignores_parent_role_cli(self):
        # В гибридной команде backend на agy со своим MCP в local.agy.json;
        # запуск crew up из роли harness (CREW_ROLE_CLI=claude) не должен перебивать roles.backend.cli!
        cfg = crewlib.load_config(self.root)
        cfg["roles"]["backend"]["cli"] = "agy"
        cfg["roles"]["backend"]["mcp"] = ["godot"]
        (self.crew_dir / "roles.json").write_text(json.dumps(cfg, ensure_ascii=False), encoding="utf-8")
        (self.crew_dir / "local.agy.json").write_text(json.dumps({
            "mcp": {"godot": {"url": "http://127.0.0.1:8123/mcp"}},
        }), encoding="utf-8")
        r = self.run_cli("up", role="harness", extra_env={"CREW_ROLE_CLI": "claude"})
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertNotIn("пропущена `backend`", r.stdout)
        self.assertIn("backend", r.stdout)

    def test_agy_only_machine_auto_detects_local_agy_json(self):
        (self.crew_dir / "local.json").unlink()
        (self.crew_dir / "local.agy.json").write_text(json.dumps({
            "python": sys.executable, "mux": "none", "roles": ["manager"],
        }), encoding="utf-8")
        r_chk = self.run_cli("check")
        self.assertEqual(r_chk.returncode, 0, r_chk.stdout + r_chk.stderr)
        r_up = self.run_cli("up")
        self.assertEqual(r_up.returncode, 0, r_up.stderr)
        self.assertIn("manager", r_up.stdout)

    def test_check_catches_broken_local_agy_json(self):
        (self.crew_dir / "local.agy.json").write_text("{", encoding="utf-8")
        r = self.run_cli("check")
        self.assertEqual(r.returncode, 2)
        self.assertIn("local.agy.json", r.stdout)

    def test_send_missing_file_and_wait_bad_timeout_clean_errors(self):
        r1 = self.run_cli("send", "backend", "--file", str(self.root / "no-such.txt"), role="manager")
        self.assertEqual(r1.returncode, 2)
        self.assertNotIn("Traceback", r1.stderr)
        r2 = self.run_cli("wait", "--timeout", "abc", role="backend")
        self.assertEqual(r2.returncode, 2)
        self.assertTrue(r2.stderr.strip())

    def test_cli_send_inbox_wait_agents(self):
        r_ag = self.run_cli("agents")
        self.assertEqual(r_ag.returncode, 0, r_ag.stderr)
        self.assertIn("backend", r_ag.stdout)

        r_send = self.run_cli("send", "backend", "[TASK]", "#9", "fix bug", role="manager")
        self.assertEqual(r_send.returncode, 0, r_send.stderr)
        self.assertIn("backend", r_send.stdout)

        r_peek = self.run_cli("inbox", "--peek", role="backend")
        self.assertEqual(r_peek.returncode, 0, r_peek.stderr)
        self.assertIn("[TASK] #9 fix bug", r_peek.stdout)

        r_pop = self.run_cli("inbox", role="backend")
        self.assertEqual(r_pop.returncode, 0, r_pop.stderr)
        self.assertIn("[TASK] #9 fix bug", r_pop.stdout)

        r_empty = self.run_cli("inbox", role="backend")
        self.assertEqual(r_empty.returncode, 0)
        self.assertNotIn("#9", r_empty.stdout)

        # wait просыпается от send из другого потока
        def send_later():
            time.sleep(0.2)
            self.run_cli("send", "backend", "[ASK] ping", role="frontend")

        t = threading.Thread(target=send_later)
        t.start()
        r_wait = self.run_cli("wait", "--timeout", "5", role="backend")
        t.join()
        self.assertEqual(r_wait.returncode, 0, r_wait.stderr)
        self.assertIn("[ASK] ping", r_wait.stdout)

        # wait с таймаутом возвращает код 1
        r_to = self.run_cli("wait", "--timeout", "0.1", role="backend")
        self.assertEqual(r_to.returncode, 1)

        # wake без непрочитанных и с неизвестной ролью
        r_wake_empty = self.run_cli("wake")
        self.assertEqual(r_wake_empty.returncode, 0, r_wake_empty.stderr)
        r_wake_bad = self.run_cli("wake", "ghost")
        self.assertEqual(r_wake_bad.returncode, 2)


if __name__ == "__main__":
    unittest.main()
