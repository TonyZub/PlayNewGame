"""crew check: проверка roles.json, project_rules.py и local.json до запуска ролей."""
import json
import os
import subprocess
import sys
import unittest

from _util import CREW_DIR, drop_root, make_root, write_local

import configcheck
import crewlib

CREW = CREW_DIR / "bin/crew"
LOCAL = {"python": sys.executable, "mcp": {"engine": {"type": "http", "url": "http://127.0.0.1:1/mcp"}}}


class CheckTest(unittest.TestCase):
    def setUp(self):
        self.root = make_root()
        self.path = self.root / ".claude/crew/roles.json"
        self.cfg = json.loads(self.path.read_text(encoding="utf-8"))
        self.cfg["schema"] = crewlib.SCHEMA
        self.save()
        for role in self.cfg["roles"]:
            p = self.root / f".claude/crew/roles/{role}.md"
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(f"# {role}\n", encoding="utf-8")
        write_local(self.root, LOCAL)

    def tearDown(self):
        drop_root(self.root)

    def save(self):
        self.path.write_text(json.dumps(self.cfg, ensure_ascii=False), encoding="utf-8")

    def check(self, role=None):
        return configcheck.check(self.root, role, LOCAL)

    def assert_error(self, needle, role=None):
        errors, _ = self.check(role)
        self.assertTrue(any(needle in e for e in errors), errors)

    def assert_warning(self, needle):
        errors, warnings = self.check()
        self.assertEqual(errors, [])
        self.assertTrue(any(needle in w for w in warnings), warnings)

    def rules(self, code):
        (self.root / ".claude/crew/project_rules.py").write_text(code, encoding="utf-8")

    # --- чистый конфиг -------------------------------------------------------------------------------
    def test_fixture_is_clean(self):
        self.assertEqual(self.check(), ([], []))

    # --- ошибки ---------------------------------------------------------------------------------------
    def test_broken_json(self):
        self.path.write_text("{", encoding="utf-8")
        self.assert_error("roles.json")

    def test_no_roles(self):
        del self.cfg["roles"]
        self.save()
        self.assert_error("roles")

    def test_zones_not_list(self):
        self.cfg["roles"]["backend"]["zones"] = "server"
        self.save()
        self.assert_error("zones")

    def test_prompt_missing(self):
        (self.root / ".claude/crew/roles/backend.md").unlink()
        self.assert_error("backend.md")

    def test_editor_without_prefix(self):
        del self.cfg["editors"]["engine"]["mcp_prefix"]
        self.save()
        self.assert_error("mcp_prefix")

    def test_unknown_power(self):
        self.cfg["roles"]["backend"]["powers"] = ["fly"]
        self.save()
        self.assert_error("fly")

    def test_known_powers_valid(self):
        self.cfg["roles"]["backend"]["powers"] = ["release_any_lock", "auto_memory", "set_ready"]
        self.save()
        self.assertEqual(self.check(), ([], []))

    def test_effort_and_model_valid(self):
        for effort in ("low", "medium", "high", "xhigh", "max"):
            self.cfg["roles"]["backend"].update(effort=effort, model="sonnet")
            self.save()
            self.assertEqual(self.check(), ([], []), effort)

    def test_bad_effort_and_model(self):
        for field, value, needle in (("effort", "ultra", "xhigh"), ("effort", 5, "xhigh"),
                                     ("model", "", "model"), ("model", 5, "model")):
            with self.subTest(field=field, value=value):
                self.cfg["roles"]["backend"][field] = value
                self.save()
                errors, _ = self.check()
                self.assertTrue(any(needle in e and "backend" in e for e in errors), errors)
                self.assertEqual(self.check("frontend")[0], [])  # чужая роль — не блокирует
                del self.cfg["roles"]["backend"][field]

    def test_bad_types_of_new_keys(self):
        for key, value in (("hook_tools", ["x"]), ("custom", "x"), ("onboarding", 5)):
            with self.subTest(key=key):
                self.cfg[key] = value
                self.save()
                self.assert_error(key)
                del self.cfg[key]

    def test_bad_command_name(self):
        for bad in ("hm x", "../hm", ""):
            with self.subTest(bad=bad):
                self.cfg["command"] = bad
                self.save()
                self.assert_error("command")

    def test_schema_newer_than_kit(self):
        self.cfg["schema"] = crewlib.SCHEMA + 1
        self.save()
        self.assert_error("schema")

    def test_rules_syntax_error(self):
        self.rules("def check(:\n")
        self.assert_error("project_rules.py")

    def test_rules_bad_signature(self):
        self.rules("def check(a, b):\n    return None\n")
        self.assert_error("project_rules.py")

    def test_rules_not_callable(self):
        self.rules("clean_output = 5\n")
        self.assert_error("clean_output")

    # --- предупреждения -------------------------------------------------------------------------------
    def test_unknown_keys_warn(self):
        self.cfg["zonez"] = []
        self.cfg["roles"]["backend"]["promt"] = []
        self.cfg["editors"]["engine"]["prefix"] = "x"
        self.save()
        for key in ("zonez", "promt", "prefix"):
            self.assert_warning(key)

    def test_overlapping_zones_warn(self):
        self.cfg["roles"]["frontend"]["zones"].append("server/web")
        self.save()
        self.assert_warning("server/web")

    def test_unknown_role_refs_warn(self):
        self.cfg["deny_tools"]["mcp__engine__run_code"].append("ghost")
        self.cfg["private_read"]["readers"].append("phantom")
        self.save()
        self.assert_warning("ghost")
        self.assert_warning("phantom")

    def test_mcp_missing_in_local_warns(self):
        self.cfg["roles"]["backend"]["mcp"].append("modeler")
        self.save()
        self.assert_warning("modeler")

    def test_old_schema_warns(self):
        del self.cfg["schema"]
        self.save()
        self.assert_warning("migrate")

    # --- совместимость 0.1.x -------------------------------------------------------------------------
    def test_other_roles_problems_do_not_block_role(self):
        (self.root / ".claude/crew/roles/frontend.md").unlink()
        self.cfg["deny_tools"]["mcp__engine__run_code"].append("ghost")
        self.save()
        errors, warnings = self.check("backend")
        self.assertEqual(errors, [])
        self.assertTrue(any("frontend.md" in w for w in warnings))
        self.assert_error("frontend.md")

    def test_broken_other_role_structure_blocks_everyone(self):
        # хук читает zones всех ролей: без них он падает у каждой роли — это общая ошибка, не «чужая»
        for broken in ("oops", {"mcp": [], "prompt": []}):
            with self.subTest(broken=broken):
                self.cfg["roles"]["frontend"] = broken
                self.save()
                errors, _ = self.check("backend")
                self.assertTrue(errors, "backend must not start while frontend breaks the hook")

    def test_broken_rules_do_not_block_auto_memory_role(self):
        self.rules("def check(:\n")
        errors, warnings = self.check("harness")
        self.assertEqual(errors, [])
        self.assertTrue(any("project_rules.py" in w for w in warnings))
        self.assert_error("project_rules.py", role="backend")

    def test_bom_in_roles_json(self):
        self.path.write_bytes(b"\xef\xbb\xbf" + self.path.read_bytes())
        self.assertEqual(self.check(), ([], []))
        for cmd in ("check", "status"):
            with self.subTest(cmd=cmd):
                r = self.run_cli(cmd)
                self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
                self.assertNotIn("Traceback", r.stderr)

    def test_cli_check_uses_onboarding(self):
        self.cfg["onboarding"] = "docs/setup.md#machine"
        self.save()
        (self.root / ".claude/crew/local.json").unlink()
        self.assertIn("docs/setup.md#machine", self.run_cli("check").stdout)

    # --- CLI ------------------------------------------------------------------------------------------
    def run_cli(self, *args):
        env = dict(os.environ, CREW_ROOT=str(self.root))
        env.pop("CREW_ROLE", None)
        r = subprocess.run([sys.executable, str(CREW), *args], env=env, capture_output=True, timeout=20)
        r.stdout, r.stderr = r.stdout.decode("utf-8"), r.stderr.decode("utf-8")
        return r

    def test_cli_check_ok_and_errors(self):
        self.assertEqual(self.run_cli("check").returncode, 0)
        self.path.write_text("{", encoding="utf-8")
        r = self.run_cli("check")
        self.assertEqual(r.returncode, 2)
        self.assertNotIn("Traceback", r.stderr + r.stdout)
        self.assertIn("roles.json", r.stdout + r.stderr)

    def test_cli_broken_config_no_traceback(self):
        self.path.write_text("{", encoding="utf-8")
        r = self.run_cli("status")
        self.assertEqual(r.returncode, 2)
        self.assertNotIn("Traceback", r.stderr)
        self.assertIn("check", r.stderr)

    def test_cli_gen_blocked_by_role_error(self):
        (self.root / ".claude/crew/roles/backend.md").unlink()
        r = self.run_cli("gen", "backend")
        self.assertEqual(r.returncode, 2)
        self.assertIn("backend.md", r.stderr)
        self.assertEqual(self.run_cli("gen", "frontend").returncode, 0)

    def test_cli_up_skips_role_with_error(self):
        write_local(self.root, dict(LOCAL, mux="none", roles=["backend", "frontend"]))
        (self.root / ".claude/crew/roles/backend.md").unlink()
        r = self.run_cli("up")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("backend.md", r.stdout)
        self.assertIn("frontend", r.stdout)


if __name__ == "__main__":
    unittest.main()
