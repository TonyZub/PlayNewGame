"""Тесты конфигов Antigravity: roles.agy.json, local.agy.json, выбор движка cli и crew check."""
import json
import unittest

from _util import drop_root, make_root, write_local

import configcheck
import crewlib


class AgyConfigTest(unittest.TestCase):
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

    def test_load_config_overlays_roles_agy_json(self):
        self.write_json("roles.agy.json", {
            "session": "crew-agy",
            "roles": {
                "backend": {"model": "gemini-4-neon-high", "effort": "high"},
                "reviewer": {"zones": ["docs/review"], "mcp": [], "prompt": [".claude/crew/roles/manager.md"]},
            },
        })
        base = crewlib.load_config(self.root)
        self.assertNotIn("reviewer", base["roles"])
        self.assertIsNone(base.get("session"))
        self.assertIsNone(base["roles"]["backend"].get("model"))

        agy = crewlib.load_config(self.root, cli="agy")
        self.assertEqual(agy["session"], "crew-agy")
        # Зоны, mcp и prompt backend унаследованы из roles.json; model и effort взяты из roles.agy.json
        self.assertEqual(agy["roles"]["backend"]["zones"], base["roles"]["backend"]["zones"])
        self.assertEqual(agy["roles"]["backend"]["mcp"], base["roles"]["backend"]["mcp"])
        self.assertEqual(agy["roles"]["backend"]["model"], "gemini-4-neon-high")
        self.assertEqual(agy["roles"]["backend"]["effort"], "high")
        # Роль только для agy тоже добавилась
        self.assertIn("reviewer", agy["roles"])

    def test_read_local_merges_local_agy_json_with_separate_roles(self):
        write_local(self.root, {
            "python": "/usr/bin/python3",
            "mux": "tmux",
            "roles": ["manager", "backend"],
            "mcp": {"engine": {"url": "http://127.0.0.1:8090/mcp"}},
            "path_map": {"C:\\Demo": "/c/Demo"},
            "github": "alice",
        })
        self.write_json("local.agy.json", {
            "roles": ["manager", "frontend"],
            "mcp": {"extra": {"url": "http://127.0.0.1:9000/mcp"}},
        })
        loc_claude, err = crewlib.read_local(self.root, cli="claude")
        self.assertIsNone(err)
        self.assertEqual(loc_claude["roles"], ["manager", "backend"])
        self.assertNotIn("extra", loc_claude["mcp"])

        loc_agy, err = crewlib.read_local(self.root, cli="agy")
        self.assertIsNone(err)
        self.assertEqual(loc_agy["roles"], ["manager", "frontend"])
        self.assertEqual(loc_agy["python"], "/usr/bin/python3")
        self.assertEqual(loc_agy["github"], "alice")
        self.assertIn("engine", loc_agy["mcp"])
        self.assertIn("extra", loc_agy["mcp"])

    def test_local_agy_json_works_without_local_json(self):
        (self.crew_dir / "local.json").unlink()
        self.write_json("local.agy.json", {"python": "/usr/bin/python3", "mux": "none", "roles": ["manager"]})
        loc, err = crewlib.read_local(self.root, cli="agy")
        self.assertIsNone(err)
        self.assertEqual(loc["roles"], ["manager"])
        # Для claude local.json по-прежнему отсутствует
        loc_c, err_c = crewlib.read_local(self.root, cli="claude")
        self.assertIsNone(loc_c)
        self.assertIsNone(err_c)

    def test_role_cli_precedence(self):
        cfg = crewlib.load_config(self.root)
        self.assertEqual(crewlib.role_cli("backend", cfg), "claude")
        cfg["cli"] = "agy"
        self.assertEqual(crewlib.role_cli("backend", cfg), "agy")
        self.assertEqual(crewlib.role_cli("backend", cfg, {"cli": "claude"}), "claude")
        cfg["roles"]["backend"]["cli"] = "agy"
        self.assertEqual(crewlib.role_cli("backend", cfg, {"cli": "claude"}), "agy")
        # Явный флаг --cli перекрывает всё
        self.assertEqual(crewlib.role_cli("backend", cfg, {"cli": "claude"}, cli_override="claude"), "claude")

    def test_check_validates_cli_and_roles_agy_json(self):
        cfg = crewlib.load_config(self.root)
        cfg["schema"] = crewlib.SCHEMA
        cfg["cli"] = "agy"
        cfg["roles"]["backend"]["cli"] = "claude"
        self.write_json("roles.json", cfg)
        self.write_json("roles.agy.json", {
            "roles": {"backend": {"model": "gemini-4-neon-high", "effort": "high"}},
        })
        local = {"python": "/usr/bin/python3", "mcp": {"engine": {"url": "http://127.0.0.1:1/mcp"}}}
        self.assertEqual(configcheck.check(self.root, None, local), ([], []))

        cfg["cli"] = "bogus"
        self.write_json("roles.json", cfg)
        errors, _ = configcheck.check(self.root, None, local)
        self.assertTrue(any("bogus" in e for e in errors), errors)

        cfg["cli"] = "claude"
        cfg["roles"]["backend"]["cli"] = "nope"
        self.write_json("roles.json", cfg)
        errors, _ = configcheck.check(self.root, None, local)
        self.assertTrue(any("nope" in e for e in errors), errors)

    def test_check_catches_broken_roles_agy_json(self):
        cfg = crewlib.load_config(self.root)
        cfg["schema"] = crewlib.SCHEMA
        self.write_json("roles.json", cfg)
        (self.crew_dir / "roles.agy.json").write_text("{", encoding="utf-8")
        errors, _ = configcheck.check(self.root, None, None)
        self.assertTrue(any("roles.agy.json" in e for e in errors), errors)

    def test_check_catches_incomplete_agy_only_role(self):
        cfg = crewlib.load_config(self.root)
        cfg["schema"] = crewlib.SCHEMA
        self.write_json("roles.json", cfg)
        self.write_json("roles.agy.json", {"roles": {"reviewer": {"model": "gemini-4-neon-high"}}})
        errors, _ = configcheck.check(self.root, None, None)
        self.assertTrue(any("reviewer" in e and "zones" in e for e in errors), errors)


if __name__ == "__main__":
    unittest.main()
