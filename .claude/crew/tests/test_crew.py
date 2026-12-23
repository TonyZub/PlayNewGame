import json
import os
import shutil
import subprocess
import sys
import unittest
from pathlib import Path
from importlib.machinery import SourceFileLoader
from importlib.util import module_from_spec, spec_from_loader

from _util import CREW_DIR, drop_root, make_root

import crewlib
import messages

CREW = CREW_DIR / "bin/crew"


def load_crew():
    loader = SourceFileLoader("crew_cli", str(CREW))
    mod = module_from_spec(spec_from_loader("crew_cli", loader))
    loader.exec_module(mod)
    return mod


class HmTest(unittest.TestCase):
    def setUp(self):
        self.root = make_root()
        self.cfg = crewlib.load_config(self.root)
        self.crew = load_crew()
        roles_dir = self.root / ".claude/crew/roles"
        roles_dir.mkdir(parents=True)
        for role in self.cfg["roles"]:
            (roles_dir / f"{role}.md").write_text(f"# {role}\n")
        (self.root / "3d-pipe").mkdir()
        (self.root / "3d-pipe/CLAUDE.md").write_text("PIPELINE-MARKER\n")

    def tearDown(self):
        drop_root(self.root)

    def fake_claude(self, env, cwd):
        """Процесс, у которого в cmdline есть файл с именем claude (sh держит путь скрипта в argv)."""
        import time
        fake = self.root / "bin/claude"
        if not fake.exists():
            fake.parent.mkdir(exist_ok=True)
            fake.write_text("#!/bin/sh\nsleep 30\n")
            fake.chmod(0o755)
        (cwd).mkdir(parents=True, exist_ok=True)
        proc = subprocess.Popen([str(fake)], env=env, cwd=str(cwd))
        self.addCleanup(proc.kill)
        time.sleep(0.3)
        return proc

    LOCAL = {"python": "/usr/bin/python3",
             "mcp": {"engine": {"type": "http", "url": "http://127.0.0.1:8090/mcp"}}}

    def argv(self, role, resume=False, root=None):
        root = root or self.root
        return self.crew.build_argv(role, crewlib.load_config(root), root, "id-1", resume, self.LOCAL)

    def test_argv_new_vs_resume(self):
        new = self.argv("backend")
        configs = [new[i + 1] for i, a in enumerate(new) if a == "--mcp-config"]
        self.assertEqual(len(configs), 1)
        self.assertTrue(configs[0].endswith("-engine.json"))
        self.assertEqual(new[-2:], ["--session-id", "id-1"])
        self.assertIn("--dangerously-skip-permissions", new)
        i = new.index("--system-prompt-snapshot")
        self.assertEqual(new[i + 1], "off")  # правки файла роли действуют и при --resume
        self.assertEqual(new[new.index("--name") + 1], "backend")
        self.assertEqual(self.argv("backend", resume=True)[-2:], ["--resume", "id-1"])

    def argv_with(self, resume=False, **fields):
        cfg = json.loads(json.dumps(self.cfg))
        cfg["roles"]["backend"].update(fields)
        return self.crew.build_argv("backend", cfg, self.root, "id-1", resume, self.LOCAL)

    def test_argv_unchanged_without_effort_and_model(self):
        argv = self.argv_with()
        gen = self.root / ".claude/crew/state/gen"
        self.assertEqual(argv, ["claude", "--name", "backend", "--dangerously-skip-permissions", "--strict-mcp-config",
                                "--system-prompt-snapshot", "off", "--append-system-prompt-file", str(gen / "prompt-backend.md"),
                                "--settings", str(gen / "settings-backend.json"),
                                "--mcp-config", str(gen / "mcp-backend-engine.json"), "--session-id", "id-1"])

    def test_argv_effort_and_model(self):
        for fields, want in (({"effort": "xhigh"}, ["--effort", "xhigh"]),
                             ({"model": "sonnet"}, ["--model", "sonnet"]),
                             ({"model": "claude-opus-5-5", "effort": "medium"}, ["--model", "claude-opus-5-5", "--effort", "medium"])):
            for resume in (False, True):
                with self.subTest(fields=fields, resume=resume):
                    argv = self.argv_with(resume, **fields)
                    k = argv.index(want[0])
                    self.assertEqual(argv[k:k + len(want)], want)
                    self.assertLess(k, argv.index("--mcp-config"))  # до вариадического --mcp-config
                    self.assertEqual(argv[-2:], ["--resume" if resume else "--session-id", "id-1"])
                    self.assertEqual(sum(a.startswith("--") for a in argv), 8 + len(want) // 2)

    def test_gen_shows_model_and_effort(self):
        (self.root / ".claude/crew/local.json").write_text(json.dumps(self.LOCAL), encoding="utf-8")
        out = self.run_cli("gen", "manager").stdout
        self.assertIn("effort", out)
        cfg = json.loads((self.root / ".claude/crew/roles.json").read_text(encoding="utf-8"))
        cfg["roles"]["manager"].update(effort="medium", model="sonnet")
        (self.root / ".claude/crew/roles.json").write_text(json.dumps(cfg, ensure_ascii=False), encoding="utf-8")
        out = self.run_cli("gen", "manager").stdout
        self.assertIn("sonnet", out)
        self.assertIn("medium", out)

    @unittest.skipUnless(Path("/proc/self").exists(), "Linux /proc")
    def test_status_shows_launch_model_and_effort(self):
        import time
        env = dict(os.environ, CREW_ROLE="frontend")
        proc = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)",
                                 "--model", "sonnet", "--effort", "medium"], env=env)
        self.addCleanup(proc.kill)
        deadline = time.monotonic() + 5
        while b"medium" not in Path(f"/proc/{proc.pid}/cmdline").read_bytes() and time.monotonic() < deadline:
            time.sleep(0.01)
        self.crew.write_pid("frontend", proc.pid, self.root)
        out = self.run_cli("status").stdout
        self.assertIn("frontend (sonnet, medium)", out)

    def test_argv_prompt_as_file(self):
        argv = self.argv("frontend")
        self.assertNotIn("--append-system-prompt", argv)
        prompt = Path(argv[argv.index("--append-system-prompt-file") + 1])
        self.assertEqual(prompt.read_text(encoding="utf-8"), self.crew.role_prompt("frontend", self.cfg, self.root))

    def test_argv_no_mcp_role(self):
        argv = self.argv("manager")
        self.assertNotIn("--mcp-config", argv)
        self.assertIn("--strict-mcp-config", argv)

    def test_session_files_content(self):
        settings, mcps = self.crew.session_files("backend", self.cfg, self.LOCAL, self.root)
        hook = json.loads(settings.read_text(encoding="utf-8"))["hooks"]["PreToolUse"][0]
        self.assertEqual(hook["matcher"], "Edit|Write|NotebookEdit|Bash|PowerShell|mcp__engine__.*")
        cmd = hook["hooks"][0]
        self.assertEqual(cmd["command"], "/usr/bin/python3")
        self.assertEqual(cmd["args"], ["${CLAUDE_PROJECT_DIR}/.claude/crew/hooks/pretool.py"])
        post = json.loads(settings.read_text(encoding="utf-8"))["hooks"]["PostToolUse"][0]
        self.assertIn("Bash", post["matcher"])
        self.assertIn("mcp__", post["matcher"])
        self.assertEqual(post["hooks"][0]["args"], ["${CLAUDE_PROJECT_DIR}/.claude/crew/hooks/posttool.py"])
        servers = {}
        for m in mcps:
            servers.update(json.loads(m.read_text(encoding="utf-8"))["mcpServers"])
        self.assertEqual(servers, self.LOCAL["mcp"])

    def test_hook_matcher_without_editors(self):
        cfg = dict(self.cfg, editors={})
        self.assertEqual(self.crew.hook_matcher(cfg), "Edit|Write|NotebookEdit")

    def test_settings_paths_with_spaces(self):
        root = self.root / "Иван Петров" / "HM"
        shutil.copytree(self.root / ".claude", root / ".claude")
        argv = self.argv("frontend", root=root)
        settings = argv[argv.index("--settings") + 1]
        self.assertIn("Иван Петров", settings)
        self.assertTrue(Path(settings).exists())

    def test_project_slug(self):
        self.assertEqual(self.crew.project_slug("C:\\Projects\\home\\demo"), "C--Projects-home-demo")
        self.assertEqual(self.crew.project_slug("/c/Projects/home/my/Demo"), "-c-Projects-home-my-Demo")

    def test_hm_without_local(self):
        (self.root / ".claude/crew/local.json").unlink()
        r = self.run_cli("frontend")
        self.assertEqual(r.returncode, 2)
        self.assertIn("GUIDE.md", r.stderr)

    def test_shared_settings_has_no_hook(self):
        shared = CREW_DIR / ".claude/settings.json"
        if shared.exists():
            self.assertNotIn("hooks", json.loads(shared.read_text(encoding="utf-8")))

    def test_prompt_concat(self):
        self.cfg["roles"]["backend"]["prompt"].append("3d-pipe/CLAUDE.md")
        text = self.crew.role_prompt("backend", self.cfg, self.root)
        self.assertTrue(text.startswith("Ты — сессия-роль `backend` проекта Demo."))
        self.assertIn("PIPELINE-MARKER", text)

    def test_pick_session(self):
        cfgdir = self.root / "cfg"
        os.environ["CLAUDE_CONFIG_DIR"] = str(cfgdir)
        self.addCleanup(os.environ.pop, "CLAUDE_CONFIG_DIR", None)
        sid, resume = self.crew.pick_session("frontend", False, self.root)
        self.assertFalse(resume)
        self.assertEqual((self.root / ".claude/crew/state/frontend.session").read_text().strip(), sid)
        sid_again, resume_again = self.crew.pick_session("frontend", False, self.root)
        self.assertFalse(resume_again)  # транскрипта нет — продолжать нечего
        transcript = cfgdir / "projects" / self.crew.project_slug(str(self.root)) / f"{sid_again}.jsonl"
        transcript.parent.mkdir(parents=True)
        transcript.write_text("{}\n")
        self.assertEqual(self.crew.pick_session("frontend", False, self.root), (sid_again, True))
        sid_new, resume_new = self.crew.pick_session("frontend", True, self.root)
        self.assertFalse(resume_new)
        self.assertNotEqual(sid_new, sid_again)

    def sleeper(self, env):
        """Кроссплатформенный живой процесс (Linux и Windows)."""
        proc = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"], env=env)
        self.addCleanup(proc.kill)
        import time
        time.sleep(0.3)
        return proc

    def dead_pid(self):
        dead = subprocess.Popen([sys.executable, "-c", "pass"])
        dead.wait()
        return dead.pid

    def test_live_pid_running(self):
        proc = self.sleeper(dict(os.environ, CREW_ROLE="zz-probe"))
        self.crew.write_pid("zz-probe", proc.pid, self.root)
        self.assertIn("zz-probe", self.crew.running_roles(self.root))

    def test_stale_pid_not_running(self):
        self.crew.write_pid("zz-dead", self.dead_pid(), self.root)
        self.assertNotIn("zz-dead", self.crew.running_roles(self.root))
        self.assertFalse((self.root / ".claude/crew/state/zz-dead.pid").exists())

    @unittest.skipUnless(sys.platform.startswith("linux"), "сверка CREW_ROLE процесса — только Linux")
    def test_reused_pid_of_other_process_not_running(self):
        # pid-файл пережил пересоздание контейнера, а pid теперь у чужого процесса
        other = self.sleeper(dict(os.environ, CREW_ROLE="zz-other"))
        self.crew.write_pid("zz-mine", other.pid, self.root)
        self.assertNotIn("zz-mine", self.crew.running_roles(self.root))

    def test_pid_alive(self):  # на Windows проверяет ветку WinAPI
        self.assertTrue(self.crew.pid_alive(os.getpid(), os.name))
        self.assertFalse(self.crew.pid_alive(self.dead_pid(), os.name))

    @unittest.skipUnless(sys.platform.startswith("linux"), "процессы через /proc — только Linux")
    def test_unmanaged_session_not_counted(self):
        # пустая сессия Claude в корне (главный процесс контейнера после пересоздания) — не harness
        env = {k: v for k, v in os.environ.items() if k != "CREW_ROLE"}
        self.fake_claude(env, self.root)
        self.assertNotIn("harness", self.crew.running_roles(self.root))

    @unittest.skipUnless(sys.platform.startswith("linux"), "процессы через /proc — только Linux")
    def test_adopt_registers_parent_claude(self):
        import time
        fake = self.root / "bin2/claude"
        fake.parent.mkdir()
        fake.write_text(f'#!/bin/sh\n"{sys.executable}" "{CREW}" adopt frontend\nsleep 30\n')
        fake.chmod(0o755)
        env = {k: v for k, v in os.environ.items() if k != "CREW_ROLE"}
        env.update(CREW_ROOT=str(self.root), CLAUDE_CODE_SESSION_ID="sid-adopted")
        proc = subprocess.Popen([str(fake)], env=env, cwd=str(self.root))
        self.addCleanup(proc.kill)
        time.sleep(1.5)
        self.assertIn("frontend", self.crew.running_roles(self.root))
        self.assertEqual((self.root / ".claude/crew/state/frontend.session").read_text().strip(), "sid-adopted")
        proc.kill()
        proc.wait()
        self.assertNotIn("frontend", self.crew.running_roles(self.root))

    @unittest.skipUnless(sys.platform.startswith("linux"), "время старта процесса через /proc — только Linux")
    def test_pid_with_other_start_time_is_stale(self):
        # после пересоздания контейнера номер процесса повторяется (главный — всегда 1), время старта — нет
        proc = self.sleeper(dict(os.environ, CREW_ROLE="zz-probe"))
        (self.root / ".claude/crew/state").mkdir(parents=True, exist_ok=True)
        (self.root / ".claude/crew/state/zz-probe.pid").write_text(f"{proc.pid} 1\n")
        self.assertNotIn("zz-probe", self.crew.running_roles(self.root))

    CREW_CMD = ["/usr/bin/python3", "/p/HM/.claude/crew/bin/crew"]

    def test_up_tmux_new_session(self):
        import shlex
        cmds = self.crew.up_commands(["manager", "frontend"], "tmux", self.CREW_CMD, set(), False)
        self.assertEqual(cmds[0][:7], ["tmux", "new-session", "-d", "-s", "crew", "-n", "manager"])
        self.assertEqual(cmds[1][:7], ["tmux", "new-window", "-d", "-t", "crew:", "-n", "frontend"])
        self.assertTrue(cmds[1][7].startswith(shlex.join([*self.CREW_CMD, "frontend"]) + ";"))  # затем оболочка
        self.assertIn(["tmux", "set", "-g", "mouse", "on"], cmds)

    def test_up_existing_session_only_windows(self):
        cmds = self.crew.up_commands(["manager"], "tmux", self.CREW_CMD, set(), True)
        self.assertEqual(cmds[0][1], "new-window")

    def test_up_skips_running(self):
        cmds = self.crew.up_commands(["manager", "frontend"], "tmux", self.CREW_CMD, {"frontend"}, False)
        self.assertFalse(any("frontend" in c for c in cmds if "-n" in c and c[c.index("-n") + 1] == "frontend"))
        self.assertEqual(len([c for c in cmds if "-n" in c]), 1)

    def test_up_psmux_argv_after_dashdash(self):
        cmds = self.crew.up_commands(["manager"], "psmux", self.CREW_CMD, set(), False)
        self.assertEqual(cmds[0][:7], ["psmux", "new-session", "-d", "-s", "crew", "-n", "manager"])
        self.assertEqual(cmds[0][7:], ["--", *self.CREW_CMD, "manager"])

    def test_up_wt(self):
        cmds = self.crew.up_commands(["manager"], "wt", self.CREW_CMD, set(), False)
        self.assertEqual(cmds, [["wt", "-w", "crew", "new-tab", "--title", "manager", *self.CREW_CMD, "manager"]])

    def test_up_none_empty(self):
        self.assertEqual(self.crew.up_commands(["manager"], "none", self.CREW_CMD, set(), False), [])

    def test_up_paths_with_spaces(self):
        import shlex
        crew_cmd = ["C:/Program Files/Python312/python.exe", "C:/Users/Иван Петров/HM/.claude/crew/bin/crew"]
        ps = self.crew.up_commands(["frontend"], "psmux", crew_cmd, set(), False)[0]
        self.assertIn("C:/Users/Иван Петров/HM/.claude/crew/bin/crew", ps)
        tm = self.crew.up_commands(["frontend"], "tmux", crew_cmd, set(), False)[0]
        self.assertEqual(shlex.split(tm[7])[:2], crew_cmd)

    def test_up_without_local(self):
        (self.root / ".claude/crew/local.json").unlink()
        r = self.run_cli("up")
        self.assertEqual(r.returncode, 2)
        self.assertIn("GUIDE.md", r.stderr)

    def run_cli(self, *args, role=None, extra_env=None):
        env = dict(os.environ, CREW_ROOT=str(self.root), **(extra_env or {}))
        env.pop("CREW_ROLE", None)
        if role:
            env["CREW_ROLE"] = role
        r = subprocess.run([sys.executable, str(CREW), *args], env=env, capture_output=True, timeout=20)
        r.stdout, r.stderr = r.stdout.decode("utf-8"), r.stderr.decode("utf-8")
        return r

    # --- финальное ревью ---
    def test_output_utf8_under_legacy_encoding(self):
        r = self.run_cli("status", extra_env={"PYTHONIOENCODING": "cp1252"})
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("свободна", r.stdout)

    def test_release_refusal_exit_code(self):
        crewlib.acquire("engine", "frontend", self.cfg, self.root)
        self.assertEqual(self.run_cli("release", "engine", role="backend").returncode, 1)
        self.assertEqual(self.run_cli("release", "engine", role="frontend").returncode, 0)

    def test_launch_env(self):
        env = self.crew.launch_env("frontend", self.root, self.LOCAL, "posix")
        self.assertEqual(env["CREW_ROLE"], "frontend")
        self.assertEqual(env["PYTHONUTF8"], "1")
        shims = str(self.root / ".claude/crew/state/gen/bin")
        crew_bin = str(CREW_DIR.resolve() / "bin")
        self.assertTrue(env["PATH"].startswith(f"{shims}:{crew_bin}:"), env["PATH"])

    def test_launch_env_shims_first_linux(self):
        env = self.crew.launch_env("frontend", self.root, self.LOCAL, "posix")
        shims = str(self.root / ".claude/crew/state/gen/bin")
        self.assertTrue(env["PATH"].startswith(shims + ":"), env["PATH"])

    def set_cfg(self, **kw):
        cfg = json.loads((self.root / ".claude/crew/roles.json").read_text(encoding="utf-8"))
        cfg.update(kw)
        (self.root / ".claude/crew/roles.json").write_text(json.dumps(cfg, ensure_ascii=False), encoding="utf-8")
        return cfg

    def test_help_uses_command_name(self):
        self.set_cfg(command="hm")
        out = self.run_cli("--help").stdout
        self.assertIn("hm up", out)
        self.assertNotIn("crew up", out)

    def test_shims_for_command(self):
        cfg = dict(self.cfg, command="hm")
        d = self.crew.role_shims(self.LOCAL, self.root, cfg, "posix")
        self.assertEqual(sorted(x.name for x in d.iterdir()), ["crew", "hm"])
        self.assertTrue(os.access(d / "hm", os.X_OK))
        self.assertEqual(sorted(x.name for x in self.crew.role_shims(self.LOCAL, self.root, cfg, "nt").iterdir()),
                         ["crew", "crew.cmd", "hm", "hm.cmd"])

    def test_cmd_shim_has_no_absolute_paths(self):
        root = self.root / "Пётр"
        (root / ".claude/crew").mkdir(parents=True)
        d = self.crew.role_shims(dict(self.LOCAL, python="C:\\Users\\Пётр\\py\\python.exe"), root,
                                 dict(self.cfg, command="hm"), "nt")
        text = (d / "hm.cmd").read_bytes()
        self.assertTrue(text.isascii(), text)  # cmd.exe читает .cmd в OEM-кодировке, не UTF-8
        self.assertIn(b"%~dp0", text)
        self.assertIn(b"crew.cmd", text)

    def test_crew_test_helper_only_project_tests(self):
        d = self.root / ".claude/crew/project_tests"
        d.mkdir(parents=True)
        (d / "helpers.py").write_text("X = 1\n", encoding="utf-8")
        self.assertEqual(self.run_cli("test").returncode, 0)

    def test_shims_default_command_single(self):
        import shutil as sh
        sh.rmtree(self.root / ".claude/crew/state/gen/bin", ignore_errors=True)
        d = self.crew.role_shims(self.LOCAL, self.root, dict(self.cfg, command="crew"), "nt")
        self.assertEqual(sorted(x.name for x in d.iterdir()), ["crew", "crew.cmd"])

    @unittest.skipUnless(Path("/proc/self").exists(), "Linux /proc")
    def test_linux_is_role_accepts_command(self):
        import time
        proc = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(10)", "hm", "backend"])
        self.addCleanup(proc.kill)
        deadline = time.monotonic() + 5  # сразу после запуска /proc/<pid>/cmdline бывает пустым
        while b"backend" not in Path(f"/proc/{proc.pid}/cmdline").read_bytes() and time.monotonic() < deadline:
            time.sleep(0.01)
        self.assertTrue(self.crew._linux_is_role(proc.pid, "backend", names=("crew", "hm")))
        self.assertFalse(self.crew._linux_is_role(proc.pid, "backend"))

    def test_onboarding_in_hints(self):
        (self.root / ".claude/crew/local.json").unlink()
        self.assertIn("GUIDE.md", self.run_cli("backend").stderr)
        self.set_cfg(onboarding="docs/setup.md#machine")
        err = self.run_cli("backend").stderr
        self.assertIn("docs/setup.md#machine", err)
        self.assertNotIn("GUIDE.md", err)

    def test_launch_env_nt_puts_role_shims_first(self):
        local = dict(self.LOCAL, python="C:\\Program Files\\Python312\\python.exe")
        env = self.crew.launch_env("frontend", self.root, local, "nt")
        shim_dir = env["PATH"].split(";")[0]
        shim = Path(shim_dir) / "crew"
        text = shim.read_text(encoding="utf-8")
        self.assertTrue(text.startswith("#!/bin/sh\n"))
        self.assertIn("'C:/Program Files/Python312/python.exe'", text)
        self.assertIn('"$@"', text)
        self.assertTrue((Path(shim_dir) / "crew.cmd").is_file())

    def test_role_shims_quote_odd_paths(self):
        import shlex
        root = self.root / "Иван O'Brien" / "HM"
        root.mkdir(parents=True)
        local = dict(self.LOCAL, python="C:\\Py\\python.exe")
        text = (self.crew.role_shims(local, root, self.cfg) / "crew").read_text(encoding="utf-8")
        line = text.splitlines()[1]
        self.assertEqual(shlex.split(line)[:3], ["exec", "C:/Py/python.exe", str(root / ".claude/crew/bin/crew").replace("\\", "/")])

    def test_launch_env_strips_parent_session_vars(self):
        from unittest import mock
        parent = {"CLAUDE_CODE_SESSION_ID": "x", "CLAUDE_CODE_MESSAGING_TOKEN": "t", "CLAUDE_CODE_MESSAGING_SOCKET": "s",
                  "CLAUDE_CODE_CHILD_SESSION": "1", "CLAUDE_CODE_SESSION_ATTENDED": "1", "CLAUDE_CODE_ENTRYPOINT": "cli",
                  "CLAUDECODE": "1", "CLAUDE_PID": "1", "CLAUDE_CONFIG_DIR": "/cfg", "CLAUDE_CODE_GIT_BASH_PATH": "/bash"}
        with mock.patch.dict(os.environ, parent):
            env = self.crew.launch_env("frontend", self.root, self.LOCAL, "posix")
        for k in ("CLAUDE_CODE_SESSION_ID", "CLAUDE_CODE_MESSAGING_TOKEN", "CLAUDE_CODE_MESSAGING_SOCKET",
                  "CLAUDE_CODE_CHILD_SESSION", "CLAUDE_CODE_SESSION_ATTENDED", "CLAUDE_CODE_ENTRYPOINT", "CLAUDECODE", "CLAUDE_PID"):
            self.assertNotIn(k, env)
        self.assertEqual(env["CLAUDE_CONFIG_DIR"], "/cfg")
        self.assertEqual(env["CLAUDE_CODE_GIT_BASH_PATH"], "/bash")

    def test_auto_memory_off_for_roles_but_harness(self):
        def settings(role):
            path, _ = self.crew.session_files(role, self.cfg, self.LOCAL, self.root)
            return json.loads(path.read_text(encoding="utf-8"))
        self.assertIs(settings("frontend")["autoMemoryEnabled"], False)
        self.assertIs(settings("manager")["autoMemoryEnabled"], False)
        self.assertNotIn("autoMemoryEnabled", settings("harness"))

    def test_auto_memory_follows_power(self):
        cfg = json.loads(json.dumps(self.cfg))
        cfg["roles"]["keeper"] = {"zones": ["keep"], "mcp": [], "prompt": [], "powers": ["auto_memory"]}
        cfg["roles"]["harness"]["powers"] = []

        def settings(role):
            path, _ = self.crew.session_files(role, cfg, self.LOCAL, self.root)
            return json.loads(path.read_text(encoding="utf-8"))
        self.assertNotIn("autoMemoryEnabled", settings("keeper"))
        self.assertIs(settings("harness")["autoMemoryEnabled"], False)

    def test_hook_tools_in_matchers(self):
        def matchers(cfg):
            path, _ = self.crew.session_files("backend", cfg, self.LOCAL, self.root)
            hooks = json.loads(path.read_text(encoding="utf-8"))["hooks"]
            return hooks["PreToolUse"][0]["matcher"], hooks["PostToolUse"][0]["matcher"]
        plain = matchers(self.cfg)
        self.assertEqual(plain, (self.crew.hook_matcher(self.cfg), self.crew.POST_MATCHER))
        cfg = dict(self.cfg, hook_tools={"pre": ["ReadMcpResourceTool"], "post": ["mcp__x__y"]})
        pre, post = matchers(cfg)
        self.assertEqual(pre.split("|")[-1], "ReadMcpResourceTool")
        self.assertEqual(post.split("|")[-1], "mcp__x__y")
        self.assertTrue(pre.startswith(plain[0]) and post.startswith(plain[1]))

    def test_session_settings_deny_rules(self):
        def deny(role):
            settings, _ = self.crew.session_files(role, self.cfg, self.LOCAL, self.root)
            return set(json.loads(settings.read_text(encoding="utf-8"))["permissions"]["deny"])
        self.assertIn("mcp__engine__run_code", deny("frontend"))
        self.assertNotIn("mcp__engine__run_code", deny("backend"))

    def test_private_reads_denied_to_other_roles(self):
        def deny(role, root=self.root):
            settings, _ = self.crew.session_files(role, self.cfg, self.LOCAL, root)
            return json.loads(settings.read_text(encoding="utf-8"))["permissions"]["deny"]
        base = self.crew.rule_root(str(self.root))
        self.assertIn(f"Read({base}/refs/private/**)", deny("frontend"))
        self.assertNotIn(f"Read({base}/refs/private/**)", deny("backend"))
        self.assertEqual(self.crew.rule_root("C:\\Projects\\HM"), "//c/Projects/HM")
        self.assertEqual(self.crew.rule_root("/c/Projects/HM"), "//c/Projects/HM")

    def test_write_text_retries_permission_error(self):
        from unittest import mock
        real, calls = os.replace, {"n": 0}

        def flaky(a, b):
            calls["n"] += 1
            if calls["n"] <= 2:
                raise PermissionError("busy")
            return real(a, b)
        with mock.patch("os.replace", flaky):
            self.crew._write_text(self.root / "x.txt", "ok")
        self.assertEqual((self.root / "x.txt").read_text(), "ok")

    def project_test(self, name, body):
        d = self.root / ".claude/crew/project_tests"
        d.mkdir(parents=True, exist_ok=True)
        (d / name).write_text("import unittest\n\n\nclass T(unittest.TestCase):\n    def test_it(self):\n" + body
                              + "\n", encoding="utf-8")

    def test_crew_test_runs_project_tests(self):
        (self.root / ".claude/crew/project_rules.py").write_text("def check(ctx):\n    return None\n", encoding="utf-8")
        self.project_test("test_rules.py", "        import crewlib, project_rules\n"
                                           "        self.assertEqual(crewlib.rules_call_style(project_rules.check), 'ctx')")
        r = self.run_cli("test")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.project_test("test_bad.py", "        self.fail('project test failed')")
        r = self.run_cli("test")
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("project test failed", r.stdout + r.stderr)

    def test_crew_test_without_project_tests(self):
        self.assertEqual(self.run_cli("test").returncode, 0)

    def test_role_shims_written_once(self):
        from unittest import mock
        cfg = dict(self.cfg, command="hm")
        self.crew.role_shims(self.LOCAL, self.root, cfg, "nt")
        with mock.patch("os.replace", side_effect=AssertionError("перезапись без изменений")):
            self.crew.role_shims(self.LOCAL, self.root, cfg, "nt")

    def git(self, *a):
        env = dict(os.environ, GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@t", GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@t")
        return subprocess.run(["git", "-C", str(self.root), *a], env=env, capture_output=True, text=True)

    def test_commit_only_own_files(self):
        self.git("init", "-q")
        own = self.root / "game/Content/UI/Panel.uxml"
        foreign = self.root / "game/Source/Server/A.cs"
        for f in (own, foreign):
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_text("x")
        self.git("add", str(foreign))  # соседняя роль уже застейджила своё
        env = dict(os.environ, CREW_ROOT=str(self.root), CREW_ROLE="frontend", GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@t",
                   GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@t")
        r = subprocess.run([sys.executable, str(CREW), "commit", "5", "Панель лобби"], env=env, capture_output=True, timeout=30)
        self.assertEqual(r.returncode, 0, r.stderr.decode("utf-8"))
        files = self.git("show", "--name-only", "--format=%s", "HEAD").stdout.splitlines()
        self.assertEqual(files[0], "[frontend] Панель лобби Refs 5")
        self.assertIn("game/Content/UI/Panel.uxml", files)
        self.assertNotIn("game/Source/Server/A.cs", files)
        self.assertIn("A  game/Source/Server/A.cs", self.git("status", "--short").stdout)

    def commit(self, *args):
        env = dict(os.environ, CREW_ROOT=str(self.root), CREW_ROLE="frontend", GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@t",
                   GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@t")
        return subprocess.run([sys.executable, str(CREW), "commit", *args], env=env, capture_output=True, timeout=30)

    def ui_file(self, name, text="x"):
        f = self.root / "game/Content/UI" / name
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(text)
        return f

    def test_commit_includes_own_meta(self):
        self.git("init", "-q")
        self.ui_file("Panel.cs")
        self.ui_file("Panel.cs.meta", "guid: 0123")
        self.assertEqual(self.commit("5", "панель").returncode, 0)
        files = self.git("show", "--name-only", "--format=", "HEAD").stdout.split()
        self.assertIn("game/Content/UI/Panel.cs.meta", files)

    def test_commit_after_rename_and_delete(self):
        self.git("init", "-q")
        self.ui_file("A.cs")
        self.ui_file("Gone.cs")
        self.assertEqual(self.commit("5", "первый").returncode, 0)
        self.git("mv", "game/Content/UI/A.cs", "game/Content/UI/B.cs")
        (self.root / "game/Content/UI/Gone.cs").unlink()
        r = self.commit("6", "переименовал")
        self.assertEqual(r.returncode, 0, r.stderr.decode("utf-8"))
        self.assertEqual(self.git("status", "--short", "--", "game").stdout.strip(), "")
        self.ui_file("Next.cs")
        self.assertEqual(self.commit("7", "следующий").returncode, 0)

    def test_commit_glob_like_names_literal(self):
        self.git("init", "-q")
        self.ui_file("Foo[1].png")
        self.ui_file("Foo1.png")
        r = self.commit("5", "одна картинка", "--", "game/Content/UI/Foo[1].png")
        self.assertEqual(r.returncode, 0, r.stderr.decode("utf-8"))
        files = self.git("show", "--name-only", "--format=", "HEAD").stdout.split()
        self.assertIn("game/Content/UI/Foo[1].png", files)

    def test_commit_skips_inbox_unless_listed(self):
        self.git("init", "-q")
        self.ui_file("P.uxml")
        mine = self.root / "docs/inbox/manager/from-frontend.md"
        other = self.root / "docs/inbox/frontend/from-backend.md"
        for f in (mine, other):
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_text("письмо")
        r = self.commit("5", "панель", "--", "docs/inbox/manager/from-frontend.md")
        self.assertEqual(r.returncode, 0, r.stderr.decode("utf-8"))
        files = self.git("show", "--name-only", "--format=", "HEAD").stdout.split()
        self.assertIn("docs/inbox/manager/from-frontend.md", files)
        self.assertNotIn("docs/inbox/frontend/from-backend.md", files)

    def test_commit_extra_path_must_be_allowed(self):
        self.git("init", "-q")
        self.ui_file("P.uxml")
        foreign = self.root / "game/Source/Server/A.cs"
        foreign.parent.mkdir(parents=True)
        foreign.write_text("x")
        r = self.commit("5", "x", "--", "game/Source/Server/A.cs")
        self.assertEqual(r.returncode, 2)

    def test_commit_only_selected_own_paths(self):
        self.git("init", "-q")
        self.ui_file("A.uxml")
        self.ui_file("A.uxml.meta", "guid: 1")
        self.ui_file("Lobby/L.uxml")
        self.ui_file("B.uxml")  # другая задача, ждёт проверки
        r = self.commit("12", "план", "--only", "game/Content/UI/A.uxml",
                        "game/Content/UI/Lobby/")
        self.assertEqual(r.returncode, 0, r.stderr.decode("utf-8"))
        files = self.git("show", "--name-only", "--format=", "HEAD").stdout.split()
        self.assertEqual(sorted(files), ["game/Content/UI/A.uxml",
                                         "game/Content/UI/A.uxml.meta",
                                         "game/Content/UI/Lobby/L.uxml"])
        self.assertIn("?? game/Content/UI/B.uxml", self.git("status", "--short").stdout)

    def test_commit_takes_new_metas_of_parent_folders(self):
        self.git("init", "-q")
        self.ui_file("Lobby/L.uxml")
        self.ui_file("Lobby.meta", "guid: 2")
        (self.root / "game/Content.meta").write_text("guid: 3")  # общая папка без владельца
        (self.root / "game/Other.meta").write_text("guid: 4")  # не родитель — не берём
        r = self.commit("12", "лобби")
        self.assertEqual(r.returncode, 0, r.stderr.decode("utf-8"))
        files = self.git("show", "--name-only", "--format=", "HEAD").stdout.split()
        self.assertEqual(sorted(files), ["game/Content.meta",
                                         "game/Content/UI/Lobby.meta",
                                         "game/Content/UI/Lobby/L.uxml"])

    def test_commit_only_must_be_own(self):
        self.git("init", "-q")
        self.ui_file("A.uxml")
        r = self.commit("12", "x", "--only", "game/Source/Server/")
        self.assertEqual(r.returncode, 2)
        r = self.commit("12", "x", "--only", "game/Content/UI/Nothing.uxml")
        self.assertEqual(r.returncode, 1)

    def test_commit_needs_role_and_changes(self):
        self.git("init", "-q")
        self.assertEqual(self.run_cli("commit", "5", "x").returncode, 2)  # без CREW_ROLE
        r = self.run_cli("commit", "5", "x", role="frontend")
        self.assertEqual(r.returncode, 1)
        self.assertIn("нечего", r.stdout + r.stderr)

    def write_local(self, data):
        from _util import write_local
        write_local(self.root, data)

    def test_incomplete_local_messages(self):
        self.write_local({})
        r = self.run_cli("frontend")
        self.assertEqual(r.returncode, 2)
        self.assertIn("python", r.stderr)
        self.assertNotIn("Traceback", r.stderr)
        self.write_local({"python": sys.executable, "mux": "none", "mcp": {}, "roles": []})
        r = self.run_cli("backend")
        self.assertEqual(r.returncode, 2)
        self.assertIn("engine", r.stderr)
        self.write_local({"python": sys.executable, "mux": "none", "mcp": {}, "roles": "manager"})
        r = self.run_cli("up")
        self.assertEqual(r.returncode, 2)
        self.assertIn("roles", r.stderr)

    def test_broken_local_message(self):
        (self.root / ".claude/crew/local.json").write_text("{broken")
        r = self.run_cli("frontend")
        self.assertEqual(r.returncode, 2)
        self.assertIn("битый", r.stderr)

    def test_up_skips_roles_without_mcp(self):
        self.write_local({"python": sys.executable, "mux": "none", "mcp": {}, "roles": ["manager", "backend"]})
        r = self.run_cli("up")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("backend", r.stdout)
        self.assertIn("engine", r.stdout)
        self.assertIn("crew manager", r.stdout)
        self.assertNotIn("crew backend", r.stdout)

    def test_up_missing_mux_binary(self):
        self.write_local({"python": sys.executable, "mux": "psmux-zz", "mcp": {}, "roles": []})
        r = self.run_cli("up")
        self.assertEqual(r.returncode, 2)
        self.assertIn("psmux-zz", r.stderr)

    def test_gen_creates_session_files_only(self):
        self.write_local(dict(self.LOCAL, mux="none", roles=[]))
        r = self.run_cli("gen", "frontend")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertTrue((self.root / ".claude/crew/state/gen/settings-frontend.json").exists())
        self.assertFalse((self.root / ".claude/crew/state/frontend.session").exists())
        self.assertIn("settings-frontend.json", r.stdout)

    def test_mcp_files_per_role(self):
        _, a = self.crew.session_files("frontend", self.cfg, self.LOCAL, self.root)
        _, b = self.crew.session_files("backend", self.cfg, self.LOCAL, self.root)
        self.assertNotEqual(a, b)  # crew up стартует роли параллельно — общий файл перезаписывался бы на лету

    def test_launching_hm_process_counts_and_keeps_pid(self):
        # между write_pid и exec у процесса crew ещё нет CREW_ROLE в environ — его pid-файл не трогаем
        proc = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)", str(CREW), "zz-start"],
                                env={k: v for k, v in os.environ.items() if k != "CREW_ROLE"})
        self.addCleanup(proc.kill)
        import time
        time.sleep(0.3)
        self.crew.write_pid("zz-start", proc.pid, self.root)
        self.assertIn("zz-start", self.crew.running_roles(self.root))
        self.assertTrue((self.root / ".claude/crew/state/zz-start.pid").exists())

    def test_win_pid_checks_with_fake_kernel32(self):
        import ctypes

        class K32:
            def __init__(self, handle, alive, created_unix):
                self.handle, self.alive, self.created = handle, alive, created_unix

            def OpenProcess(self, access, inherit, pid):
                return self.handle

            def GetExitCodeProcess(self, h, ref):
                ref._obj.value = 259 if self.alive else 0
                return 1

            def GetProcessTimes(self, h, c, e, k, u):
                c._obj.value = int(self.created * 10_000_000) + 116444736000000000
                return 1

            def CloseHandle(self, h):
                return 1
        win = self.crew._win_pid_alive
        self.assertTrue(win(1, 2000.0, K32(7, True, 1000.0), lambda: 0))
        self.assertFalse(win(1, 2000.0, K32(7, True, 3000.0), lambda: 0))  # процесс моложе pid-файла — pid чужой
        self.assertFalse(win(1, 2000.0, K32(7, False, 1000.0), lambda: 0))
        self.assertTrue(win(1, 2000.0, K32(0, True, 0), lambda: 5))   # ACCESS_DENIED: процесс есть
        self.assertFalse(win(1, 2000.0, K32(0, True, 0), lambda: 87))


    def test_status_and_release_cli(self):
        crewlib.acquire("engine", "frontend", self.cfg, self.root)
        self.assertIn("frontend", self.run_cli("status").stdout)
        self.run_cli("release", "engine", "--force", role="backend")
        self.assertEqual(crewlib.lock_status("engine", self.cfg, self.root)["owner"], "frontend")
        self.run_cli("release", "engine")
        self.assertIsNone(crewlib.lock_status("engine", self.cfg, self.root))

    def test_unknown_role_exit_2(self):
        r = self.run_cli("uii")
        self.assertEqual(r.returncode, 2)
        self.assertIn("manager", r.stderr)


    # --- реестр сессий Claude (~/.claude/sessions/<pid>.json) ---
    def session_entry(self, cfgdir, pid, name, cwd):
        d = cfgdir / "sessions"
        d.mkdir(parents=True, exist_ok=True)
        (d / f"{pid}.json").write_text(json.dumps({"pid": pid, "name": name, "cwd": cwd, "status": "idle"}))

    def registry(self, pids, cfgdir, root=None, platform="posix", path_map=None):
        return self.crew.registry_problems(pids, root or self.root, cfgdir, path_map or {}, platform)

    def test_registry_ok(self):
        cfgdir = self.root / "cfg"
        self.session_entry(cfgdir, 101, "backend", str(self.root))
        self.assertEqual(self.registry({"backend": 101}, cfgdir), [])

    def test_registry_missing_entry(self):
        cfgdir = self.root / "cfg"
        self.assertEqual(self.registry({"backend": 101}, cfgdir), [self.crew._m("status.unregistered", role="backend")])

    def test_registry_foreign_entry(self):
        cfgdir = self.root / "cfg"
        self.session_entry(cfgdir, 101, "backend", "/d/Projects/frogapp")
        self.session_entry(cfgdir, 102, "manager", str(self.root))
        self.assertEqual(self.registry({"backend": 101, "frontend": 102}, cfgdir), [
            self.crew._m("status.foreign_session", role="backend", name="backend", cwd="/d/Projects/frogapp"),
            self.crew._m("status.foreign_session", role="frontend", name="manager", cwd=str(self.root)),
        ])

    def test_registry_cwd_through_path_map(self):
        cfgdir = self.root / "cfg"
        self.session_entry(cfgdir, 101, "backend", "C:\\Projects\\Demo")
        self.assertEqual(self.registry({"backend": 101}, cfgdir, path_map={"C:\\Projects\\Demo": str(self.root)}), [])

    def test_registry_windows_case_insensitive(self):
        cfgdir = self.root / "cfg"
        self.session_entry(cfgdir, 101, "backend", "c:\\projects\\demo\\")
        self.session_entry(cfgdir, 102, "frontend", "/c/Projects/Demo")
        win_root = Path("C:/Projects/Demo")
        self.assertEqual(self.registry({"backend": 101, "frontend": 102}, cfgdir, root=win_root, platform="nt"), [])
        # на Linux регистр различается
        self.assertEqual(len(self.registry({"backend": 101}, cfgdir, root=win_root, platform="posix")), 1)

    def test_status_warns_about_registry_exit_0(self):
        cfgdir = self.root / "cfg"
        proc = self.sleeper(dict(os.environ, CREW_ROLE="frontend"))
        self.crew.write_pid("frontend", proc.pid, self.root)
        self.session_entry(cfgdir, proc.pid, "manager", "/d/Projects/frogapp")
        r = self.run_cli("status", extra_env={"CLAUDE_CONFIG_DIR": str(cfgdir)})
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn(messages.t("status.foreign_session", self.cfg["lang"], role="frontend", name="manager",
                                 cwd="/d/Projects/frogapp", guide=crewlib.guide_ref(self.cfg)), r.stdout)
        self.assertTrue((cfgdir / f"sessions/{proc.pid}.json").exists())  # чужую запись crew не трогает

if __name__ == "__main__":
    unittest.main()
