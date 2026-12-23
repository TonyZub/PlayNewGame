"""Проект на 0.1.x (roles.json без новых ключей, project_rules.py старой формы) после обновления работает без правок."""
import json
import os
import shutil
import subprocess
import sys
import unittest

from _util import CREW_DIR, drop_root, make_root, write_local

import configcheck
import crewlib

sys.path.insert(0, str(CREW_DIR / "hooks"))
import pretool  # noqa: E402

V01 = CREW_DIR / "tests/fixtures/v01"
CREW = CREW_DIR / "bin/crew"


class CompatV01Test(unittest.TestCase):
    def setUp(self):
        self.root = make_root()
        crew = self.root / ".claude/crew"
        shutil.copy(V01 / "roles.json", crew / "roles.json")
        shutil.copy(V01 / "project_rules.py", crew / "project_rules.py")
        self.cfg = crewlib.load_config(self.root)
        for role in self.cfg["roles"]:
            (crew / "roles").mkdir(exist_ok=True)
            (crew / f"roles/{role}.md").write_text(f"# {role}\n", encoding="utf-8")
        write_local(self.root, {"python": sys.executable, "mcp": {"engine": {"type": "http", "url": "http://127.0.0.1:1/mcp"}}})

    def tearDown(self):
        drop_root(self.root)

    def decide(self, role, tool, args):
        payload = {"tool_name": tool, "tool_input": args, "cwd": str(self.root)}
        return pretool.decide(payload, role, self.cfg, self.root, now=1000)

    def run_cli(self, *args):
        env = dict(os.environ, CREW_ROOT=str(self.root))
        env.pop("CREW_ROLE", None)
        r = subprocess.run([sys.executable, str(CREW), *args], env=env, capture_output=True, timeout=30)
        r.stdout, r.stderr = r.stdout.decode("utf-8"), r.stderr.decode("utf-8")
        return r

    def test_hook_behaves_as_01(self):
        self.assertIn("`backend`", self.decide("frontend", "Write", {"file_path": "server/x.py"}))
        self.assertEqual(self.decide("frontend", "Write", {"file_path": "web/a.lock"}), "только backend пишет .lock")
        self.assertIsNone(self.decide("frontend", "mcp__engine__save_asset", {"path": "Content/UI/W.uasset"}))
        self.assertEqual(crewlib.lock_status("engine", self.cfg, self.root, now=1000)["owner"], "frontend")
        self.assertIn("frontend", self.decide("backend", "mcp__engine__spawn", {}))
        self.assertIn("frontend", crewlib.release("engine", "backend", self.root, "ru", self.cfg))
        crewlib.release("engine", "manager", self.root, "ru", self.cfg)  # manager по-прежнему снимает любую
        self.assertIsNone(crewlib.lock_status("engine", self.cfg, self.root, now=1000))

    def test_gen_and_check_work(self):
        self.assertEqual(self.run_cli("gen", "backend").returncode, 0)
        errors, _ = configcheck.check(self.root)
        self.assertEqual(errors, [])

    def test_migrate_only_adds_schema_and_is_idempotent(self):
        path = self.root / ".claude/crew/roles.json"
        before = json.loads(path.read_text(encoding="utf-8"))
        self.assertEqual(self.run_cli("migrate").returncode, 0)
        text = path.read_text(encoding="utf-8")
        self.assertEqual(json.loads(text), dict(before, schema=crewlib.SCHEMA))
        self.assertEqual(self.run_cli("migrate").returncode, 0)
        self.assertEqual(path.read_text(encoding="utf-8"), text)


if __name__ == "__main__":
    unittest.main()
