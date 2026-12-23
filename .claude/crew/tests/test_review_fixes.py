"""Проверки по итогам финального ревью 0.1.0."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from _util import CREW_DIR, drop_root, make_root

import crewlib

sys.path.insert(0, str(CREW_DIR / "hooks"))
import pretool  # noqa: E402

KIT = CREW_DIR


class ReviewFixesTest(unittest.TestCase):
    def setUp(self):
        self.root = make_root()
        self.cfg = crewlib.load_config(self.root)

    def tearDown(self):
        drop_root(self.root)

    def decide(self, role, tool, args, cfg=None):
        payload = {"tool_name": tool, "tool_input": args, "cwd": str(self.root)}
        return pretool.decide(payload, role, cfg or self.cfg, self.root, now=1000)

    # Important 1: сломанный project_rules.py можно починить
    def test_broken_rules_can_be_fixed_by_harness(self):
        (self.root / ".claude/crew/project_rules.py").write_text("def check(:\n", encoding="utf-8")
        self.assertIsNone(self.decide("harness", "Write", {"file_path": ".claude/crew/project_rules.py"}))
        self.assertIsNone(self.decide("harness", "Bash", {"command": "cat > .claude/crew/project_rules.py <<'EOF'\nx\nEOF"}))
        self.assertIn("project_rules.py", self.decide("backend", "Write", {"file_path": "server/x.py"}))

    # Minor 1: SystemExit в правилах — отказ, а не тишина
    def test_rules_system_exit_denies(self):
        (self.root / ".claude/crew/project_rules.py").write_text("import sys\nsys.exit(0)\n", encoding="utf-8")
        self.assertIn("project_rules.py", self.decide("backend", "Write", {"file_path": "server/x.py"}))

    # Important 6: короткий project_path не цепляет чужие слова
    def test_short_project_path_needs_boundary(self):
        cfg = dict(self.cfg, editors={"unreal": {"mcp_prefix": "unreal", "project_path": "Game", "readonly_tools": [],
                                                 "ignore_dirs": ["Saved"]}})
        crewlib.acquire("unreal", "backend", cfg, self.root, now=1000)
        for cmd in ("mkdir -p sandbox/gameplay", "rm docs/endgame.md", "echo hi > notes/game_ideas.md",
                    "python3 tools/endgame_report.py"):
            with self.subTest(cmd=cmd):
                self.assertIsNone(self.decide("frontend", "Bash", {"command": cmd}, cfg))
        self.assertIsNotNone(self.decide("frontend", "Bash", {"command": "rm Game/Content/a.uasset"}, cfg))
        self.assertIsNotNone(self.decide("frontend", "Bash", {"command": "echo x > ./Game/Config/a.ini"}, cfg))


class KitCommandsTest(unittest.TestCase):
    def project(self):
        project = Path(tempfile.mkdtemp(prefix="crewproj-"))
        self.addCleanup(shutil.rmtree, project, True)
        crew = project / ".claude/crew"
        for d in ("bin", "lib", "hooks"):
            shutil.copytree(KIT / d, crew / d, ignore=shutil.ignore_patterns("__pycache__"))
        shutil.copy(KIT / "VERSION", crew / "VERSION")
        (crew / "roles.json").write_text(json.dumps({"roles": {"manager": {"zones": [], "mcp": [], "prompt": []}}}))
        return project

    # Important 2: self-update в сам себя — отказ, набор цел
    def test_self_update_into_itself_refused(self):
        project = self.project()
        crew = project / ".claude/crew"
        env = dict(os.environ, CREW_ROOT=str(project))
        r = subprocess.run([sys.executable, str(crew / "bin/crew"), "self-update", str(crew)], env=env,
                           capture_output=True, text=True, timeout=30)
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertTrue((crew / "bin/crew").exists())
        self.assertTrue((crew / "lib/crewlib.py").exists())

    # Important 4: глобальный crew находит проект по текущей папке
    def test_global_launcher_finds_nearest_project(self):
        a, b = self.project(), self.project()
        (b / "web/src").mkdir(parents=True)
        env = {k: v for k, v in os.environ.items() if k not in ("CREW_ROOT", "CREW_ROLE")}
        r = subprocess.run([sys.executable, str(KIT / "bin/crew-global"), "status"], cwd=str(b / "web/src"), env=env,
                           capture_output=True, text=True, timeout=30)
        self.assertEqual(r.returncode, 0, r.stderr)
        r2 = subprocess.run([sys.executable, str(KIT / "bin/crew-global"), "status"], cwd=tempfile.gettempdir(), env=env,
                            capture_output=True, text=True, timeout=30)
        self.assertEqual(r2.returncode, 2)
        self.assertIn(".claude/crew", r2.stderr)

    # Important 5: Windows-обёртка crew.cmd рядом с bin/crew
    def test_windows_cmd_shim_present(self):
        text = (KIT / "bin/crew.cmd").read_text(encoding="utf-8")
        self.assertIn('"%~dp0crew"', text)
        self.assertNotIn("hm", text.replace("%~dp0", ""))


@unittest.skipUnless((KIT / "templates").is_dir(), "шаблоны — только в репозитории ai-crew")
class TemplateSectionsTest(unittest.TestCase):
    # Important 7: готовые тексты разделов «Задачи» и «Брони»
    def test_sections_shipped_both_languages(self):
        for lang in ("ru", "en"):
            for name in ("tasks-board.md", "tasks-files.md", "editors.md"):
                with self.subTest(lang=lang, name=name):
                    self.assertTrue((KIT / "templates" / lang / "sections" / name).is_file())
        board = (KIT / "templates/ru/sections/tasks-board.md").read_text(encoding="utf-8")
        for must in ("Ready", "Done", "In review", "crew board comment", "crew commit"):
            self.assertIn(must, board)


if __name__ == "__main__":
    unittest.main()
