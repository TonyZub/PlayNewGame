import json
import os
import subprocess
import sys
import unittest

from _util import CREW_DIR, drop_root, make_root

import crewlib

sys.path.insert(0, str(CREW_DIR / "hooks"))
import pretool  # noqa: E402

HOOK = CREW_DIR / "hooks/pretool.py"


class PretoolTest(unittest.TestCase):
    def setUp(self):
        self.root = make_root()
        self.cfg = crewlib.load_config(self.root)

    def tearDown(self):
        drop_root(self.root)

    def decide(self, role, tool, args=None, cfg=None, cwd=""):
        payload = {"tool_name": tool, "tool_input": args or {}, "cwd": str(self.root / cwd)}
        return pretool.decide(payload, role, cfg or self.cfg, self.root, now=1000)

    def hold(self, role, editor="engine"):
        crewlib.acquire(editor, role, self.cfg, self.root, now=1000)

    def owner(self):
        rec = crewlib.lock_status("engine", self.cfg, self.root, now=1000)
        return rec and rec["owner"]

    def rules(self, code):
        (self.root / ".claude/crew/project_rules.py").write_text(code, encoding="utf-8")

    # --- зоны файлов ---------------------------------------------------------------------------------
    def test_no_role_noop(self):
        self.assertIsNone(self.decide(None, "Write", {"file_path": str(self.root / "server/x.py")}))

    def test_file_zone(self):
        self.assertIsNone(self.decide("backend", "Write", {"file_path": str(self.root / "server/x.py")}))
        self.assertIn("`backend`", self.decide("frontend", "Edit", {"file_path": "server/x.py"}))

    def test_zone_none_names_keeper(self):
        cfg = json.loads(json.dumps(self.cfg))
        cfg["roles"]["keeper"] = {"zones": ["keep"], "mcp": [], "prompt": [], "powers": ["auto_memory"]}
        cfg["roles"]["harness"]["powers"] = []
        self.assertIn("`keeper`", self.decide("backend", "Write", {"file_path": "nowhere/x.py"}, cfg))
        cfg["roles"]["keeper"]["powers"] = []
        self.assertIn("пользовател", self.decide("backend", "Write", {"file_path": "nowhere/x.py"}, cfg))

    def test_unknown_role(self):
        self.assertIn("ghost", self.decide("ghost", "Write", {"file_path": "server/x.py"}))

    # --- редакторы -----------------------------------------------------------------------------------
    def test_no_editors_hook_ignores_bash_and_mcp(self):
        cfg = dict(self.cfg, editors={})
        self.assertIsNone(self.decide("frontend", "Bash", {"command": "rm -rf game/Content"}, cfg))
        self.assertIsNone(self.decide("frontend", "mcp__engine__spawn_actor", {}, cfg))
        self.assertIsNone(self.owner())

    def test_file_write_into_editor_project_takes_lock(self):
        self.assertIsNone(self.decide("frontend", "Write", {"file_path": "game/Content/UI/A.uasset"}))
        self.assertEqual(self.owner(), "frontend")

    def test_editor_mcp_call_takes_lock_and_busy_denied(self):
        self.assertIsNone(self.decide("backend", "mcp__engine__spawn_actor", {}))
        self.assertEqual(self.owner(), "backend")
        msg = self.decide("frontend", "mcp__engine__spawn_actor", {})
        self.assertIn("`backend`", msg)
        self.assertIn("notify_when_idle", msg)

    def test_readonly_editor_tool_no_lock(self):
        self.hold("backend")
        self.assertIsNone(self.decide("frontend", "mcp__engine__read_log", {}))
        self.assertEqual(self.owner(), "backend")

    def test_shell_write_into_editor_project_needs_lock(self):
        self.hold("backend")
        for cmd in ("sed -i 's/a/b/' game/Content/UI/A.ini", "echo x > game/Config/Default.ini",
                    "python3 tools/fix.py game/Content/UI/A.json", "cp /tmp/a game/Content/UI/a",
                    "python3 - <<'EOF'\nopen('game/Content/x','w')\nEOF"):
            with self.subTest(cmd=cmd):
                self.assertIn("`backend`", self.decide("frontend", "Bash", {"command": cmd}) or "")

    def test_shell_reads_and_ignored_dirs_pass(self):
        self.hold("backend")
        for cmd in ("grep -rn Foo game/Content", "tail -50 game/Saved/Logs/Game.log", "rm game/Saved/tmp.txt",
                    "crew commit 3 \"cp and python fix\" --only game/Content/UI",
                    "python3 - <<'EOF'\nprint(len(list(__import__('pathlib').Path('game/Content').rglob('*'))))\nEOF"):
            with self.subTest(cmd=cmd):
                self.assertIsNone(self.decide("frontend", "Bash", {"command": cmd}))
        self.assertEqual(self.owner(), "backend")

    def test_shell_heredoc_code_is_not_shell(self):
        """Текст heredoc (код python, заметка для cat) — не команды оболочки: `for ln in`, «rm …» в тексте — не запись."""
        self.hold("backend")
        for cmd in ("python3 - <<'EOF'\nfor ln in open('game/Content/a.txt'):\n    print(ln)\nEOF",
                    "cat > /tmp/note.md <<'EOF'\nrm game/Content/old.ini позже, mkdir не нужен\nEOF"):
            with self.subTest(cmd=cmd):
                self.assertIsNone(self.decide("frontend", "Bash", {"command": cmd}))
        self.assertEqual(self.owner(), "backend")
        # heredoc, который читает оболочка, — команды
        for cmd in ("bash <<'EOF'\nrm game/Content/old.ini\nEOF", "sh -s <<EOF\ncp /tmp/a game/Content/a\nEOF",
                    # скрипт записан и запущен одной командой: файла ещё нет, хук видит код в heredoc
                    "cat > /tmp/fix.py <<'EOF'\nopen('game/Content/a.ini', 'w').write('x')\nEOF\npython3 /tmp/fix.py"):
            with self.subTest(cmd=cmd):
                self.assertIn("`backend`", self.decide("frontend", "Bash", {"command": cmd}) or "")

    def test_shell_write_target_decides(self):
        """Запись из проекта наружу (cp, ln, rsync, mkdir рядом) брони не берёт; в проект, mv из проекта, rm по списку
        из конвейера и цель в неизвестной переменной — берут."""
        self.hold("backend")
        for cmd in ("cp game/Content/UI/A.ini /tmp/scratch/", "mkdir -p /tmp/s && cp -r game/Content/UI /tmp/s/ui",
                    "ln -s game/Content/UI /tmp/ui-link", "rsync -a game/Content/ /tmp/backup/",
                    "cat game/Content/a.txt | tee /tmp/a.txt", "touch /tmp/x; grep -c Foo game/Content/a.ini",
                    "rsync -avt game/Content/ /tmp/backup/"):
            with self.subTest(cmd=cmd):
                self.assertIsNone(self.decide("frontend", "Bash", {"command": cmd}))
        self.assertEqual(self.owner(), "backend")
        for cmd in ("mv game/Content/a.ini /tmp/", 'cp /tmp/a "game/Content/My File.ini"',
                    "rsync -a /tmp/src/ game/Content/", "cp -t game/Content/UI /tmp/a /tmp/b",
                    "cp -rt game/Content/UI /tmp/a", "install -d game/Content/New",
                    "cp /tmp/a \\\n   game/Content/a.ini",
                    "find game/Content -name '*.bak' | xargs rm", "find game/Content -name x -exec rm {} \\;",
                    "cp game/Content/a.ini $OUT", "git checkout -- game/Content/a.ini", "rm -rf game/Content/Old"):
            with self.subTest(cmd=cmd):
                self.assertIn("`backend`", self.decide("frontend", "Bash", {"command": cmd}) or "")

    def test_shell_write_through_variable_needs_lock(self):
        """Цель записи в переменной, заданной в той же команде: P=game/…; cat a > $P/x (так ai писал мимо брони)."""
        self.hold("backend")
        for cmd in ("P=/abs/game/Content/UI && cat /tmp/a > $P/A.ini", 'P="game/Content"; echo x >> "${P}/B.ini"',
                    "export D=game/Content; cat a 2> $D/err.txt", "P=game/Content/UI && python3 tools/fix.py $P/A.json"):
            with self.subTest(cmd=cmd):
                self.assertIn("`backend`", self.decide("frontend", "Bash", {"command": cmd}) or "")

    def test_shell_variable_outside_project_passes(self):
        self.hold("backend")
        for cmd in ("S=/tmp/scratch; grep -rn Foo game/Content > $S/out.txt",
                    "grep -rn Foo game/Content > $HOME/out.txt", "P=game/Saved; echo x > $P/tmp.txt",
                    # присваивание в коде heredoc — не переменная оболочки
                    "for t in a b; do python3 - \"$t\" <<'EOF'\nt=open('game/Content/x.txt').read()\nprint(t.count(__import__('sys').argv[1]))\nEOF\ndone"):
            with self.subTest(cmd=cmd):
                self.assertIsNone(self.decide("frontend", "Bash", {"command": cmd}))
        self.assertEqual(self.owner(), "backend")

    def test_shell_inside_project_writes_need_lock(self):
        """Команда выполняется в папке проекта (cwd сессии или cd): относительные пути пишут в проект."""
        self.hold("backend")
        heredoc_write = "python3 - <<'EOF'\np='A.cs'\nopen(p,'w').write('x')\nEOF"
        for cwd, cmd in (("game/Content/UI", 'python3 -I /tmp/x/fake.py "$PWD"'),  # так ui писал мимо брони
                         ("game/Content/UI", heredoc_write), ("game/Content/UI", "sed -i 's/a/b/' A.ini"),
                         ("game/Content/UI", "echo x > A.ini"), ("game/Content/UI", "cd Widgets && cp /tmp/a b.ini"),
                         ("", 'cd game/Content/UI && python3 -I /tmp/x/fake.py "$PWD"'),
                         ("", "cd /abs/game/Content && python3 /tmp/gen.py ."),
                         ("", 'cd "game/Content" && cat /tmp/a > b.ini'),
                         ("server", "cd ../game/Content && " + heredoc_write.replace("python3 -", "python3 -I -"))):
            with self.subTest(cwd=cwd, cmd=cmd):
                self.assertIn("`backend`", self.decide("frontend", "Bash", {"command": cmd}, cwd=cwd) or "")

    def test_shell_inside_project_reads_pass(self):
        self.hold("backend")
        for cwd, cmd in (("game/Content", "grep -rn Foo . | head"), ("game/Content", "grep -ln Foo *.ini; ls --rm-hint ."),
                         ("game/Content", "python3 - <<'EOF'\nfor l in open('A.ini'):\n    if len(l) > 80: print(l)\nEOF"),
                         ("game/Content", "python3 -c \"print(open('A.ini').read())\""),
                         ("game/Content", "mkdir -p /tmp/scratch/x && cp /tmp/a /tmp/scratch/b 2>/dev/null"),
                         ("game/Content", "cat A.ini > /tmp/out.txt 2>&1"),
                         ("game/Content", "cd /tmp/scratch && python3 - <<'EOF'\nopen('A.cs','w')\nEOF"),
                         ("game/Content", "cd /c/repo; cat >> docs/notes.md <<'EOF'\nx\nEOF"),
                         ("game/Saved", "python3 /tmp/parse.py log.txt > out.txt"),
                         ("", "cd game/Saved && python3 /tmp/parse.py log.txt")):
            with self.subTest(cwd=cwd, cmd=cmd):
                self.assertIsNone(self.decide("frontend", "Bash", {"command": cmd}, cwd=cwd))
        self.assertEqual(self.owner(), "backend")

    def script(self, name, code):
        p = self.root / "scratch" / name  # вне проекта редактора, как scratchpad сессии
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(code, encoding="utf-8")
        return p

    def test_script_file_writing_project_needs_lock(self):
        """Скрипт вне проекта сам пишет в проект: в команде пути проекта нет (так ai, ability, level писали мимо брони)."""
        self.hold("backend")
        game = str(self.root / "game/Content/UI")
        codes = {
            "var.py": f"R = '{game}/'\np = R + 'A.ini'\ns = open(p).read()\nopen(p, 'w', encoding='utf-8').write(s)\n",
            "copy.py": "import shutil\nshutil.copy('/tmp/x/A.cs', 'game/Content/UI/A.cs')\n",
            "path.py": "from pathlib import Path\nPath('game/Content/UI/A.ini').write_text('x')\n",
            "loop.py": "N = 'game/Content/'\nfor p in [N + 'a.ini', N + 'b.ini']:\n    with open(p, mode='a') as f:\n        f.write('x')\n",
            "fstr.py": f"import os\nB = '{game}'\nos.remove(f'{{B}}/old.ini')\n",
            "broken.py": "print 'py2'\nopen('game/Content/UI/A.ini', 'w')\n",  # не разбирается — по старой эвристике
            "helper.py": f"B = '{game}'\ndef edit(path, pairs):\n    s = open(path).read()\n    open(path, 'w').write(s)\n"
                         "edit(B + '/A.cs', [])\nedit(pairs=[], path=B + '/B.cs')\n",
        }
        for name, code in codes.items():
            path = self.script(name, code)
            for cmd in (f"python3 -I {path}", f'python3 {path} "$PWD"', f"cd /tmp && python3 -u {path} --apply"):
                with self.subTest(name=name, cmd=cmd):
                    self.assertIn("`backend`", self.decide("frontend", "Bash", {"command": cmd}) or "")
        self.script("rel.py", "open('game/Content/UI/A.ini', 'w')\n")
        self.assertIn("`backend`", self.decide("frontend", "Bash", {"command": "python3 scratch/rel.py"}) or "")

    def test_script_file_reading_project_passes(self):
        """Скрипт читает проект и пишет к себе (сухой прогон, отчёт) — брони не нужно."""
        self.hold("backend")
        codes = {
            "dry.py": "import os, shutil\nR = 'game/Content/'\nD = '/tmp/dry/'\nshutil.rmtree(D, ignore_errors=True)\n"
                      "for f in ['UI/A.ini']:\n    os.makedirs(os.path.dirname(D + f), exist_ok=True)\n"
                      "    shutil.copyfile(R + f, D + f)\n",
            "report.py": "t = open('game/Content/UI/A.ini').read()\nopen('/tmp/out.txt', 'w').write(t.replace('a', 'b'))\n",
            "readmode.py": "R = 'game/Content/UI/A.ini'\nwith open(R, 'rb') as f:\n    print(len(f.read()))\n",
            "elsewhere.py": "open('/tmp/out.txt', 'w').write('x')\n",
            "helper_out.py": "def dump(path, text):\n    open(path, 'w').write(text)\n"
                             "dump('/tmp/out.txt', open('game/Content/UI/A.ini').read())\n",
        }
        for name, code in codes.items():
            path = self.script(name, code)
            with self.subTest(name=name):
                self.assertIsNone(self.decide("frontend", "Bash", {"command": f"python3 -I {path}"}))
        self.assertIsNone(self.decide("frontend", "Bash", {"command": f"python3 {self.root}/scratch/missing.py"}))
        self.assertEqual(self.owner(), "backend")

    def test_script_file_project_path_from_parts(self):
        """Путь проекта из нескольких частей собран в коде (os.path.join, Path / …, '/'.join, +): так level писал
        сцены мимо брони (#968). Части через переменную не склеиваются."""
        self.cfg["editors"]["engine"]["project_path"] = "game/Content"
        self.hold("backend")
        writes = {
            "join.py": "import os\nA = os.path.join('game', 'Content', 'UI')\nfor s in ['a']:\n"
                       "    p = os.path.join(A, s + '.ini')\n    open(p, 'w', encoding='utf8').write('x')\n",
            "div.py": "from pathlib import Path\nR = Path('/x')\n(R / 'game' / 'Content' / 'UI' / 'A.ini').write_text('x')\n",
            "strjoin.py": "p = '/'.join(['game', 'Content', 'UI', 'A.ini'])\nopen(p, 'w')\n",
            "concat.py": "p = 'game' + '/' + 'Content/UI/A.ini'\nopen(p, 'w')\n",
            "joinpath.py": "from pathlib import Path\nPath('game').joinpath('Content', 'UI', 'A.ini').unlink()\n",
        }
        reads = {
            "join_read.py": "import os\nA = os.path.join('game', 'Content', 'UI')\nt = open(os.path.join(A, 'A.ini')).read()\n"
                            "open(os.path.join('/tmp', 'out.txt'), 'w').write(t)\n",
            "join_gap.py": "import os, sys\nopen(os.path.join('game', sys.argv[1], 'Content'), 'w')\n",
        }
        for name, code in {**writes, **reads}.items():
            path = self.script(name, code)
            with self.subTest(name=name):
                verdict = self.decide("frontend", "Bash", {"command": f"python3 -I {path}"})
                if name in writes:
                    self.assertIn("`backend`", verdict or "")
                else:
                    self.assertIsNone(verdict)

    # --- расширение проекта --------------------------------------------------------------------------
    def test_project_rules_check_denies(self):
        self.rules("def check(tool, args, role, cfg):\n    return 'нельзя' if tool == 'Read' and role == 'frontend' else None\n")
        self.assertEqual(self.decide("frontend", "Read", {"file_path": "x"}), "нельзя")
        self.assertIsNone(self.decide("backend", "Read", {"file_path": "x"}))

    def test_unknown_tool_only_rules_decide(self):
        self.assertIsNone(self.decide("backend", "ReadMcpResourceTool", {"uri": "scene://live"}))
        self.rules("def check(ctx):\n    return 'no live scene' if ctx.args.get('uri') == 'scene://live' else None\n")
        self.assertEqual(self.decide("backend", "ReadMcpResourceTool", {"uri": "scene://live"}), "no live scene")
        self.assertIsNone(self.decide("backend", "ReadMcpResourceTool", {"uri": "scene://saved"}))

    def test_project_rules_write_paths_checked_against_zones(self):
        self.rules("def mcp_write_paths(tool, args):\n    return [args['path']] if 'path' in args else []\n")
        self.assertIn("`backend`", self.decide("frontend", "mcp__engine__save_asset", {"path": "Source/Server/A.cpp"}))
        self.assertIsNone(self.owner())  # отказ по зоне — без брони
        self.assertIsNone(self.decide("frontend", "mcp__engine__save_asset", {"path": "Content/UI/W.uasset"}))

    def test_project_rules_exception_denies_with_reason(self):
        self.rules("def check(tool, args, role, cfg):\n    raise RuntimeError('boom')\n")
        self.assertIn("project_rules.py", self.decide("backend", "Write", {"file_path": "server/x.py"}))
        self.rules("def check(:\n")  # синтаксическая ошибка
        self.assertIn("project_rules.py", self.decide("backend", "Write", {"file_path": "server/x.py"}))

    # --- процесс хука --------------------------------------------------------------------------------
    def run_hook(self, role, tool, args):
        env = dict(os.environ, CREW_ROOT=str(self.root), CREW_ROLE=role)
        payload = json.dumps({"tool_name": tool, "tool_input": args, "cwd": str(self.root)})
        return subprocess.run([sys.executable, str(HOOK)], input=payload, env=env, capture_output=True, text=True, timeout=20)

    def test_hook_process_denies_in_project_lang(self):
        r = self.run_hook("frontend", "Write", {"file_path": "server/x.py"})
        out = json.loads(r.stdout)["hookSpecificOutput"]
        self.assertEqual(out["permissionDecision"], "deny")
        self.assertIn("Зона `backend`", out["permissionDecisionReason"])

    def test_hook_process_allows_silently(self):
        r = self.run_hook("backend", "Write", {"file_path": "server/x.py"})
        self.assertEqual((r.returncode, r.stdout), (0, ""))


class RuleContextTest(unittest.TestCase):
    """check(ctx): контекст правила, несколько броней с откатом (editors engine и modeler)."""

    def setUp(self):
        self.root = make_root()
        self.cfg = crewlib.load_config(self.root)
        self.cfg["editors"]["modeler"] = {"mcp_prefix": "modeler", "project_path": "art", "readonly_tools": []}
        self.cfg["custom"] = {"k": "v"}

    def tearDown(self):
        drop_root(self.root)

    def decide(self, role, tool, args=None):
        payload = {"tool_name": tool, "tool_input": args or {}, "cwd": str(self.root)}
        return pretool.decide(payload, role, self.cfg, self.root, now=1000)

    def rules(self, code):
        (self.root / ".claude/crew/project_rules.py").write_text(code, encoding="utf-8")

    def owner(self, editor):
        rec = crewlib.lock_status(editor, self.cfg, self.root, now=1000)
        return rec and rec["owner"]

    def hold(self, role, editor):
        crewlib.acquire(editor, role, self.cfg, self.root, now=1000)

    BRIDGE = ("def check(ctx):\n"
              "    if ctx.tool == 'mcp__bridge__sync':\n"
              "        return ctx.acquire('engine', 'modeler')\n")

    def test_ctx_signature_gets_context(self):
        self.rules("def check(ctx):\n    return f'{ctx.role}|{ctx.tool}|{ctx.custom.get(\"k\")}'\n")
        self.assertEqual(self.decide("backend", "Write", {"file_path": "server/x.py"}), "backend|Write|v")

    def test_legacy_signature_still_works(self):
        self.rules("def check(tool, args, role, cfg):\n    return f'old {role} {tool}'\n")
        self.assertEqual(self.decide("backend", "Write", {"file_path": "server/x.py"}), "old backend Write")

    def test_optional_params_pick_by_required(self):
        self.rules("def check(ctx, extra=None):\n    return 'ctx ' + ctx.role\n")
        self.assertEqual(self.decide("backend", "Read"), "ctx backend")
        self.rules("def check(tool, args, role, cfg=None):\n    return 'legacy ' + role\n")
        self.assertEqual(self.decide("backend", "Read"), "legacy backend")

    def test_bad_signature_is_rules_error(self):
        self.rules("def check(a, b):\n    return None\n")
        self.assertIn("project_rules.py", self.decide("backend", "Write", {"file_path": "server/x.py"}))

    def test_bridge_takes_both_locks(self):
        self.rules(self.BRIDGE)
        self.assertIsNone(self.decide("backend", "mcp__bridge__sync"))
        self.assertEqual((self.owner("engine"), self.owner("modeler")), ("backend", "backend"))

    def test_bridge_rolls_back_when_second_busy(self):
        self.rules(self.BRIDGE)
        self.hold("frontend", "modeler")
        self.assertIn("frontend", self.decide("backend", "mcp__bridge__sync"))
        self.assertIsNone(self.owner("engine"))
        self.assertEqual(self.owner("modeler"), "frontend")

    def test_rollback_keeps_lock_held_before(self):
        self.rules(self.BRIDGE)
        self.hold("backend", "engine")
        self.hold("frontend", "modeler")
        self.assertIn("frontend", self.decide("backend", "mcp__bridge__sync"))
        self.assertEqual(self.owner("engine"), "backend")

    def test_rule_lock_released_when_later_check_denies(self):
        self.rules("def check(ctx):\n    return ctx.acquire('modeler')\n")
        self.assertIn("`frontend`", self.decide("backend", "Write", {"file_path": "web/a.js"}))
        self.assertIsNone(self.owner("modeler"))

    def test_readonly_tool_with_arg_takes_lock(self):
        self.rules("def check(ctx):\n"
                   "    if ctx.tool == 'mcp__engine__read_log' and ctx.args.get('clear'):\n"
                   "        return ctx.acquire('engine')\n")
        self.assertIsNone(self.decide("backend", "mcp__engine__read_log"))
        self.assertIsNone(self.owner("engine"))
        self.assertIsNone(self.decide("backend", "mcp__engine__read_log", {"clear": True}))
        self.assertEqual(self.owner("engine"), "backend")

    def test_ctx_check_write_and_normalize(self):
        ctx = crewlib.RuleContext("Read", {}, "backend", self.cfg, self.root, self.root, now=1000)
        self.assertIn("`frontend`", ctx.check_write("web/a.js"))
        self.assertIsNone(ctx.check_write("server/a.py"))
        self.assertEqual(ctx.normalize_path("C:\\Projects\\Demo\\server\\x.py"), self.root / "server/x.py")
        self.assertEqual(ctx.lang, "ru")
        self.assertIsNone(ctx.lock_status("engine"))


class PathlessEditorTest(unittest.TestCase):
    """Редактор без project_path (живёт только через MCP): файлы и оболочка его не трогают."""

    def setUp(self):
        self.root = make_root()
        self.cfg = crewlib.load_config(self.root)
        self.cfg["editors"]["modeler"] = {"mcp_prefix": "modeler"}

    def tearDown(self):
        drop_root(self.root)

    def decide(self, role, tool, args=None):
        payload = {"tool_name": tool, "tool_input": args or {}, "cwd": str(self.root)}
        return pretool.decide(payload, role, self.cfg, self.root, now=1000)

    def owner(self):
        rec = crewlib.lock_status("modeler", self.cfg, self.root, now=1000)
        return rec and rec["owner"]

    def test_editor_without_path_file_tools_ignore_it(self):
        self.assertIsNone(self.decide("backend", "Write", {"file_path": "server/x.py"}))
        self.assertIsNone(self.owner())

    def test_editor_without_path_shell_ignores_it(self):
        self.assertIsNone(self.decide("backend", "Bash", {"command": "rm -rf server/tmp"}))
        self.assertIsNone(self.owner())

    def test_editor_without_path_mcp_takes_lock(self):
        self.assertIsNone(self.decide("backend", "mcp__modeler__save"))
        self.assertEqual(self.owner(), "backend")

    def test_editor_without_path_write_paths_from_root(self):
        (self.root / ".claude/crew/project_rules.py").write_text(
            "def mcp_write_paths(tool, args):\n    return ['web/model.glb']\n", encoding="utf-8")
        self.assertIn("`frontend`", self.decide("backend", "mcp__modeler__export"))
        self.assertIsNone(self.owner())


if __name__ == "__main__":
    unittest.main()
