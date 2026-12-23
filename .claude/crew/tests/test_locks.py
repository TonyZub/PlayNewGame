import json
import multiprocessing
import unittest

from _util import drop_root, make_root

import crewlib


def _race(root_str, role, barrier, out):
    from pathlib import Path
    root = Path(root_str)
    cfg = crewlib.load_config(root)
    barrier.wait()
    out.put((role, crewlib.acquire("engine", role, cfg, root, now=1000)))


class LocksTest(unittest.TestCase):
    def setUp(self):
        self.root = make_root()
        self.cfg = crewlib.load_config(self.root)

    def tearDown(self):
        drop_root(self.root)

    def acq(self, role, now, res="engine"):
        return crewlib.acquire(res, role, self.cfg, self.root, now=now)

    def owner(self, now, res="engine"):
        st = crewlib.lock_status(res, self.cfg, self.root, now=now)
        return st and st["owner"]

    def test_acquire_free(self):
        self.assertIsNone(self.acq("frontend", 1000))
        self.assertEqual(self.owner(1000), "frontend")

    def test_busy_returns_holder(self):
        self.acq("frontend", 1000)
        self.assertEqual(self.acq("backend", 1100)["owner"], "frontend")

    def test_renew_extends(self):
        self.acq("frontend", 1000)
        self.assertIsNone(self.acq("frontend", 1500))
        self.assertEqual(self.acq("backend", 2000)["owner"], "frontend")

    def test_ttl_boundary(self):
        self.acq("frontend", 1000)
        self.assertEqual(self.acq("backend", 1599)["owner"], "frontend")
        self.assertIsNone(self.acq("backend", 1600))
        self.assertEqual(self.owner(1600), "backend")

    def test_corrupt_lock_is_free(self):
        lock = self.root / ".claude/crew/locks/engine.json"
        lock.parent.mkdir(parents=True, exist_ok=True)
        for junk in ("", "{", '{"owner": "x"}', '{"owner": "x", "acquired_at": 1, "renewed_at": "x"}', "[]"):
            with self.subTest(junk=junk):
                lock.write_text(junk)
                self.assertIsNone(self.acq("frontend", 1000))

    def test_concurrent_acquire_single_winner(self):
        roles = ["manager", "architec", "design", "backend", "frontend", "sound", "multiplayer", "tester"]
        barrier = multiprocessing.Barrier(len(roles))
        out = multiprocessing.Queue()
        procs = [multiprocessing.Process(target=_race, args=(str(self.root), r, barrier, out)) for r in roles]
        for p in procs:
            p.start()
        results = [out.get(timeout=20) for _ in roles]
        for p in procs:
            p.join()
        winners = [r for r, res in results if res is None]
        self.assertEqual(len(winners), 1)
        data = json.loads((self.root / ".claude/crew/locks/engine.json").read_text())
        self.assertEqual(data["owner"], winners[0])

    def test_stale_lock_recovered(self):
        import os
        import time
        lockdir = self.root / ".claude/crew/locks/engine.lockdir"
        lockdir.mkdir(parents=True)
        old = time.time() - 60
        os.utime(lockdir, (old, old))
        t0 = time.monotonic()
        self.assertIsNone(self.acq("frontend", 1000))
        self.assertLess(time.monotonic() - t0, 2)

    def test_no_fcntl_import(self):
        from _util import CREW_DIR
        self.assertNotIn("fcntl", (CREW_DIR / "lib/crewlib.py").read_text(encoding="utf-8"))

    def test_status_waits_for_lock(self):
        import threading
        import time
        lockdir = self.root / ".claude/crew/locks/engine.lockdir"
        lockdir.mkdir(parents=True)  # свежий замок держит «другой процесс»
        done = threading.Event()
        threading.Thread(target=lambda: (self.owner(1000), done.set()), daemon=True).start()
        self.assertFalse(done.wait(0.3))
        lockdir.rmdir()
        self.assertTrue(done.wait(2))

    def test_replace_retried_on_permission_error(self):
        # Windows: антивирус или индексатор держит файл — os.replace временно падает
        import os
        from unittest import mock
        real, calls = os.replace, {"n": 0}

        def flaky(src, dst):
            calls["n"] += 1
            if calls["n"] <= 2:
                raise PermissionError("busy")
            return real(src, dst)
        with mock.patch("os.replace", flaky):
            self.assertIsNone(self.acq("frontend", 1000))
        self.assertEqual(self.owner(1000), "frontend")

    def test_release_rules(self):
        self.acq("frontend", 1000)
        msg = crewlib.release("engine", "backend", self.root)
        self.assertIn("frontend", msg)
        self.assertEqual(self.owner(1000), "frontend")
        crewlib.release("engine", "frontend", self.root)
        self.assertIsNone(self.owner(1000))
        for role in (None, "manager"):
            with self.subTest(role=role):
                self.acq("frontend", 1000)
                crewlib.release("engine", role, self.root)
                self.assertIsNone(self.owner(1000))

    def test_force_flag_does_not_help_other_roles(self):
        self.acq("frontend", 1000)
        crewlib.release("engine", "backend", self.root)
        self.assertEqual(self.owner(1000), "frontend")


class PowersTest(unittest.TestCase):
    def setUp(self):
        self.root = make_root()
        self.cfg = crewlib.load_config(self.root)

    def tearDown(self):
        drop_root(self.root)

    def test_default_powers_by_name(self):
        self.assertEqual(crewlib.powers("manager", self.cfg), {"release_any_lock"})
        self.assertEqual(crewlib.powers("harness", self.cfg), {"auto_memory"})
        self.assertEqual(crewlib.powers("backend", self.cfg), set())

    def test_explicit_powers_replace_defaults(self):
        cfg = json.loads(json.dumps(self.cfg))
        cfg["roles"]["core"] = {"zones": ["core"], "mcp": [], "prompt": [], "powers": ["release_any_lock"]}
        cfg["roles"]["manager"]["powers"] = []
        self.assertEqual(crewlib.roles_with("release_any_lock", cfg), ["core"])
        crewlib.acquire("engine", "frontend", cfg, self.root, now=1000)
        self.assertIn("frontend", crewlib.release("engine", "manager", self.root, cfg=cfg))
        self.assertEqual(crewlib.lock_status("engine", cfg, self.root, now=1000)["owner"], "frontend")
        crewlib.release("engine", "core", self.root, cfg=cfg)
        self.assertIsNone(crewlib.lock_status("engine", cfg, self.root, now=1000))

    def test_addressee_names_roles_or_user(self):
        self.assertEqual(crewlib.addressee("auto_memory", self.cfg), "`harness`")
        cfg = json.loads(json.dumps(self.cfg))
        cfg["roles"]["harness"]["powers"] = []
        self.assertEqual(crewlib.addressee("auto_memory", cfg), "пользователь")


if __name__ == "__main__":
    unittest.main()
