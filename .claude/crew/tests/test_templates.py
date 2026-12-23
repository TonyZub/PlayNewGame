import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from _util import CREW_DIR

KIT = CREW_DIR  # в репозитории ai-crew тесты лежат в tests/, шаблоны — в templates/
TEMPLATES = KIT / "templates"
SECTIONS = {
    "ru": ["Кто ты", "Экспертиза", "Как думаешь", "Решения", "С кем работаешь", "Чего не делаешь", "Готово", "Образец"],
    "en": ["Who you are", "Expertise", "How you think", "Decisions", "Who you work with", "What you don't do", "Done", "Example"],
}


@unittest.skipUnless(TEMPLATES.is_dir(), "шаблоны есть только в репозитории ai-crew, не в копии проекта")
class TemplatesTest(unittest.TestCase):
    def test_templates_parallel(self):
        ru = {p.relative_to(TEMPLATES / "ru") for p in (TEMPLATES / "ru").rglob("*") if p.is_file()}
        en = {p.relative_to(TEMPLATES / "en") for p in (TEMPLATES / "en").rglob("*") if p.is_file()}
        self.assertEqual(ru, en)

    def test_role_template_sections(self):
        for lang, heads in SECTIONS.items():
            for f in ["role.md", "roles/manager.md", "roles/harness.md"]:
                text = (TEMPLATES / lang / f).read_text(encoding="utf-8")
                with self.subTest(lang=lang, file=f):
                    self.assertEqual([h for h in heads if f"## {h}" not in text], [])

    def test_roles_template_valid_json_with_manager_and_harness(self):
        cfg = json.loads((TEMPLATES / "roles.json").read_text(encoding="utf-8"))
        self.assertLessEqual({"manager", "harness"}, set(cfg["roles"]))
        self.assertIn(cfg["lang"], ("ru", "en"))

    def test_shared_session_registry_documented(self):
        guide = (KIT / "GUIDE.md").read_text(encoding="utf-8")
        machine = guide.split("### Машина", 1)[1].split("\n## ", 1)[0]
        self.assertIn("~/.claude/sessions", machine)
        inspect = guide.split("## Шаг 2.", 1)[1].split("\n## ", 1)[0]
        self.assertIn("cwd", inspect)
        for lang, head in (("ru", "## Как думаешь"), ("en", "## How you think")):
            text = (TEMPLATES / lang / "roles/harness.md").read_text(encoding="utf-8")
            with self.subTest(lang=lang):
                self.assertIn("crew status", text.split(head, 1)[1].split("\n## ", 1)[0])

    def test_example_rules_use_ctx(self):
        import crewlib
        import importlib.util
        spec = importlib.util.spec_from_file_location("example_rules", TEMPLATES / "project_rules.example.py")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        self.assertEqual(crewlib.rules_call_style(mod.check), "ctx")
        self.assertTrue(callable(mod.clean_output) and callable(mod.mcp_write_paths))

    def test_example_bridge_documents_hook_tools(self):
        text = (TEMPLATES / "project_rules.example.py").read_text(encoding="utf-8")
        self.assertIn('"hook_tools": {"pre": ["mcp__bridge__sync"', text)

    def test_roles_template_passes_check(self):
        import configcheck
        import crewlib
        root = Path(tempfile.mkdtemp(prefix="crewtpl-"))
        self.addCleanup(shutil.rmtree, root, True)
        (root / ".claude/crew").mkdir(parents=True)
        shutil.copy(TEMPLATES / "roles.json", root / ".claude/crew/roles.json")
        cfg = json.loads((TEMPLATES / "roles.json").read_text(encoding="utf-8"))
        self.assertEqual(cfg.get("schema"), crewlib.SCHEMA)
        for spec in cfg["roles"].values():
            for p in spec["prompt"]:
                (root / p).parent.mkdir(parents=True, exist_ok=True)
                (root / p).write_text("# role\n", encoding="utf-8")
        self.assertEqual(configcheck.check(root), ([], []))

    def test_manager_asks_lead_rule_present(self):
        self.assertIn("только через её лида", (TEMPLATES / "ru/roles/manager.md").read_text(encoding="utf-8"))
        self.assertIn("only through its lead", (TEMPLATES / "en/roles/manager.md").read_text(encoding="utf-8"))

    def test_agy_templates_and_migrate_doc_present(self):
        self.assertIn("@[CLAUDE.md](CLAUDE.md)", (TEMPLATES / "AGENTS.md").read_text(encoding="utf-8"))
        agy_roles = json.loads((TEMPLATES / "roles.agy.example.json").read_text(encoding="utf-8"))
        self.assertIn("roles", agy_roles)
        agy_local = json.loads((TEMPLATES / "local.agy.example.json").read_text(encoding="utf-8"))
        self.assertEqual(agy_local.get("cli"), "agy")
        codex_roles = json.loads((TEMPLATES / "roles.codex.example.json").read_text(encoding="utf-8"))
        self.assertIn("roles", codex_roles)
        codex_local = json.loads((TEMPLATES / "local.codex.example.json").read_text(encoding="utf-8"))
        self.assertEqual(codex_local.get("cli"), "codex")
        migrate = (KIT / "MIGRATE.md").read_text(encoding="utf-8")
        self.assertIn("Claude Code → Antigravity", migrate)
        self.assertIn("Antigravity (`agy`) → Claude Code", migrate)
        self.assertIn("→ Codex (`codex`)", migrate)
        for doc in ("GUIDE.md", "MIGRATE.md"):
            text = (KIT / doc).read_text(encoding="utf-8")
            self.assertNotIn("agy -p --", text, f"{doc}: -p в agy принимает промпт аргументом, флаги должны идти до -p")
            self.assertNotIn("agy -p \\\n", text, f"{doc}: -p в agy принимает промпт аргументом, флаги должны идти до -p")


@unittest.skipUnless((KIT / "VERSION").exists(), "нужен корень набора")
class SelfUpdateTest(unittest.TestCase):
    def test_self_update_keeps_project_files(self):
        project = Path(tempfile.mkdtemp(prefix="crewproj-"))
        self.addCleanup(shutil.rmtree, project, True)
        crew = project / ".claude/crew"
        for d in ("bin", "lib", "hooks", "tests"):
            shutil.copytree(KIT / d, crew / d, ignore=shutil.ignore_patterns("__pycache__"))
        (crew / "VERSION").write_text("0.0.1\n")
        (crew / "lib/old_module.py").write_text("# removed upstream\n")
        keep = {"roles.json": '{"roles": {}}', "board.json": "{}", "project_rules.py": "# mine\n",
                "local.json": "{}", "roles/manager.md": "# my manager\n"}
        for rel, text in keep.items():
            (crew / rel).parent.mkdir(parents=True, exist_ok=True)
            (crew / rel).write_text(text)
        env = dict(os.environ, CREW_ROOT=str(project))
        env.pop("CREW_ROLE", None)
        r = subprocess.run([sys.executable, str(crew / "bin/crew"), "self-update", str(KIT)], env=env,
                           capture_output=True, text=True, timeout=30)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("0.0.1", r.stdout)
        self.assertEqual((crew / "VERSION").read_text().strip(), (KIT / "VERSION").read_text().strip())
        for rel, text in keep.items():
            if rel != "roles.json":
                self.assertEqual((crew / rel).read_text(), text, rel)
        # roles.json только мигрирует к схеме набора: содержимое то же плюс schema
        self.assertEqual(json.loads((crew / "roles.json").read_text()), {"roles": {}, "schema": 2})
        self.assertFalse((crew / "lib/old_module.py").exists())

    def test_self_update_rejects_non_kit_folder(self):
        project = Path(tempfile.mkdtemp(prefix="crewproj-"))
        self.addCleanup(shutil.rmtree, project, True)
        shutil.copytree(KIT / "bin", project / ".claude/crew/bin")
        shutil.copytree(KIT / "lib", project / ".claude/crew/lib", ignore=shutil.ignore_patterns("__pycache__"))
        (project / ".claude/crew/roles.json").write_text('{"roles": {}}')
        env = dict(os.environ, CREW_ROOT=str(project))
        r = subprocess.run([sys.executable, str(project / ".claude/crew/bin/crew"), "self-update", str(project)],
                           env=env, capture_output=True, text=True, timeout=30)
        self.assertEqual(r.returncode, 2)
        self.assertTrue((project / ".claude/crew/bin/crew").exists())


if __name__ == "__main__":
    unittest.main()
