import os
import re
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from _util import drop_root, make_root, write_local

import crewlib


class ZonesTest(unittest.TestCase):
    def setUp(self):
        self.root = make_root()
        self.cfg = crewlib.load_config(self.root)

    def tearDown(self):
        drop_root(self.root)

    def deny(self, role, rel):
        return crewlib.check_write(role, self.root / rel, self.cfg, self.root)

    def test_own_zone_allowed_foreign_denied(self):
        self.assertIsNone(self.deny("backend", "server/api.py"))
        self.assertIn("`backend`", self.deny("frontend", "server/api.py"))
        self.assertIsNone(self.deny("frontend", "web/src/App.tsx"))

    def test_longest_zone_wins(self):
        self.cfg["roles"]["frontend"]["zones"].append("server/public")
        self.assertIsNone(self.deny("frontend", "server/public/index.html"))
        self.assertIsNotNone(self.deny("backend", "server/public/index.html"))

    def test_sandbox_and_plans_are_own(self):
        self.assertIsNone(self.deny("frontend", "sandbox/frontend/Demo.tsx"))
        self.assertIsNone(self.deny("frontend", "docs/plans/frontend/plan.md"))
        self.assertIsNotNone(self.deny("frontend", "sandbox/backend/x.py"))

    def test_shared_and_denied(self):
        self.assertIsNone(self.deny("frontend", "docs/inbox/backend/letter.md"))
        self.assertIsNotNone(self.deny("backend", "game/Saved/log.txt"))  # always_denied_dirs
        self.assertIsNotNone(self.deny("frontend", "game/Content/UI/A.uasset.meta"))  # denied_suffixes

    def test_outside_all_zones(self):
        self.assertIn("harness", self.deny("backend", "random/file.txt"))

    def test_messages_follow_lang(self):
        self.cfg["lang"] = "en"
        self.assertIn("zone", self.deny("frontend", "server/api.py"))
        self.cfg["lang"] = "de"  # неизвестный язык — английский
        self.assertIn("zone", self.deny("frontend", "server/api.py"))

    def test_normalize_variants(self):
        target = self.root / "web/src/A.ts"
        write_local(self.root, {"path_map": {"C:\\Projects\\Demo": str(self.root)}})
        for raw in (r"C:\Projects\Demo\web\src\A.ts", "web/src/A.ts", "web/x/../src/A.ts", str(target)):
            with self.subTest(raw=raw):
                self.assertEqual(crewlib.normalize_path(raw, self.root, self.root), target)
        self.assertIsNone(crewlib.normalize_path("", self.root, self.root))

    def test_config_without_optional_keys(self):
        cfg = {"roles": {"a": {"zones": ["x"], "mcp": [], "prompt": []}}}
        self.assertIsNone(crewlib.check_write("a", self.root / "x/f", cfg, self.root))
        self.assertIsNotNone(crewlib.check_write("a", self.root / "y/f", cfg, self.root))

    def test_auto_memory_role_writes_project_memory(self):
        """Автопамять Claude Code (~/.claude/projects/<путь проекта>/memory/) — вне проекта; пишет её роль с auto_memory."""
        conf = Path(tempfile.mkdtemp(prefix="crewconf-"))
        self.addCleanup(lambda: __import__("shutil").rmtree(conf, ignore_errors=True))
        mem = conf / "projects" / re.sub(r"[^A-Za-z0-9]", "-", str(self.root)) / "memory"
        # каталог теста лежит во временной папке ОС, а туда писать можно всем — здесь временная папка другая
        with mock.patch.dict(os.environ, {"CLAUDE_CONFIG_DIR": str(conf)}), \
                mock.patch.object(crewlib.tempfile, "gettempdir", return_value=str(self.root / "no-tmp")):
            self.assertIsNone(self.deny("harness", mem / "MEMORY.md"))
            self.assertIsNone(self.deny("harness", mem / "notes/x.md"))
            self.assertIsNotNone(self.deny("backend", mem / "MEMORY.md"))  # без права
            self.assertIsNotNone(self.deny("harness", mem.parent / "session.jsonl"))  # разговоры — не память
            self.assertIsNotNone(self.deny("harness", conf / "projects/-other-project/memory/x.md"))  # чужой проект


if __name__ == "__main__":
    unittest.main()
