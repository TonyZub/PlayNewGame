"""Зоны PlayNewGame (roles.json) и запрет тяжёлых зависимостей (project_rules.py)."""
import unittest

from _util import drop_root, make_root

import crewlib
import pretool  # noqa: E402

LP = "games/lamplight-pursuit"
SC = "games/solar-cantilever"
JS = "games/jade-serpent"
HD = "games/horizon-drift"
VW = "games/vesper-ward"
AS = "games/aether-spire"


class ZonesTest(unittest.TestCase):
    def setUp(self):
        self.root = make_root()
        self.cfg = crewlib.load_config(self.root)

    def tearDown(self):
        drop_root(self.root)

    def deny(self, role, rel):
        return crewlib.check_write(role, self.root / rel, self.cfg, self.root)

    def test_owners(self):
        owners = {
            "docs/tasks/phase-1.md": "manager",
            "docs/SPEC.md": "manager",
            "CLAUDE.md": "harness",
            "AGENTS.md": "harness",
            ".claude/crew/roles/core.md": "harness",
            ".claude/office.json": "harness",
            ".agents/hooks.json": "harness",
            "packages/cartridge-core/src/png-codec.ts": "core",
            "packages/cartridge-core/src/types.ts": "core",
            "tools/build-cartridge.ts": "core",
            "package.json": "core",
            "package-lock.json": "core",
            "tsconfig.base.json": "core",
            "docs/architecture/format.md": "core",
            "packages/proc-kit/src/audio-synth.ts": "prockit",
            "packages/proc-kit/src/nav2d.ts": "prockit",
            f"{LP}/src/render/sdf-light.frag.glsl": "prockit",
            f"{SC}/src/render/shadow-map.ts": "prockit",
            f"{JS}/src/render/index.ts": "prockit",
            f"{JS}/src/render/temple.frag.glsl": "prockit",
            f"{HD}/src/render/index.ts": "prockit",
            f"{HD}/src/render/desert.frag.glsl": "prockit",
            f"{AS}/src/render/index.ts": "prockit",
            f"{AS}/src/render/bloom.frag.glsl": "prockit",
            "docs/proc/budget.md": "prockit",
            f"{LP}/src/game.ts": "lamplight",
            f"{LP}/src/ai/pursuer.ts": "lamplight",
            f"{LP}/package.json": "lamplight",
            f"{JS}/src/simulation.ts": "lamplight",
            f"{JS}/src/levels.ts": "lamplight",
            f"{JS}/package.json": "lamplight",
            f"{SC}/src/physics/cantilever.ts": "solar",
            f"{SC}/package.json": "solar",
            f"{HD}/src/physics.ts": "solar",
            f"{HD}/src/terrain.ts": "solar",
            f"{HD}/package.json": "solar",
            f"{VW}/src/index.ts": "solar",
            f"{VW}/src/render.ts": "solar",
            f"{VW}/package.json": "solar",
            f"{AS}/src/index.ts": "solar",
            f"{AS}/src/meshes.ts": "solar",
            f"{AS}/package.json": "solar",
            "packages/web-player/src/dropzone.ts": "player",
            "tests/e2e/polyglot.spec.ts": "player",
            ".github/workflows/pages.yml": "player",
            "showcase/lamplight-pursuit.png": "player",
            "README.md": "player",
            "playwright.config.ts": "player",
            "docs/qa/2026-12-23.md": "player",
        }
        roles = list(self.cfg["roles"])
        for rel, owner in owners.items():
            with self.subTest(rel=rel):
                self.assertIsNone(self.deny(owner, rel))
                for other in roles:
                    if other != owner:
                        self.assertIsNotNone(self.deny(other, rel), other)

    def test_sandbox_plans_inbox(self):
        for role in self.cfg["roles"]:
            with self.subTest(role=role):
                self.assertIsNone(self.deny(role, f"sandbox/{role}/shot.png"))
                self.assertIsNone(self.deny(role, f"docs/plans/{role}/plan.md"))
                self.assertIsNone(self.deny(role, "docs/inbox/manager/note.md"))

    def test_build_dirs_denied(self):
        self.assertIsNotNone(self.deny("core", "node_modules/three/index.js"))
        self.assertIsNotNone(self.deny("core", "dist/index.html"))
        self.assertIsNotNone(self.deny("core", "packages/cartridge-core/tsconfig.tsbuildinfo"))

    def test_nested_build_dirs_denied_by_rules(self):
        # always_denied_dirs — от корня; на любой глубине ловит project_rules.py
        for role, rel in (("lamplight", f"{LP}/dist/index.html"), ("lamplight", f"{JS}/dist/index.html"),
                          ("solar", f"{HD}/dist/index.html"), ("solar", f"{VW}/dist/index.html"),
                          ("solar", f"{AS}/dist/index.html"),
                          ("core", "packages/cartridge-core/node_modules/x.js"),
                          ("player", "packages/web-player/dist/assets/app.js")):
            with self.subTest(rel=rel):
                payload = {"toolCall": {"id": "1", "name": "write_file",
                                        "args": {"Path": str(self.root / rel), "Content": "x"}},
                           "cwd": str(self.root)}
                reason = pretool.decide(payload, role, self.cfg, self.root, now=1000)
                self.assertIsNotNone(reason)
                self.assertIn("сборочная папка", reason)
        payload = {"toolCall": {"id": "1", "name": "write_file",
                                "args": {"Path": str(self.root / f"{LP}/src/distance.ts"), "Content": "x"}},
                   "cwd": str(self.root)}
        self.assertIsNone(pretool.decide(payload, "lamplight", self.cfg, self.root, now=1000))


class ForbiddenPackagesTest(unittest.TestCase):
    def setUp(self):
        self.root = make_root()
        self.cfg = crewlib.load_config(self.root)

    def tearDown(self):
        drop_root(self.root)

    def agy(self, role, name, args):
        payload = {"toolCall": {"id": "1", "name": name, "args": args}, "cwd": str(self.root)}
        return pretool.decide(payload, role, self.cfg, self.root, now=1000)

    def claude(self, role, tool, args):
        payload = {"tool_name": tool, "tool_input": args, "cwd": str(self.root)}
        return pretool.decide(payload, role, self.cfg, self.root, now=1000)

    def test_shell_install_denied(self):
        for cmd in ("npm install three", "npm i -D @babylonjs/core@7", "cd games/solar-cantilever; npm add pixi.js",
                    "pnpm add tone", "npm.cmd install --save-exact phaser@3.80.0", "npm i -w games/x @pixi/app"):
            with self.subTest(cmd=cmd):
                reason = self.agy("lamplight", "run_command", {"CommandLine": cmd})
                self.assertIsNotNone(reason)
                self.assertIn("Запрещённая зависимость", reason)

    def test_shell_allowed(self):
        for cmd in ("npm install", "npm ci", "npm i -D vite vitest typescript @playwright/test",
                    "npm run build", "git log --oneline -5", "npx vitest run threejs-free.test.ts",
                    "npm i -D vite-plugin-singlefile toner"):
            with self.subTest(cmd=cmd):
                self.assertIsNone(self.agy("core", "run_command", {"CommandLine": cmd}))

    def test_package_json_write_denied(self):
        content = '{"name": "@png/solar", "dependencies": {"three": "^0.160.0"}}'
        reason = self.agy("solar", "write_file", {"Path": f"{SC}/package.json", "Content": content})
        self.assertIsNotNone(reason)
        self.assertIn("three", reason)
        reason = self.agy("solar", "edit_file", {"Path": f"{SC}/package.json",
                                                 "Edits": [{"Target": "{}", "Replacement": '{"@babylonjs/core": "7"}'}]})
        self.assertIsNotNone(reason)
        reason = self.agy("lamplight", "write_file", {"Path": f"{JS}/package.json",
                                                      "Content": '{"dependencies": {"pixi.js": "^8"}}'})
        self.assertIsNotNone(reason)
        reason = self.agy("solar", "write_file", {"Path": f"{HD}/package.json",
                                                  "Content": '{"dependencies": {"cannon-es": "^0.20"}}'})
        self.assertIsNotNone(reason)
        reason = self.agy("solar", "write_file", {"Path": f"{VW}/package.json",
                                                  "Content": '{"dependencies": {"three": "^0.170"}}'})
        self.assertIsNotNone(reason)
        reason = self.agy("solar", "write_file", {"Path": f"{AS}/package.json",
                                                  "Content": '{"dependencies": {"@babylonjs/core": "^7"}}'})
        self.assertIsNotNone(reason)

    def test_package_json_write_allowed(self):
        content = '{"name": "@png/solar", "devDependencies": {"vite": "^6", "vitest": "^3"}}'
        self.assertIsNone(self.agy("solar", "write_file", {"Path": f"{SC}/package.json", "Content": content}))

    def test_other_files_not_scanned(self):
        # слово three в коде или документации — не зависимость
        self.assertIsNone(self.agy("solar", "write_file", {"Path": f"{SC}/src/notes.ts",
                                                           "Content": 'const m = {"three": 3};'}))

    def test_claude_edit_denied(self):
        reason = self.claude("core", "Edit", {"file_path": str(self.root / "package.json"),
                                              "old_string": "{", "new_string": '{"dependencies": {"tone": "15"},'})
        self.assertIsNotNone(reason)


if __name__ == "__main__":
    unittest.main()
