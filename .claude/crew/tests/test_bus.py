"""Тесты шины сообщений между ролями (lib/bus.py) и stdio MCP-сервера (bin/crew-mcp)."""
import json
import os
import subprocess
import sys
import threading
import time
import unittest

from _util import CREW_DIR, drop_root, make_root

import bus

MCP = CREW_DIR / "bin/crew-mcp"


class BusTest(unittest.TestCase):
    def setUp(self):
        self.root = make_root()

    def tearDown(self):
        drop_root(self.root)

    def test_send_peek_and_consume_in_order(self):
        self.assertEqual(bus.unread_count(self.root, "backend"), 0)
        m1 = bus.send(self.root, "manager", "backend", "[TASK] #1 first")
        m2 = bus.send(self.root, "frontend", "backend", "[ASK] second")
        self.assertEqual(bus.unread_count(self.root, "backend"), 2)

        peeked = bus.read_inbox(self.root, "backend", consume=False)
        self.assertEqual([m["text"] for m in peeked], ["[TASK] #1 first", "[ASK] second"])
        self.assertEqual([m["from"] for m in peeked], ["manager", "frontend"])
        self.assertEqual(bus.unread_count(self.root, "backend"), 2)

        popped = bus.read_inbox(self.root, "backend", consume=True)
        self.assertEqual([m["id"] for m in popped], [m1["id"], m2["id"]])
        self.assertEqual(bus.unread_count(self.root, "backend"), 0)
        self.assertEqual(bus.read_inbox(self.root, "backend"), [])

    def test_wait_wakes_when_message_arrives(self):
        def delayed():
            time.sleep(0.15)
            bus.send(self.root, "manager", "backend", "[TASK] wake up")

        t = threading.Thread(target=delayed)
        t.start()
        msgs = bus.wait_for_messages(self.root, "backend", timeout=3.0, poll=0.05)
        t.join()
        self.assertEqual(len(msgs), 1)
        self.assertEqual(msgs[0]["text"], "[TASK] wake up")
        self.assertEqual(bus.unread_count(self.root, "backend"), 0)

    def test_wait_timeout_returns_empty(self):
        self.assertEqual(bus.wait_for_messages(self.root, "backend", timeout=0.1, poll=0.03), [])

    def test_concurrent_consumers_never_duplicate_message(self):
        for i in range(10):
            bus.send(self.root, "manager", "backend", f"msg-{i}")
        got = [[], []]

        def worker(idx):
            while True:
                batch = bus.read_inbox(self.root, "backend", consume=True)
                if not batch:
                    break
                got[idx].extend(m["text"] for m in batch)

        t1 = threading.Thread(target=worker, args=(0,))
        t2 = threading.Thread(target=worker, args=(1,))
        t1.start()
        t2.start()
        t1.join()
        t2.join()
        combined = got[0] + got[1]
        self.assertEqual(len(combined), 10)
        self.assertEqual(set(combined), {f"msg-{i}" for i in range(10)})

    def test_mcp_server_list_send_read(self):
        env = dict(os.environ, CREW_ROOT=str(self.root), CREW_ROLE="manager")
        requests = [
            {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2024-11-05"}},
            {"jsonrpc": "2.0", "method": "notifications/initialized"},
            {"jsonrpc": "2.0", "id": 2, "method": "tools/list"},
            {"jsonrpc": "2.0", "id": 3, "method": "tools/call",
             "params": {"name": "list_roles", "arguments": {}}},
            {"jsonrpc": "2.0", "id": 4, "method": "tools/call",
             "params": {"name": "send_message", "arguments": {"to": "backend", "message": "[TASK] #5 hi"}}},
            {"jsonrpc": "2.0", "id": 5, "method": "tools/call",
             "params": {"name": "send_message", "arguments": {"to": "ghost", "message": "oops"}}},
        ]
        r = subprocess.run(
            [sys.executable, str(MCP)],
            input="\n".join(json.dumps(x) for x in requests) + "\n",
            env=env, capture_output=True, text=True, timeout=15,
        )
        self.assertEqual(r.returncode, 0, r.stderr)
        resps = {obj["id"]: obj for obj in (json.loads(line) for line in r.stdout.splitlines() if line.strip())}
        tools = {t["name"] for t in resps[2]["result"]["tools"]}
        self.assertEqual(tools, {"list_roles", "send_message", "read_inbox"})
        self.assertIn("backend", resps[3]["result"]["content"][0]["text"])
        self.assertFalse(resps[4]["result"].get("isError"))
        self.assertTrue(resps[5]["result"].get("isError"))

        # backend читает через MCP
        env_b = dict(os.environ, CREW_ROOT=str(self.root), CREW_ROLE="backend")
        r2 = subprocess.run(
            [sys.executable, str(MCP)],
            input=json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/call",
                              "params": {"name": "read_inbox", "arguments": {}}}) + "\n",
            env=env_b, capture_output=True, text=True, timeout=15,
        )
        self.assertEqual(r2.returncode, 0, r2.stderr)
        text = json.loads(r2.stdout.strip())["result"]["content"][0]["text"]
        self.assertIn("[TASK] #5 hi", text)
        self.assertIn("manager", text)
        self.assertEqual(bus.unread_count(self.root, "backend"), 0)

    def test_pane_ready_for_wake_states(self):
        rule = "\x1b[0;90m" + ("─" * 40) + "\x1b[0m"
        fresh = "\n".join([
            "Antigravity CLI 1.6.1",
            rule,
            "\x1b[0;94m> \x1b[0;90mAuto mode: edits & safe commands auto-approved (shift+tab to cycle)\x1b[0m",
            rule,
            "\x1b[0;90m? for shortcuts    \x1b[0;33mauto\x1b[0;2m · Gemini Neon · xhigh\x1b[0m",
            "",
            "",
        ])
        self.assertEqual(bus.pane_ready_for_wake(fresh, "agy"), "ready")

        wrapped_placeholder = "\n".join([
            rule,
            "\x1b[0;94m> \x1b[0;90mAuto mode: edits & safe commands\x1b[0m",
            "\x1b[0;90mauto-approved (shift+tab to cycle)\x1b[0m",
            rule,
            "? for shortcuts    auto",
        ])
        self.assertEqual(bus.pane_ready_for_wake(wrapped_placeholder, "agy"), "ready")

        idle_empty = "\n".join([
            "Previous reply.",
            rule,
            "\x1b[0;94m>\x1b[0m",
            rule,
            "? for shortcuts    auto · Gemini Neon · medium",
        ])
        self.assertEqual(bus.pane_ready_for_wake(idle_empty, "agy"), "ready")

        busy = "\n".join([
            "Working...",
            rule,
            ">",
            rule,
            "esc to cancel      auto · Gemini Neon · xhigh",
        ])
        self.assertEqual(bus.pane_ready_for_wake(busy, "agy"), "busy")

        typing = "\n".join([
            rule,
            "\x1b[0;94m> \x1b[0mПривет, посмотри баг",
            rule,
            "? for shortcuts    auto · Gemini Neon · medium",
        ])
        self.assertEqual(bus.pane_ready_for_wake(typing, "agy"), "typing")

        trust_dialog = "\n".join([
            "Do you trust the files in this folder?",
            "1. Yes, trust this folder",
            "2. No, exit",
        ])
        self.assertEqual(bus.pane_ready_for_wake(trust_dialog, "agy"), "not_ready")

    def test_wake_role_idle_dedup_busy_typing_and_settle(self):
        rule = "─" * 40
        screen_ready = f"{rule}\n>\n{rule}\n? for shortcuts\n"
        screen_busy = f"{rule}\n>\n{rule}\nesc to cancel\n"
        screen_typing = f"{rule}\n> draft prompt\n{rule}\n? for shortcuts\n"
        screen_trust = "Trust this folder?\n[Y/n]\n"

        bus.record_pane(self.root, "backend", "psmux", "%7", session="dc")
        bus.send(self.root, "manager", "backend", "[ASK] hello")

        sent_cmds = []
        now = [1000.0]

        def runner_for(screens):
            idx = [0]
            def run(cmd):
                sent_cmds.append(cmd)
                if "capture-pane" in cmd:
                    s = screens[min(idx[0], len(screens) - 1)]
                    idx[0] += 1
                    return 0, s
                return 0, ""
            return run

        # 1. Fresh idle pane -> wakes and records waking state
        st = bus.wake_role(self.root, "backend", cli="agy", _runner=runner_for([screen_ready]),
                           _sleep=lambda _: None, _now=lambda: now[0])
        self.assertEqual(st, "woken")
        self.assertTrue(any("send-keys" in c and bus.WAKE_PROMPT in c for c in sent_cmds))
        self.assertTrue(any("send-keys" in c and "Enter" in c for c in sent_cmds))
        self.assertEqual(bus.get_activity(self.root, "backend")["state"], "waking")

        # 2. Second message within WAKING_COOLDOWN -> deduplicated (no send-keys)
        sent_cmds.clear()
        now[0] += 2.0
        st2 = bus.wake_role(self.root, "backend", cli="agy", _runner=runner_for([screen_ready]),
                            _sleep=lambda _: None, _now=lambda: now[0])
        self.assertEqual(st2, "waking")
        self.assertEqual(sent_cmds, [])

        # 3. After cooldown expires -> retries wake if still unread and idle
        now[0] += bus.WAKING_COOLDOWN + 1.0
        st3 = bus.wake_role(self.root, "backend", cli="agy", _runner=runner_for([screen_ready]),
                            _sleep=lambda _: None, _now=lambda: now[0])
        self.assertEqual(st3, "woken")

        # 4. Active busy role -> skipped without send-keys
        sent_cmds.clear()
        bus.set_activity(self.root, "backend", "busy", ts=now[0])
        st4 = bus.wake_role(self.root, "backend", cli="agy", _runner=runner_for([screen_busy]),
                            _sleep=lambda _: None, _now=lambda: now[0])
        self.assertEqual(st4, "busy")
        self.assertEqual(sent_cmds, [])

        # 5. Long turn (busy ts > BUSY_STALE_SECONDS) still showing esc to cancel -> stays busy
        now[0] += 30.0
        st5 = bus.wake_role(self.root, "backend", cli="agy", _runner=runner_for([screen_busy]),
                            _sleep=lambda _: None, _now=lambda: now[0])
        self.assertEqual(st5, "busy")
        self.assertFalse(any("send-keys" in c for c in sent_cmds))

        # 6. Stale busy after crash/Ctrl+C where pane is now idle -> wakes
        sent_cmds.clear()
        st6 = bus.wake_role(self.root, "backend", cli="agy", _runner=runner_for([screen_ready]),
                            _sleep=lambda _: None, _now=lambda: now[0])
        self.assertEqual(st6, "woken")

        # 7. Stop-hook settle race: activity=idle, first capture still busy, second ready -> wakes
        sent_cmds.clear()
        bus.set_activity(self.root, "backend", "idle", ts=now[0])
        def advance_sleep(dt):
            now[0] += dt
        st7 = bus.wake_role(self.root, "backend", cli="agy", _runner=runner_for([screen_busy, screen_ready]),
                            _sleep=advance_sleep, _now=lambda: now[0])
        self.assertEqual(st7, "woken")

        # 8. User typing or trust dialog -> never sends keys
        bus.set_activity(self.root, "backend", "idle", ts=now[0])
        for screen, expected in ((screen_typing, "typing"), (screen_trust, "not_ready")):
            sent_cmds.clear()
            st_skip = bus.wake_role(self.root, "backend", cli="agy", _runner=runner_for([screen]),
                                    _sleep=lambda _: None, _now=lambda: now[0])
            self.assertEqual(st_skip, expected)
            self.assertFalse(any("send-keys" in c for c in sent_cmds))

        # 9. Active crew wait waiter -> respects waiter, no send-keys
        sent_cmds.clear()
        waiter_file = self.root / ".claude/crew/state/bus/backend/.waiter.999999"
        waiter_file.write_text("999999\n", encoding="utf-8")
        st9 = bus.wake_role(self.root, "backend", cli="agy", _runner=runner_for([screen_ready]),
                            _sleep=advance_sleep, _now=lambda: now[0], _alive=lambda pid: pid == 999999)
        self.assertEqual(st9, "waiting")
        self.assertEqual(sent_cmds, [])

        # 10. Dead waiter cleaned up and falls through to waking
        st10 = bus.wake_role(self.root, "backend", cli="agy", _runner=runner_for([screen_ready]),
                             _sleep=lambda _: None, _now=lambda: now[0], _alive=lambda pid: False)
        self.assertEqual(st10, "woken")
        self.assertFalse(waiter_file.exists())

        # 11. Fallback pane resolution via list-panes when pane.json absent
        bus.clear_pane(self.root, "backend")
        bus.set_activity(self.root, "backend", "idle", ts=now[0])
        def fallback_runner(cmd):
            if "list-panes" in cmd:
                return 0, "manager\t%1\nbackend\t%9\n"
            if "capture-pane" in cmd:
                return 0, screen_ready
            return 0, ""
        st11 = bus.wake_role(self.root, "backend", cli="agy", local={"mux": "psmux"}, cfg={"session": "dc"},
                             _runner=fallback_runner, _sleep=lambda _: None, _now=lambda: now[0])
        self.assertEqual(st11, "woken")

        # 12. Claude CLI skipped
        self.assertEqual(bus.wake_role(self.root, "backend", cli="claude"), "skipped")


if __name__ == "__main__":
    unittest.main()
