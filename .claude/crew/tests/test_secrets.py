import os
import subprocess
import sys
import time
import unittest
from importlib.machinery import SourceFileLoader
from importlib.util import module_from_spec, spec_from_loader

from _util import CREW_DIR, drop_root, make_root

CREW = CREW_DIR / "bin/crew"


def load_crew():
    loader = SourceFileLoader("crew_cli", str(CREW))
    mod = module_from_spec(spec_from_loader("crew_cli", loader))
    loader.exec_module(mod)
    return mod


class SecretsTest(unittest.TestCase):
    def setUp(self):
        self.root = make_root()
        self.crew = load_crew()

    def tearDown(self):
        drop_root(self.root)

    def scan(self, text, name="note.md"):
        f = self.root / name
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(text, encoding="utf-8")
        return self.crew.scan_secrets(self.root, [f])

    def test_scan_finds_url_credentials(self):
        found = self.scan("прокси https://ivan:Qw3rty9@host.example:443 в логе\n")  # crew-allow-secret
        self.assertEqual([(line, kind) for _, line, kind in found], [(1, "url_creds")])

    def test_scan_does_not_echo_secret(self):
        found = self.scan("https://ivan:Qw3rty9z@host.example\n")  # crew-allow-secret
        self.assertNotIn("Qw3rty9z", repr(found))

    def test_scan_ignores_plain_urls(self):
        self.assertEqual(self.scan("https://github.com/x/y и git@github.com:someone/Demo.git\n"), [])

    def test_scan_finds_private_key(self):
        self.assertEqual(len(self.scan("-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n")), 1)  # crew-allow-secret

    def test_scan_finds_tokens(self):
        self.assertEqual(len(self.scan("token ghp_" + "a" * 36 + "\n")), 1)
        self.assertEqual(len(self.scan('api_key = "abcd1234efgh5678"\n')), 1)  # crew-allow-secret

    def test_scan_review_gaps(self):  # crew-allow-secret
        cases = {
            "json": '{"api_key": "abcd1234efgh5678"}',  # crew-allow-secret
            "env": "TRIPO_API_KEY=tsk_abcdefgh12345678",  # crew-allow-secret
            "pat": "github_pat_" + "A" * 30,
            "url-token": "https://" + "a1b2c3d4e5f6a7b8c9d0" + "@github.com/x/y.git",
            "password": "password = hunter2hunter2",  # crew-allow-secret
            "bearer": "Authorization: Bearer " + "x" * 30,
        }
        for name, line in cases.items():
            with self.subTest(name=name):
                self.assertEqual(len(self.scan(line + "\n", name + ".txt")), 1)

    def test_scan_utf16_and_large_files(self):
        f = self.root / "ps.txt"
        f.write_bytes("\ufeffproxy https://ivan:Qw3rty9@host\n".encode("utf-16-le"))  # crew-allow-secret
        self.assertEqual(len(self.crew.scan_secrets(self.root, [f])), 1)
        big = self.root / "Editor.log"
        big.write_text("ok\n" * 2_000_000 + "https://ivan:Qw3rty9@host\n", encoding="utf-8")  # crew-allow-secret
        self.assertEqual(len(self.crew.scan_secrets(self.root, [big])), 1)

    def test_scan_long_line_is_fast(self):
        """Длинная строка данных (_typelessdata в .asset Unity) без '://': поиск схемы URL не перебирает её
        с каждой позиции до конца (было: 631 с на 280 .asset HushMoney). Секрет в конце такой строки найден."""
        line = "abcdef0123456789" * 12_500  # 200 000 символов
        start = time.monotonic()
        self.assertEqual(self.scan(line + "\n", "Terrain.asset"), [])
        self.assertLess(time.monotonic() - start, 3)
        creds = "https://" + "u1" + ":" + "Qw3rty9z" + "@host"
        self.assertEqual([k for _, _, k in self.scan(line + creds + "\n", "x.asset")], ["url_creds"])

    def test_scan_history_finds_removed_secret(self):
        env = dict(os.environ, CREW_ROOT=str(self.root), GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@t",
                   GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@t")
        git = lambda *a: subprocess.run(["git", "-C", str(self.root), *a], env=env, check=True, capture_output=True)  # noqa: E731
        git("init", "-q")
        (self.root / "cfg.txt").write_text("https://ivan:Qw3rty9@host\n")  # crew-allow-secret
        git("add", "cfg.txt")
        git("commit", "-q", "-m", "oops")
        (self.root / "cfg.txt").write_text("чисто\n")
        git("commit", "-q", "-am", "fix")
        r = subprocess.run([sys.executable, str(CREW), "scan-secrets"], env=env, capture_output=True, timeout=60)
        self.assertEqual(r.returncode, 1, r.stdout.decode("utf-8"))
        self.assertIn("cfg.txt", r.stdout.decode("utf-8"))

    def test_scan_no_false_positives_in_code(self):
        code = "var token = cts.Token;\ncancellationToken: destroyCancellationToken\nstring password = passwordField.text;\ntoken = lexer.NextToken();\n"
        self.assertEqual(self.scan(code, "Lobby.cs"), [])

    def test_dotnet_public_key_token_is_not_a_secret(self):
        # имя сборки .NET в настройках Unity (ProBuilder Settings.json): публичный токен ключа, не секрет
        line = '"type": "System.Boolean, mscorlib, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089"\n'
        self.assertEqual(self.scan(line, "Settings.json"), [])
        self.assertEqual(self.scan(line.replace("PublicKeyToken", "publickeytoken"), "Settings.json"), [])
        self.assertEqual(len(self.scan("token=b77a5c561934e089\n", ".env")), 1)  # crew-allow-secret

    def test_generic_pattern_ignores_urls(self):
        self.assertEqual(self.scan('"token": "https://github.com/x/y.git",\n', "cfg.json"), [])
        self.assertEqual(len(self.scan('"token": "abcd1234efgh5678",\n', "cfg.json")), 1)  # crew-allow-secret

    def test_placeholder_credentials_are_examples(self):
        for line in ("https://user:pass@host", "proxy https://login:password@proxy.example:443",
                     "https://логин:пароль@хост", "https://user:pa55@host.example"):
            with self.subTest(line=line):
                self.assertEqual(self.scan(line + "\n", "doc.md"), [])
        self.assertEqual(len(self.scan("https://ivan:Qw3rty9@proxy.example\n", "doc.md")), 1)  # crew-allow-secret

    def test_allow_marker_only_in_harness_tests(self):
        line = "https://ivan:Qw3rty9@host <!-- crew-allow-secret -->\n"  # crew-allow-secret
        self.assertEqual(len(self.scan(line, "docs.md")), 1)
        (self.root / ".claude/crew/tests").mkdir(parents=True, exist_ok=True)
        self.assertEqual(self.scan(line, ".claude/crew/tests/x.py"), [])

    def test_scan_commit_messages(self):
        env = dict(os.environ, CREW_ROOT=str(self.root), GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@t",
                   GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@t")
        git = lambda *a: subprocess.run(["git", "-C", str(self.root), *a], env=env, check=True, capture_output=True)  # noqa: E731
        git("init", "-q")
        (self.root / "a.txt").write_text("ok\n")
        git("add", "a.txt")
        git("commit", "-q", "-m", "[tester] Curl error via https://ivan:Qw3rty9z@proxy.example")  # crew-allow-secret
        r = subprocess.run([sys.executable, str(CREW), "scan-secrets"], env=env, capture_output=True, timeout=60)
        self.assertEqual(r.returncode, 1, r.stdout.decode("utf-8"))
        self.assertIn("commit-msg", r.stdout.decode("utf-8"))

    def test_commit_message_prose_not_flagged(self):
        import secrets_scan
        self.assertEqual(secrets_scan.scan_text("[ability] token: refreshed after reconnect", code=True), [])

    def test_marker_works_in_project_tests(self):
        line = "https://ivan:Qw3rty9@h crew-allow-secret\n"  # crew-allow-secret
        self.assertEqual(self.scan(line, ".claude/crew/project_tests/test_x.py"), [])
        self.assertEqual(len(self.scan(line, "docs/x.md")), 1)

    def test_marker_needs_tests_dir_prefix(self):
        self.assertEqual(len(self.scan("https://ivan:Qw3rty9@h crew-allow-secret\n", "docs/x/.claude/crew/tests/a.md")), 1)  # crew-allow-secret

    def test_secret_word_is_not_placeholder_password(self):
        self.assertEqual(len(self.scan("https://user:secret@proxy.example\n", "doc.md")), 1)  # crew-allow-secret

    def test_scan_skips_binary(self):
        f = self.root / "img.png"
        f.write_bytes(b"\x89PNG\x00\x00https://ivan:Qw3rty9@host")  # crew-allow-secret
        self.assertEqual(self.crew.scan_secrets(self.root, [f]), [])

    def test_scan_respects_gitignore(self):
        subprocess.run(["git", "init", "-q", str(self.root)], check=True)
        (self.root / ".gitignore").write_text("ignored/\n")
        (self.root / "ignored").mkdir()
        (self.root / "ignored/log.txt").write_text("https://ivan:Qw3rty9@host\n")  # crew-allow-secret
        (self.root / "ok.md").write_text("чисто\n")
        env = dict(os.environ, CREW_ROOT=str(self.root))
        r = subprocess.run([sys.executable, str(CREW), "scan-secrets"], env=env, capture_output=True, encoding="utf-8", timeout=30)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        (self.root / "leak.md").write_text("https://ivan:Qw3rty9@host\n")  # crew-allow-secret
        r = subprocess.run([sys.executable, str(CREW), "scan-secrets"], env=env, capture_output=True, encoding="utf-8", timeout=30)
        self.assertEqual(r.returncode, 1)
        self.assertIn("leak.md", r.stdout)


if __name__ == "__main__":
    unittest.main()
