import os
import re
import subprocess
import sys
import unittest

from _util import CREW_DIR, drop_root, make_root, write_local

import messages

CREW = CREW_DIR / "bin/crew"


class MessagesTest(unittest.TestCase):
    def test_same_keys_both_languages(self):
        for key, texts in messages.MESSAGES.items():
            with self.subTest(key=key):
                self.assertEqual(set(texts), {"ru", "en"})

    def test_placeholders_match(self):
        for key, texts in messages.MESSAGES.items():
            with self.subTest(key=key):
                self.assertEqual(set(re.findall(r"\{(\w+)\}", texts["ru"])), set(re.findall(r"\{(\w+)\}", texts["en"])))

    def test_board_texts_name_no_role(self):
        for key in ("board.user_status", "board.disabled"):
            for lang in ("ru", "en"):
                with self.subTest(key=key, lang=lang):
                    self.assertNotIn("manager", messages.MESSAGES[key][lang])

    def test_unknown_lang_falls_back_to_en(self):
        self.assertEqual(messages.t("zone.denied_all", "de"), messages.MESSAGES["zone.denied_all"]["en"])
        self.assertEqual(messages.t("zone.denied_all", None), messages.MESSAGES["zone.denied_all"]["en"])
        self.assertEqual(messages.t("zone.denied_all", "ru"), messages.MESSAGES["zone.denied_all"]["ru"])


class BoardOptionalTest(unittest.TestCase):
    def setUp(self):
        self.root = make_root()

    def tearDown(self):
        drop_root(self.root)

    def run_cli(self, *args, role=None):
        env = dict(os.environ, CREW_ROOT=str(self.root), GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@t",
                   GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@t")
        env.pop("CREW_ROLE", None)
        if role:
            env["CREW_ROLE"] = role
        return subprocess.run([sys.executable, str(CREW), *args], env=env, capture_output=True, text=True, timeout=30)

    def git(self, *a):
        env = dict(os.environ, GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@t", GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@t")
        return subprocess.run(["git", "-C", str(self.root), *a], env=env, capture_output=True, text=True)

    def test_board_without_config_prints_hint_exit_2(self):
        write_local(self.root, {"python": sys.executable, "mux": "none", "github": "me"})
        r = self.run_cli("board", "ready")
        self.assertEqual(r.returncode, 2)
        self.assertIn("docs/tasks/", r.stderr)
        self.assertNotIn("Traceback", r.stderr)

    def test_commit_refs_depend_on_board(self):
        self.git("init", "-q")
        (self.root / "server").mkdir()
        (self.root / "server/a.py").write_text("x")
        r = self.run_cli("commit", "7", "a", role="backend")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(self.git("log", "-1", "--format=%s").stdout.strip(), "[backend] a Refs 7")
        (self.root / ".claude/crew/board.json").write_text('{"owner": "o", "project": 1, "repo": "o/r"}')
        (self.root / "server/b.py").write_text("x")
        r = self.run_cli("commit", "8", "b", "--only", "server/b.py", role="backend")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(self.git("log", "-1", "--format=%s").stdout.strip(), "[backend] b Refs #8")

    def test_status_without_editors(self):
        cfg_path = self.root / ".claude/crew/roles.json"
        cfg_path.write_text(cfg_path.read_text(encoding="utf-8").replace('"editors"', '"_editors"'), encoding="utf-8")
        r = self.run_cli("status")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertNotIn("engine", r.stdout)
        self.assertEqual(self.run_cli("release", "engine").returncode, 2)


if __name__ == "__main__":
    unittest.main()
