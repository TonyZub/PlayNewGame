"""Тесты CLI crew под Codex: --cli codex, генерация .codex/hooks.json и .codex/config.toml, build_codex_argv, resume."""
import json
import os
import subprocess
import sys
import unittest
from importlib.machinery import SourceFileLoader
from importlib.util import module_from_spec, spec_from_loader

from _util import CREW_DIR, drop_root, make_root, write_local

import crewlib

CREW = CREW_DIR / "bin/crew"


def load_crew():
    loader = SourceFileLoader("crew_cli_codex", str(CREW))
    mod = module_from_spec(spec_from_loader("crew_cli_codex", loader))
    loader.exec_module(mod)
    return mod


class CodexCliTest(unittest.TestCase):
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
                "modeler": {"command": "python3", "args": ["-m", "modeler"], "env": {"FOO": "bar"}},
            },
        })

    def tearDown(self):
        drop_root(self.root)

    def run_cli(self, *args, role=None, extra_env=None):
        env = dict(os.environ, CREW_ROOT=str(self.root))
        env.pop("CREW_ROLE", None)
        env.pop("CREW_CLI", None)
        env.pop("CREW_ROLE_CLI", None)
        if role:
            env["CREW_ROLE"] = role
        if extra_env:
            env.update(extra_env)
        return subprocess.run([sys.executable, str(CREW), *args], env=env, capture_output=True, text=True, timeout=20)

    def test_gen_codex_writes_hooks_config_toml_and_preserves_user_content(self):
        (self.root / ".codex").mkdir()
        (self.root / ".codex/config.toml").write_text('approval_policy = "on-request"\n', encoding="utf-8")
        (self.root / ".codex/hooks.json").write_text(json.dumps({
            "hooks": {"PreToolUse": [{"matcher": "Bash", "hooks": [{"type": "command", "command": "echo user"}]}]}
        }), encoding="utf-8")
        # CLAUDE.md + AGY bridge AGENTS.md → Codex prompt должен автоматически включить CLAUDE.md
        (self.root / "CLAUDE.md").write_text("# Demo\nSHARED_RULE_MARKER\n", encoding="utf-8")
        (self.root / "AGENTS.md").write_text("@[CLAUDE.md](CLAUDE.md)\n", encoding="utf-8")
        (self.crew_dir / "roles.codex.json").write_text(json.dumps({
            "roles": {"backend": {"model": "gpt-5.4", "effort": "high"}},
        }), encoding="utf-8")

        r = self.run_cli("--cli", "codex", "gen", "backend")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("codex", r.stdout)
        self.assertIn("gpt-5.4", r.stdout)

        # Повторный gen идемпотентен (не дублирует записи)
        r2 = self.run_cli("--cli", "codex", "gen", "backend")
        self.assertEqual(r2.returncode, 0, r2.stderr)

        hooks = json.loads((self.root / ".codex/hooks.json").read_text(encoding="utf-8"))["hooks"]
        pre_cmds = [h["command"] for grp in hooks["PreToolUse"] for h in grp["hooks"]]
        self.assertIn("echo user", pre_cmds)
        self.assertEqual(sum("pretool.py" in c for c in pre_cmds), 1)
        self.assertEqual(len(hooks["SessionStart"]), 1)
        self.assertEqual(len(hooks["Stop"]), 1)

        toml = (self.root / ".codex/config.toml").read_text(encoding="utf-8")
        self.assertIn('approval_policy = "on-request"', toml)
        self.assertIn('project_doc_fallback_filenames = ["CLAUDE.md"]', toml)
        self.assertIn("hooks = true", toml)
        self.assertIn("[mcp_servers.crew-bus]", toml)
        self.assertIn("[mcp_servers.engine]", toml)
        self.assertIn('url = "http://127.0.0.1:8090/mcp"', toml)
        self.assertIn("[mcp_servers.modeler]", toml)
        self.assertIn("[mcp_servers.modeler.env]", toml)

        prompt = (self.crew_dir / "state/gen/prompt-backend.codex.md").read_text(encoding="utf-8")
        self.assertIn("SHARED_RULE_MARKER", prompt)
        self.assertIn("crew wait", prompt)
        self.assertFalse((self.crew_dir / "state/gen/prompt-backend.md").exists())

    def test_build_codex_argv_isolation_deny_tools_and_resume(self):
        codex_home = self.root / "codex-home"
        os.environ["CODEX_HOME"] = str(codex_home)
        self.addCleanup(os.environ.pop, "CODEX_HOME", None)

        cfg = crewlib.load_config(self.root, "codex")
        cfg["roles"]["frontend"].update(model="gpt-5.4", effort="xhigh")
        local, _ = crewlib.read_local(self.root, "codex")

        self.assertIsNone(self.crew.pick_codex_session("frontend", False, self.root))
        argv = self.crew.build_codex_argv("frontend", cfg, self.root, None, local)
        self.assertEqual(argv[0], "codex")
        self.assertIn("--dangerously-bypass-approvals-and-sandbox", argv)
        self.assertIn("--model", argv)
        self.assertIn("gpt-5.4", argv)
        self.assertIn('model_reasoning_effort="xhigh"', argv)
        # modeler не в roles.frontend.mcp → отключён через -c
        self.assertIn("mcp_servers.modeler.enabled=false", argv)
        self.assertNotIn("mcp_servers.engine.enabled=false", argv)
        # deny_tools: mcp__engine__run_code запрещён для frontend → disabled_tools
        self.assertIn('mcp_servers.engine.disabled_tools=["run_code"]', argv)
        self.assertNotIn("resume", argv)

        # Сохранённая сессия, существующая в $CODEX_HOME/sessions/ → resume <sid>
        (self.crew_dir / "state/frontend.codex.session").write_text("sess-42\n", encoding="utf-8")
        rollout = codex_home / "sessions/2026/12/13/rollout-2026-12-13-sess-42.jsonl"
        rollout.parent.mkdir(parents=True)
        rollout.write_text("{}\n", encoding="utf-8")
        self.assertEqual(self.crew.pick_codex_session("frontend", False, self.root), "sess-42")
        argv_r = self.crew.build_codex_argv("frontend", cfg, self.root, "sess-42", local)
        self.assertEqual(argv_r[-2:], ["resume", "sess-42"])

        # --new очищает сохранённый id
        self.assertIsNone(self.crew.pick_codex_session("frontend", True, self.root))

    def test_up_uses_separate_roles_for_codex(self):
        (self.crew_dir / "local.codex.json").write_text(
            json.dumps({"roles": ["manager", "frontend"]}), encoding="utf-8",
        )
        r = self.run_cli("--cli", "codex", "up")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("frontend", r.stdout)
        self.assertNotIn("backend", r.stdout)


if __name__ == "__main__":
    unittest.main()
