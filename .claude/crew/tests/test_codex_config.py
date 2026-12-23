"""Тесты конфигов Codex: roles.codex.json, local.codex.json, выбор движка cli и crew check."""
import json
import unittest

from _util import drop_root, make_root, write_local

import configcheck
import crewlib


class CodexConfigTest(unittest.TestCase):
    def setUp(self):
        self.root = make_root()
        self.crew_dir = self.root / ".claude/crew"
        roles_dir = self.crew_dir / "roles"
        roles_dir.mkdir(parents=True, exist_ok=True)
        cfg = crewlib.load_config(self.root)
        for r in cfg["roles"]:
            (roles_dir / f"{r}.md").write_text(f"# {r}\n", encoding="utf-8")

    def tearDown(self):
        drop_root(self.root)

    def write_json(self, name: str, data) -> None:
        (self.crew_dir / name).write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")

    def test_load_config_overlays_roles_codex_json(self):
        self.write_json("roles.codex.json", {
            "session": "crew-codex",
            "roles": {
                "backend": {"model": "gpt-5.4", "effort": "high"},
                "auditor": {"zones": ["docs/audit"], "mcp": [], "prompt": [".claude/crew/roles/manager.md"]},
            },
        })
        base = crewlib.load_config(self.root)
        self.assertNotIn("auditor", base["roles"])
        codex = crewlib.load_config(self.root, cli="codex")
        self.assertEqual(codex["session"], "crew-codex")
        self.assertEqual(codex["roles"]["backend"]["zones"], base["roles"]["backend"]["zones"])
        self.assertEqual(codex["roles"]["backend"]["model"], "gpt-5.4")
        self.assertEqual(codex["roles"]["backend"]["effort"], "high")
        self.assertIn("auditor", codex["roles"])

    def test_read_local_merges_local_codex_json_with_separate_roles(self):
        write_local(self.root, {
            "python": "/usr/bin/python3",
            "mux": "tmux",
            "roles": ["manager", "backend"],
            "mcp": {"engine": {"url": "http://127.0.0.1:8090/mcp"}},
        })
        self.write_json("local.codex.json", {
            "roles": ["manager", "frontend"],
            "mcp": {"docs": {"command": "npx", "args": ["-y", "docs-mcp"]}},
        })
        loc_c, err = crewlib.read_local(self.root, cli="codex")
        self.assertIsNone(err)
        self.assertEqual(loc_c["roles"], ["manager", "frontend"])
        self.assertEqual(loc_c["python"], "/usr/bin/python3")
        self.assertIn("engine", loc_c["mcp"])
        self.assertIn("docs", loc_c["mcp"])

    def test_codex_only_machine_auto_detects(self):
        (self.crew_dir / "local.json").unlink()
        self.write_json("local.codex.json", {"python": "/usr/bin/python3", "mux": "none", "roles": ["manager"]})
        cfg = crewlib.load_config(self.root)
        self.assertEqual(crewlib.default_cli(cfg, None, None, root=self.root), "codex")

    def test_check_validates_codex_cli_and_roles_codex_json(self):
        cfg = crewlib.load_config(self.root)
        cfg["schema"] = crewlib.SCHEMA
        cfg["roles"]["backend"]["cli"] = "codex"
        self.write_json("roles.json", cfg)
        self.write_json("roles.codex.json", {
            "roles": {"backend": {"model": "gpt-5.4", "effort": "xhigh"}},
        })
        local = {"python": "/usr/bin/python3", "mcp": {"engine": {"url": "http://127.0.0.1:1/mcp"}}}
        self.assertEqual(configcheck.check(self.root, None, local), ([], []))

        # Битый roles.codex.json ловится даже обычным crew check
        (self.crew_dir / "roles.codex.json").write_text("{", encoding="utf-8")
        errors, _ = configcheck.check(self.root, None, local)
        self.assertTrue(any("roles.codex.json" in e for e in errors), errors)


if __name__ == "__main__":
    unittest.main()
