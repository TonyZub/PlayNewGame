import json
import os
import subprocess
import sys
import unittest

from _util import CREW_DIR, drop_root, make_root, write_local

import board

CREW = CREW_DIR / "bin/crew"
CFG = {"owner": "me", "project": 4, "repo": "me/Game"}
FIELDS = {"fields": [
    {"id": "F_status", "name": "Status", "options": [{"id": f"o_{s}", "name": s} for s in
                                                     ("Backlog", "Ready", "In progress", "In review", "Done")]},
    {"id": "F_role", "name": "Role", "options": [{"id": f"r_{r}", "name": r} for r in ("core", "ui", "ability")]},
]}


def item(n, status, assignees=(), role=None):
    d = {"id": f"PVTI_{n}", "status": status, "title": f"task {n}", "assignees": list(assignees),
         "content": {"number": n, "repository": "me/Game", "type": "Issue", "url": f"https://x/{n}"}}
    if role:
        d["role"] = role
    return d


class FakeGh:
    """gh с состоянием: назначения меняются через issue edit, история назначений — для разбора гонки."""

    def __init__(self, items, timeline=None):
        self.items, self.calls = items, []
        self.timeline = timeline or {}  # номер -> [(login, iso-время)]
        self.hidden = {}  # номер -> сколько поисков элемент ещё не виден

    def find(self, n):
        return next(i for i in self.items if i["content"]["number"] == n)

    def __call__(self, args):
        self.calls.append(args)
        if args[:2] == ["project", "item-list"]:
            seen = [i for i in self.items if self.hidden.get(i["content"]["number"], 0) <= 0]
            for n in self.hidden:
                self.hidden[n] -= 1
            return json.dumps({"items": seen, "totalCount": len(seen)})
        if args[:2] == ["project", "field-list"]:
            return json.dumps(FIELDS)
        if args[:2] == ["project", "view"]:
            return json.dumps({"id": "PVT_1"})
        if args[:2] == ["issue", "edit"]:
            it = self.find(int(args[2]))
            if "--add-assignee" in args:
                login = args[args.index("--add-assignee") + 1]
                it["assignees"].append(login)
                self.timeline.setdefault(int(args[2]), []).append((login, "2026-10-27T12:00:05Z"))
            if "--remove-assignee" in args:
                it["assignees"].remove(args[args.index("--remove-assignee") + 1])
            return ""
        if args[:2] == ["issue", "create"]:
            who = [args[i + 1] for i, a in enumerate(args) if a == "--assignee"]
            self.items.append(item(9, "Backlog", who))  # автоматизация доски ставит Backlog
            return "https://github.com/me/Game/issues/9\n"
        if args[:2] == ["project", "item-add"]:
            return json.dumps({"id": "PVTI_9"})
        if args[:2] == ["project", "item-edit"]:
            it = next(i for i in self.items if i["id"] == args[args.index("--id") + 1])
            fid, opt = args[args.index("--field-id") + 1], args[args.index("--single-select-option-id") + 1]
            name = next(o["name"] for f in FIELDS["fields"] if f["id"] == fid for o in f["options"] if o["id"] == opt)
            it["status" if fid == "F_status" else "role"] = name
            return ""
        if args[:2] == ["issue", "list"]:
            return json.dumps([{"number": i["content"]["number"], "updatedAt": "2026-10-27T10:00:00Z"} for i in self.items])
        if args[:2] == ["issue", "view"]:
            return json.dumps({"id": f"I_{args[2]}"})
        if args[:2] == ["api", "graphql"] and any("projectItems" in a for a in args):
            n = int(next(a for a in args if a.startswith("n=")).split("=")[1])
            it = next((i for i in self.items if i["content"]["number"] == n), None)
            if it is None or self.hidden.get(n, 0) > 0:  # доска ещё не показывает элемент
                self.hidden[n] = self.hidden.get(n, 0) - 1
                return json.dumps({"data": {"repository": {"issue": None if it is None else {
                    "number": n, "url": it["content"]["url"], "assignees": {"nodes": []},
                    "projectItems": {"nodes": []}}}}})
            val = lambda k: {"name": it[k]} if it.get(k) else None  # noqa: E731
            node = {"id": it["id"], "project": {"number": 4, "owner": {"login": "me"}},
                    "status": val("status"), "role": val("role")}
            other = {"id": "PVTI_other", "project": {"number": 7, "owner": {"login": "me"}}, "status": {"name": "Done"}}
            return json.dumps({"data": {"repository": {"issue": {
                "number": n, "url": it["content"]["url"], "assignees": {"nodes": [{"login": l} for l in it["assignees"]]},
                "projectItems": {"nodes": [other, node]}}}}})
        if args[:2] == ["api", "graphql"] and any("timelineItems" in a for a in args):
            n = int(next(a for a in args if a.startswith("n=")).split("=")[1])
            nodes = [{"createdAt": t, "assignee": {"login": l}} for l, t in self.timeline.get(n, [])]
            return json.dumps({"data": {"repository": {"issue": {"timelineItems": {"nodes": nodes}}}}})
        return "{}"

    def edits(self):
        return [(c[c.index("--id") + 1], c[c.index("--field-id") + 1], c[c.index("--single-select-option-id") + 1])
                for c in self.calls if c[:2] == ["project", "item-edit"]]


import tempfile  # noqa: E402

BODY = tempfile.NamedTemporaryFile("w", suffix=".md", delete=False, encoding="utf-8")
BODY.write("цель, источник, критерий готовности\n")
BODY.close()


def B(gh):
    b = board.Board(CFG, gh)
    b.claim_settle_seconds = 0
    return b


class BoardTest(unittest.TestCase):
    def test_ready_mine_and_free_only(self):
        gh = FakeGh([item(1, "Ready", ["me"]), item(2, "Ready", ["other"]), item(3, "Backlog"), item(4, "Ready")])
        b = B(gh)
        self.assertEqual([i["content"]["number"] for i in b.ready_mine("me")], [1])
        self.assertEqual([i["content"]["number"] for i in b.ready_free()], [4])

    def test_take_free_claims_then_starts(self):
        gh = FakeGh([item(4, "Ready")])
        B(gh).take(4, "ui", "me")
        self.assertEqual(gh.find(4)["assignees"], ["me"])
        self.assertIn(("PVTI_4", "F_role", "r_ui"), gh.edits())
        self.assertIn(("PVTI_4", "F_status", "o_In progress"), gh.edits())

    def test_take_assigned_to_me(self):
        gh = FakeGh([item(1, "Ready", ["me"])])
        B(gh).take(1, "ui", "me")
        self.assertFalse(any(c[:2] == ["issue", "edit"] for c in gh.calls))
        self.assertIn(("PVTI_1", "F_status", "o_In progress"), gh.edits())

    def test_take_refuses_other_developer(self):
        gh = FakeGh([item(2, "Ready", ["other"])])
        with self.assertRaises(board.BoardError) as e:
            B(gh).take(2, "ui", "me")
        self.assertIn("other", str(e.exception))
        self.assertEqual(gh.edits(), [])

    def test_take_race_lost_backs_off(self):
        # другой разработчик назначился на секунду раньше
        gh = FakeGh([item(4, "Ready", ["other"])], timeline={4: [("other", "2026-10-27T12:00:04Z")]})
        gh.find(4)["assignees"] = []  # на момент чтения задача свободна
        real = gh.__call__

        def racing(args):
            out = real(args)
            if args[:2] == ["issue", "edit"] and "--add-assignee" in args and "other" not in gh.find(4)["assignees"]:
                gh.find(4)["assignees"].insert(0, "other")
            return out
        b = board.Board(CFG, racing)
        b.claim_settle_seconds = 0
        with self.assertRaises(board.BoardError) as e:
            b.take(4, "ui", "me")
        self.assertIn("other", str(e.exception))
        self.assertEqual(gh.find(4)["assignees"], ["other"])
        self.assertEqual(gh.edits(), [])

    def test_take_refuses_not_ready(self):
        gh = FakeGh([item(1, "Backlog", ["me"])])
        with self.assertRaises(board.BoardError):
            B(gh).take(1, "ui", "me")

    def test_move_only_mine_and_allowed_statuses(self):
        gh = FakeGh([item(1, "In progress", ["me"]), item(2, "In progress", ["other"])])
        b = B(gh)
        b.move(1, "In review", "me")
        with self.assertRaises(board.BoardError):
            b.move(2, "In review", "me")
        with self.assertRaises(board.BoardError):
            b.move(1, "Done", "me")

    def test_ready_from_backlog_with_power(self):
        """Право set_ready: из Backlog в Ready — свою или ничью; своего назначает уже take."""
        gh = FakeGh([item(1, "Backlog"), item(2, "Backlog", ["me"]), item(3, "Backlog", ["other"]),
                     item(4, "In progress", ["me"])])
        b = B(gh)
        b.move(1, "Ready", "me", may_ready=True)
        b.move(2, "Ready", "Me", may_ready=True)
        self.assertEqual([gh.find(n)["status"] for n in (1, 2)], ["Ready", "Ready"])
        self.assertEqual(gh.find(1)["assignees"], [])
        for n in (3, 4):
            with self.subTest(n=n), self.assertRaises(board.BoardError):
                b.move(n, "Ready", "me", may_ready=True)
        self.assertEqual([gh.find(n)["status"] for n in (3, 4)], ["Backlog", "In progress"])

    def test_done_from_review_with_power(self):
        """Право set_done: только In review → Done и только своего разработчика."""
        gh = FakeGh([item(1, "In review", ["me"]), item(2, "In progress", ["me"]), item(3, "In review", ["other"]),
                     item(4, "Backlog")])
        b = B(gh)
        b.move(1, "Done", "Me", may_done=True)
        self.assertEqual(gh.find(1)["status"], "Done")
        for n in (2, 3, 4):
            with self.subTest(n=n), self.assertRaises(board.BoardError):
                b.move(n, "Done", "me", may_done=True)
        with self.assertRaises(board.BoardError):
            b.move(4, "Ready", "me", may_done=True)
        self.assertEqual([gh.find(n)["status"] for n in (2, 3, 4)], ["In progress", "In review", "Backlog"])

    def test_ready_needs_power_and_done_stays_with_user(self):
        gh = FakeGh([item(1, "Backlog"), item(2, "In review", ["me"])])
        with self.assertRaises(board.BoardError):
            B(gh).move(1, "Ready", "me")
        with self.assertRaises(board.BoardError):
            B(gh).move(2, "Done", "me", may_ready=True)
        self.assertEqual([gh.find(n)["status"] for n in (1, 2)], ["Backlog", "In review"])

    def test_sub_issue_inherits_assignees_and_links_parent(self):
        gh = FakeGh([item(1, "In progress", ["me"], "core")])
        n = B(gh).new_issue("sub", BODY.name, role="ui", parent=1, me="me")
        self.assertEqual(n, 9)
        create = next(c for c in gh.calls if c[:2] == ["issue", "create"])
        self.assertIn("me", create[create.index("--assignee") + 1:create.index("--assignee") + 2])
        self.assertEqual(gh.find(9)["status"], "Ready")
        self.assertEqual(gh.find(9)["role"], "ui")
        gql = [c for c in gh.calls if c[:2] == ["api", "graphql"] and any("addSubIssue" in a for a in c)]
        self.assertTrue(gql)
        self.assertIn("issueId=I_1", gql[0])
        self.assertIn("subIssueId=I_9", gql[0])

    def test_sub_issue_already_added_by_board_automation(self):
        gh = FakeGh([item(1, "In progress", ["me"], "core")])
        plain = gh.__call__

        def automation_won(args):
            if args[:2] == ["project", "item-add"]:
                gh.calls.append(args)
                raise board.BoardError("gh project item-add: Content already exists in this project")
            return plain(args)
        n = B(automation_won).new_issue("sub", BODY.name, role="ui", parent=1, me="me")
        self.assertEqual(n, 9)
        self.assertEqual(gh.find(9)["status"], "Ready")
        self.assertEqual(gh.find(9)["role"], "ui")
        self.assertTrue([c for c in gh.calls if c[:2] == ["api", "graphql"] and any("addSubIssue" in a for a in c)])

    def test_already_added_item_visible_after_a_pause(self):
        gh = FakeGh([item(1, "In progress", ["me"], "core")])
        gh.hidden[9] = 2
        plain = gh.__call__

        def automation_won(args):
            if args[:2] == ["project", "item-add"]:
                raise board.BoardError("gh project item-add: Content already exists in this project")
            return plain(args)
        B(automation_won).new_issue("sub", BODY.name, role="ui", parent=1, me="me")
        self.assertEqual((gh.find(9)["status"], gh.find(9)["role"]), ("Ready", "ui"))

    def test_single_task_ops_do_not_list_whole_board(self):
        """Лимит GraphQL общий на всех ролей: take/move/new ищут элемент по номеру issue, а не листают доску."""
        gh = FakeGh([item(1, "Ready", ["me"]), item(2, "In progress", ["me"], "core"), item(3, "Ready")])
        b = B(gh)
        b.take(1, "ui", "me")
        b.take(3, "ui", "me")
        b.move(2, "In review", "me")
        b.new_issue("sub", BODY.name, role="ui", parent=2, me="me")
        self.assertFalse([c for c in gh.calls if c[:2] == ["project", "item-list"]])
        self.assertEqual(gh.find(3)["assignees"], ["me"])
        self.assertEqual(gh.find(9)["status"], "Ready")

    def test_top_level_issue_backlog_unassigned(self):
        gh = FakeGh([])
        B(gh).new_issue("epic", BODY.name, role="core", me="me")
        create = next(c for c in gh.calls if c[:2] == ["issue", "create"])
        self.assertNotIn("--assignee", create)
        self.assertEqual(gh.find(9)["status"], "Backlog")

    def test_foreign_parent_refused(self):
        gh = FakeGh([item(1, "In progress", ["other"])])
        with self.assertRaises(board.BoardError):
            B(gh).new_issue("sub", BODY.name, role="ui", parent=1, me="me")
        self.assertFalse(any(c[:2] == ["issue", "create"] for c in gh.calls))

    def test_move_only_between_work_statuses(self):
        gh = FakeGh([item(1, "Backlog", ["me"]), item(2, "Done", ["me"])])
        for n in (1, 2):
            with self.subTest(n=n), self.assertRaises(board.BoardError):
                B(gh).move(n, "In progress", "me")

    def test_several_assignees_refused(self):
        gh = FakeGh([item(1, "Ready", ["me", "other"])])
        with self.assertRaises(board.BoardError):
            B(gh).take(1, "ui", "me")

    def test_logins_case_insensitive(self):
        gh = FakeGh([item(1, "Ready", ["Me"])])
        B(gh).take(1, "ui", "me")
        self.assertIn(("PVTI_1", "F_status", "o_In progress"), gh.edits())

    def test_new_issue_unknown_role_refused_before_create(self):
        """Иначе issue уже на доске, но без статуса: `move` его не сдвинет."""
        gh = FakeGh([item(1, "In progress", ["me"])])
        with self.assertRaises(board.BoardError) as e:
            B(gh).new_issue("art", BODY.name, role="art", me="me")
        self.assertIn("art", str(e.exception))
        self.assertFalse(any(c[:2] == ["issue", "create"] for c in gh.calls))

    def test_new_issue_body_scanned(self):
        import tempfile
        gh = FakeGh([item(1, "In progress", ["me"])])
        with tempfile.NamedTemporaryFile("w", suffix=".md", delete=False, encoding="utf-8") as f:
            f.write("лог: https://ivan:Qw3rty9@proxy.example\n")  # crew-allow-secret
        self.addCleanup(os.unlink, f.name)
        with self.assertRaises(board.BoardError):
            B(gh).new_issue("баг", f.name, role="ui", parent=1, me="me")
        self.assertFalse(any(c[:2] == ["issue", "create"] for c in gh.calls))

    def test_mine_lists_in_progress_and_review(self):
        gh = FakeGh([item(1, "In progress", ["me"], "ui"), item(2, "In review", ["me"]), item(3, "In progress", ["other"]),
                     item(4, "Ready", ["me"])])
        mine = B(gh).mine("me")
        self.assertEqual([i["content"]["number"] for i in mine], [1, 2])
        self.assertEqual(mine[0]["updatedAt"], "2026-10-27T10:00:00Z")

    def test_truncated_listing_is_an_error(self):
        gh = FakeGh([item(1, "Ready")])
        real = gh.__call__

        def big(args):
            out = real(args)
            if args[:2] == ["project", "item-list"]:
                d = json.loads(out)
                d["totalCount"] = 5000
                return json.dumps(d)
            return out
        with self.assertRaises(board.BoardError):
            B(big).ready_free()

    def test_comment_scanned_for_secrets(self):
        import tempfile
        gh = FakeGh([item(1, "In progress", ["me"])])
        with tempfile.NamedTemporaryFile("w", suffix=".md", delete=False, encoding="utf-8") as f:
            f.write("лог: https://ivan:Qw3rty9@proxy.example\n")  # crew-allow-secret
        self.addCleanup(os.unlink, f.name)
        with self.assertRaises(board.BoardError):
            B(gh).comment(1, f.name)
        self.assertFalse(any(c[:2] == ["issue", "comment"] for c in gh.calls))
        with open(f.name, "w", encoding="utf-8") as g:
            g.write("сделано: префаб в Sandbox/ui\n")
        B(gh).comment(1, f.name)
        self.assertTrue(any(c[:2] == ["issue", "comment"] for c in gh.calls))


class BoardCliTest(unittest.TestCase):
    def setUp(self):
        self.root = make_root()

    def tearDown(self):
        drop_root(self.root)

    def run_cli(self, *args, **extra_env):
        env = dict(os.environ, CREW_ROOT=str(self.root), **extra_env)
        r = subprocess.run([sys.executable, str(CREW), *args], env=env, capture_output=True, timeout=20)
        r.stdout, r.stderr = r.stdout.decode("utf-8"), r.stderr.decode("utf-8")
        return r

    def test_board_needs_github_login(self):
        write_local(self.root, {"python": sys.executable, "mux": "none", "mcp": {}, "roles": []})
        (self.root / ".claude/crew/board.json").write_text(json.dumps(CFG))
        r = self.run_cli("board", "ready")
        self.assertEqual(r.returncode, 2)
        self.assertIn("github", r.stderr)

    def test_board_needs_board_json(self):
        write_local(self.root, {"python": sys.executable, "mux": "none", "mcp": {}, "roles": [], "github": "me"})
        r = self.run_cli("board", "ready")
        self.assertEqual(r.returncode, 2)
        self.assertIn("board.json", r.stderr)

    def test_board_parent_without_number(self):
        write_local(self.root, {"python": sys.executable, "mux": "none", "mcp": {}, "roles": [], "github": "me"})
        (self.root / ".claude/crew/board.json").write_text(json.dumps(CFG))
        r = self.run_cli("board", "new", "ui", "t", "/tmp/x.md", "--parent")
        self.assertEqual(r.returncode, 2)
        self.assertNotIn("Traceback", r.stderr)

    def test_board_bad_number_message(self):
        write_local(self.root, {"python": sys.executable, "mux": "none", "mcp": {}, "roles": [], "github": "me"})
        (self.root / ".claude/crew/board.json").write_text(json.dumps(CFG))
        r = self.run_cli("board", "take", "abc", "ui")
        self.assertEqual(r.returncode, 2)
        self.assertNotIn("Traceback", r.stderr)

    @unittest.skipUnless(os.name == "posix", "заглушка gh — shell-скрипт")
    def test_move_ready_power_comes_from_crew_role(self):
        """crew board move <N> Ready: право set_ready берётся у роли из CREW_ROLE (с правом команда доходит до gh)."""
        roles = self.root / ".claude/crew/roles.json"
        cfg = json.loads(roles.read_text(encoding="utf-8"))
        cfg["roles"]["manager"]["powers"] = ["set_ready"]
        roles.write_text(json.dumps(cfg), encoding="utf-8")
        write_local(self.root, {"python": sys.executable, "mux": "none", "mcp": {}, "roles": [], "github": "me"})
        (self.root / ".claude/crew/board.json").write_text(json.dumps(CFG))
        stub = self.root / "stub"
        stub.mkdir()
        (stub / "gh").write_text("#!/bin/sh\necho gh-stub >&2\nexit 1\n")
        (stub / "gh").chmod(0o755)
        path = f"{stub}{os.pathsep}{os.environ.get('PATH', '')}"
        with_power = self.run_cli("board", "move", "5", "Ready", CREW_ROLE="manager", PATH=path)
        without = self.run_cli("board", "move", "5", "Ready", CREW_ROLE="backend", PATH=path)
        self.assertIn("gh-stub", with_power.stderr)
        self.assertNotIn("gh-stub", without.stderr)
        self.assertEqual(without.returncode, 1)


if __name__ == "__main__":
    unittest.main()
