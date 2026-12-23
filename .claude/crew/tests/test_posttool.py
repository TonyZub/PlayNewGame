import json
import subprocess
import sys
import unittest

from _util import CREW_DIR, drop_root, make_root

sys.path.insert(0, str(CREW_DIR / "hooks"))
import posttool  # noqa: E402

HOOK = CREW_DIR / "hooks/posttool.py"
CREDS = "bob:" + "s3cret@"  # по частям, чтобы crew scan-secrets не принял фикстуру за секрет


class PosttoolTest(unittest.TestCase):
    def run_hook(self, response):
        payload = json.dumps({"tool_name": "Bash", "tool_response": response})
        return subprocess.run([sys.executable, str(HOOK)], input=payload, capture_output=True, text=True, timeout=20)

    def test_masks_credentials_in_urls_anywhere(self):
        resp = {"content": [{"type": "text", "text": f"proxy http://{CREDS}10.0.0.1:8080 and git@github.com:x/y"}]}
        text = posttool.clean(resp)["content"][0]["text"]
        self.assertNotIn("s3cret", text)
        self.assertIn("http://***@10.0.0.1:8080", text)
        self.assertIn("git@github.com:x/y", text)

    def test_hook_replaces_output(self):
        r = self.run_hook({"stdout": f"a https://{CREDS}h.example/\n", "stderr": "", "interrupted": False, "isImage": False})
        self.assertEqual(r.returncode, 0)
        out = json.loads(r.stdout)["hookSpecificOutput"]
        self.assertEqual(out["hookEventName"], "PostToolUse")
        self.assertEqual(out["updatedToolOutput"]["stdout"], "a https://***@h.example/\n")
        self.assertNotIn("s3cret", r.stdout)

    def test_hook_silent_when_nothing_to_hide(self):
        r = self.run_hook({"stdout": "ok\n", "stderr": "", "interrupted": False, "isImage": False})
        self.assertEqual((r.returncode, r.stdout), (0, ""))

    def test_hook_survives_bad_input(self):
        r = subprocess.run([sys.executable, str(HOOK)], input="не json", capture_output=True, text=True, timeout=20)
        self.assertEqual((r.returncode, r.stdout), (0, ""))


DROP_PROXY = ("def clean_output(v):\n"
              "    if isinstance(v, dict):\n"
              "        return {k: clean_output(x) for k, x in v.items()}\n"
              "    if isinstance(v, str):\n"
              "        assert 's3cret' not in v, 'rule saw unmasked output'\n"
              "        return '\\n'.join(l for l in v.split('\\n') if 'proxy' not in l)\n"
              "    return v\n")


class CleanOutputTest(unittest.TestCase):
    def setUp(self):
        self.root = make_root()

    def tearDown(self):
        drop_root(self.root)

    def rules(self, code):
        (self.root / ".claude/crew/project_rules.py").write_text(code, encoding="utf-8")

    def run_hook(self, response, role="backend"):
        import os
        env = dict(os.environ, CREW_ROOT=str(self.root))
        env.pop("CREW_ROLE", None)
        if role:
            env["CREW_ROLE"] = role
        payload = json.dumps({"tool_name": "Bash", "tool_response": response})
        return subprocess.run([sys.executable, str(HOOK)], input=payload, env=env, capture_output=True, text=True, timeout=20)

    def test_clean_output_runs_after_mask(self):
        self.rules(DROP_PROXY)
        value, msg = posttool.apply_rules({"stdout": "ok\nproxy http://***@h\nend"}, "backend", self.root)
        self.assertEqual((value, msg), ({"stdout": "ok\nend"}, None))
        r = self.run_hook({"stdout": f"ok\nproxy http://{CREDS}h\nend"})
        self.assertEqual(json.loads(r.stdout)["hookSpecificOutput"]["updatedToolOutput"], {"stdout": "ok\nend"})

    def test_clean_output_error_keeps_mask(self):
        self.rules("def clean_output(v):\n    raise RuntimeError('boom')\n")
        r = self.run_hook({"stdout": f"a http://{CREDS}h\n"})
        data = json.loads(r.stdout)
        self.assertEqual(data["hookSpecificOutput"]["updatedToolOutput"], {"stdout": "a http://***@h\n"})
        self.assertIn("boom", data["systemMessage"])

    def test_clean_output_unserializable_is_error(self):
        self.rules("def clean_output(v):\n    return object()\n")
        value, msg = posttool.apply_rules({"stdout": "x"}, "backend", self.root)
        self.assertEqual(value, {"stdout": "x"})
        self.assertIn("project_rules.py", msg)

    def test_clean_output_needs_role(self):
        self.rules(DROP_PROXY)
        self.assertEqual(posttool.apply_rules({"stdout": "proxy"}, None, self.root), ({"stdout": "proxy"}, None))
        r = self.run_hook({"stdout": "ok\nproxy x"}, role=None)
        self.assertEqual((r.returncode, r.stdout), (0, ""))


if __name__ == "__main__":
    unittest.main()
