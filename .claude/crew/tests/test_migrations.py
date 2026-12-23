"""Схема конфига: crew migrate, crew version, self-update из git."""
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
import migrations

CREW = CREW_DIR / "bin/crew"
GIT_ENV = {"GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"}


class MigrateTest(unittest.TestCase):
    def setUp(self):
        self.root = make_root()
        self.roles = self.root / ".claude/crew/roles.json"
        cfg = json.loads(self.roles.read_text(encoding="utf-8"))
        cfg["project"] = "Демо"
        cfg["x_custom_top"] = {"оставить": True}
        self.roles.write_text(json.dumps(cfg, ensure_ascii=False), encoding="utf-8")

    def tearDown(self):
        drop_root(self.root)

    def run_cli(self, *args):
        env = dict(os.environ, CREW_ROOT=str(self.root), **GIT_ENV)
        env.pop("CREW_ROLE", None)
        r = subprocess.run([sys.executable, str(CREW), *args], env=env, capture_output=True, timeout=120)
        r.stdout, r.stderr = r.stdout.decode("utf-8"), r.stderr.decode("utf-8")
        return r

    def test_migrate_01_to_current(self):
        before = json.loads(self.roles.read_text(encoding="utf-8"))
        r = self.run_cli("migrate")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("schema", r.stdout)
        text = self.roles.read_text(encoding="utf-8")
        after = json.loads(text)
        self.assertEqual(after, dict(before, schema=crewlib.SCHEMA))
        self.assertEqual(list(after)[:len(before)], list(before))
        self.assertIn("Демо", text)
        again = self.run_cli("migrate")
        self.assertEqual(again.returncode, 0)
        self.assertEqual(self.roles.read_text(encoding="utf-8"), text)

    def test_migrate_error_touches_nothing(self):
        sys.path.insert(0, str(CREW_DIR / "bin"))
        from test_crew import load_crew
        crew = load_crew()
        before = self.roles.read_bytes()

        def boom(roles, local, board):
            raise RuntimeError("step failed")
        saved = list(migrations.STEPS)
        migrations.STEPS[:] = [boom]
        try:
            self.assertEqual(crew.cmd_migrate(self.root), 1)
        finally:
            migrations.STEPS[:] = saved
        self.assertEqual(self.roles.read_bytes(), before)

    def test_apply_retries_permission_error(self):
        from unittest import mock
        real, calls = os.replace, {"n": 0}

        def flaky(a, b):
            calls["n"] += 1
            if calls["n"] <= 2:
                raise PermissionError("held by a hook")
            return real(a, b)
        changes = migrations.plan(self.root)
        with mock.patch("os.replace", flaky):
            migrations.apply(changes)
        self.assertEqual(json.loads(self.roles.read_text(encoding="utf-8"))["schema"], crewlib.SCHEMA)
        self.assertEqual(list(self.roles.parent.glob("*.tmp")), [])

    def test_update_done_text_does_not_promise_untouched_roles(self):
        import messages
        for lang in ("ru", "en"):
            self.assertNotIn("roles.json", messages.MESSAGES["update.done"][lang])

    @unittest.skipUnless((CREW_DIR / "README.md").is_file(), "документы есть только в репозитории ai-crew, не в копии проекта")
    def test_docs_explain_upgrade_from_01(self):
        for doc in ("README.md", "GUIDE.md"):
            text = (CREW_DIR / doc).read_text(encoding="utf-8")
            with self.subTest(doc=doc):
                self.assertIn("0.1.x", text)
                self.assertIn("crew migrate", text)

    def test_local_json_with_bom_reads(self):
        local = self.root / ".claude/crew/local.json"
        local.write_bytes(b"\xef\xbb\xbf" + json.dumps({"python": sys.executable}).encode())
        changes = migrations.plan(self.root)
        self.assertEqual([p.name for p, _, _ in changes], ["roles.json"])

    def test_version_line(self):
        version = (CREW_DIR / "VERSION").read_text(encoding="utf-8").strip()
        out = self.run_cli("version").stdout.strip()
        self.assertEqual(out, f"crew {version}, schema {crewlib.SCHEMA} (project: 1)")

    # --- self-update из git ---------------------------------------------------------------------------
    def kit_repo(self) -> Path:
        repo = Path(tempfile.mkdtemp(prefix="crewkit-")) / "ai-crew"
        self.addCleanup(shutil.rmtree, repo.parent, True)
        for part in ("bin", "lib", "hooks", "tests"):
            shutil.copytree(CREW_DIR / part, repo / part, ignore=shutil.ignore_patterns("__pycache__"))
        shutil.copy2(CREW_DIR / "VERSION", repo / "VERSION")
        env = dict(os.environ, **GIT_ENV)
        for cmd in (["init", "-q"], ["add", "."], ["commit", "-q", "-m", "kit"]):
            subprocess.run(["git", "-C", str(repo), *cmd], env=env, check=True, capture_output=True)
        return repo

    def test_self_update_from_git_file_url(self):
        repo = self.kit_repo()
        r = self.run_cli("self-update", f"file://{repo}")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        crew = self.root / ".claude/crew"
        self.assertEqual((crew / "VERSION").read_text(encoding="utf-8"), (repo / "VERSION").read_text(encoding="utf-8"))
        self.assertTrue((crew / "bin/crew").is_file())
        self.assertEqual(json.loads(self.roles.read_text(encoding="utf-8"))["schema"], crewlib.SCHEMA)

    def test_self_update_bad_git_url(self):
        crew = self.root / ".claude/crew"
        before = sorted(p.name for p in crew.iterdir())
        r = self.run_cli("self-update", f"file://{self.root}/no-such-repo")
        self.assertEqual(r.returncode, 2)
        self.assertNotIn("Traceback", r.stderr)
        self.assertEqual(sorted(p.name for p in crew.iterdir()), before)


if __name__ == "__main__":
    unittest.main()
