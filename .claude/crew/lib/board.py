"""Доска задач GitHub Projects для crew (через gh CLI).

Кто делает задачу — поле Assignees (ник разработчика на GitHub). Правила (CLAUDE.md, «Доска задач»):
manager берёт только Ready, назначенные на его разработчика или ещё ничьи; взяв ничью — назначает своего;
задачи других разработчиков не трогает. Подзадачи наследуют назначенных родителя и сразу Ready.
В Ready переводит пользователь; роль с правом set_ready — тоже, из Backlog и только свою или ничью.
В Done — пользователь; роль с правом set_done — тоже, из In review и только свою.
"""
import json
import subprocess
import time
from pathlib import Path

from messages import t

LANG = None  # язык проекта, ставит crew


class BoardError(RuntimeError):
    pass


def _gh(args: list[str]) -> str:
    r = subprocess.run(["gh", *args], capture_output=True)
    if r.returncode != 0:
        raise BoardError(f"gh {' '.join(args[:2])}: {r.stderr.decode('utf-8', 'replace').strip()}")
    return r.stdout.decode("utf-8")


def load_config(root: Path) -> dict | None:
    try:
        cfg = json.loads((root / ".claude/crew/board.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return cfg if isinstance(cfg, dict) and {"owner", "project", "repo"} <= cfg.keys() else None


MOVABLE = ("In progress", "In review")  # Ready и Done ставит пользователь или роль с правом set_ready / set_done
LIST_LIMIT = 1000

# элемент доски по номеру issue: стоит 1 очко лимита GraphQL против сотен у перечисления всей доски
ITEM = ("query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){issue(number:$n){url "
        "assignees(first:10){nodes{login}} projectItems(first:50){nodes{id project{number owner{... on User{login} "
        "... on Organization{login}}} status:fieldValueByName(name:\"Status\"){... on ProjectV2ItemFieldSingleSelectValue{name}} "
        "role:fieldValueByName(name:\"Role\"){... on ProjectV2ItemFieldSingleSelectValue{name}}}}}}}")

TIMELINE = ("query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){issue(number:$n){"
            "timelineItems(itemTypes:[ASSIGNED_EVENT],last:50){nodes{... on AssignedEvent{createdAt "
            "assignee{... on User{login}}}}}}}}")


def _check_secrets(body_file: str) -> None:
    """Текст для issue — только после проверки на секреты (логи могут содержать пароль прокси)."""
    import secrets_scan
    text = Path(body_file).read_text(encoding="utf-8", errors="replace")
    found = secrets_scan.scan_text(text)
    if found:
        raise BoardError(t("board.secret", LANG, lines=", ".join(str(n) for n, _ in found)))


class Board:
    claim_settle_seconds = 3  # пауза перед проверкой, не назначился ли одновременно другой разработчик

    def __init__(self, cfg: dict, run=_gh):
        self.cfg, self.run = cfg, run
        self._fields = self._project_id = None

    def _project_args(self) -> list[str]:
        return [str(self.cfg["project"]), "--owner", self.cfg["owner"], "--format", "json"]

    # --- чтение ---
    def items(self) -> list[dict]:
        data = json.loads(self.run(["project", "item-list", *self._project_args(), "--limit", str(LIST_LIMIT)]))
        if data.get("totalCount", 0) > len(data["items"]):
            raise BoardError(t("board.too_many", LANG, total=data["totalCount"], read=len(data["items"])))
        return [i for i in data["items"] if (i.get("content") or {}).get("type") == "Issue"
                and i["content"].get("repository") == self.cfg["repo"]]

    def _find(self, number: int) -> dict | None:
        owner, name = self.cfg["repo"].split("/", 1)
        data = json.loads(self.run(["api", "graphql", "-f", f"query={ITEM}", "-f", f"o={owner}", "-f", f"r={name}",
                                    "-F", f"n={number}"]))
        issue = data["data"]["repository"]["issue"]
        for node in (issue or {}).get("projectItems", {}).get("nodes", []):
            p = node.get("project") or {}
            if p.get("number") == int(self.cfg["project"]) and \
                    ((p.get("owner") or {}).get("login") or "").casefold() == self.cfg["owner"].casefold():
                return {"id": node["id"], "status": (node.get("status") or {}).get("name"),
                        "role": (node.get("role") or {}).get("name"),
                        "assignees": [a["login"] for a in issue["assignees"]["nodes"]],
                        "content": {"number": number, "type": "Issue", "repository": self.cfg["repo"], "url": issue["url"]}}
        return None

    def item(self, number: int, attempts: int = 1) -> dict:
        """Элемент доски по номеру issue. attempts > 1 — подождать, пока свежедобавленный элемент станет виден."""
        for n in range(attempts):
            found = self._find(number)
            if found:
                return found
            if n + 1 < attempts:
                time.sleep(self.claim_settle_seconds)
        raise BoardError(t("board.no_item", LANG, n=number))

    @staticmethod
    def _who(i: dict) -> list[str]:
        return [a.casefold() for a in i.get("assignees") or []]  # логины GitHub без учёта регистра

    def ready_mine(self, me: str) -> list[dict]:
        return [i for i in self.items() if i.get("status") == "Ready" and me.casefold() in self._who(i)]

    def ready_free(self) -> list[dict]:
        return [i for i in self.items() if i.get("status") == "Ready" and not i.get("assignees")]

    def mine(self, me: str) -> list[dict]:
        items = [i for i in self.items() if i.get("status") in MOVABLE and me.casefold() in self._who(i)]
        if items:  # когда задачу трогали в последний раз — чтобы manager видел застой
            data = json.loads(self.run(["issue", "list", "-R", self.cfg["repo"], "--state", "all", "--limit",
                                        str(LIST_LIMIT), "--json", "number,updatedAt"]))
            updated = {d["number"]: d["updatedAt"] for d in data}
            for i in items:
                i["updatedAt"] = updated.get(i["content"]["number"])
        return items

    def fields(self) -> dict:
        if self._fields is None:
            data = json.loads(self.run(["project", "field-list", *self._project_args(), "--limit", "100"]))
            self._fields = {f["name"]: f for f in data["fields"]}
        return self._fields

    def project_id(self) -> str:
        if self._project_id is None:
            self._project_id = json.loads(self.run(["project", "view", *self._project_args()]))["id"]
        return self._project_id

    # --- запись ---
    def _option(self, field: str, value: str) -> tuple[dict, str]:
        f = self.fields().get(field)
        if not f:
            raise BoardError(t("board.no_field", LANG, field=field))
        opt = next((o["id"] for o in f.get("options", []) if o["name"] == value), None)
        if opt is None:
            raise BoardError(t("board.no_option", LANG, field=field, value=repr(value), options=", ".join(o["name"] for o in f.get("options", []))))
        return f, opt

    def _set(self, item_id: str, field: str, value: str) -> None:
        f, opt = self._option(field, value)
        self.run(["project", "item-edit", "--id", item_id, "--project-id", self.project_id(),
                  "--field-id", f["id"], "--single-select-option-id", opt])

    def _assign(self, number: int, login: str, add: bool) -> None:
        self.run(["issue", "edit", str(number), "-R", self.cfg["repo"], "--add-assignee" if add else "--remove-assignee", login])

    def _first_assigned(self, number: int, logins: list[str]) -> str | None:
        owner, name = self.cfg["repo"].split("/", 1)
        data = json.loads(self.run(["api", "graphql", "-f", f"query={TIMELINE}", "-f", f"o={owner}", "-f", f"r={name}",
                                    "-F", f"n={number}"]))
        nodes = data["data"]["repository"]["issue"]["timelineItems"]["nodes"]
        times = {}
        for node in nodes:
            login = ((node or {}).get("assignee") or {}).get("login")
            if login in logins:
                times[login] = node["createdAt"]  # последнее назначение каждого
        return min(times, key=lambda k: (times[k], k)) if times else None

    def _claim(self, number: int, me: str) -> None:
        """Назначить себя на ничью задачу. Если одновременно назначился другой — выигрывает назначившийся раньше."""
        self._assign(number, me, add=True)
        time.sleep(self.claim_settle_seconds)
        assignees = self.item(number).get("assignees") or []
        others = [a for a in assignees if a != me]
        if others and self._first_assigned(number, assignees) != me:
            self._assign(number, me, add=False)
            raise BoardError(t("board.race", LANG, n=number, others=", ".join(others)))

    def take(self, number: int, role: str, me: str) -> None:
        """Взять Ready-задачу: свою или ничью (ничью — назначив себя), выставить Role и In progress."""
        it = self.item(number)
        if it.get("status") != "Ready":
            raise BoardError(t("board.not_ready", LANG, n=number, status=repr(it.get("status"))))
        assignees = it.get("assignees") or []
        if len(assignees) > 1:
            raise BoardError(t("board.many_assignees", LANG, n=number, who=", ".join(assignees)))
        if assignees and me.casefold() not in self._who(it):
            raise BoardError(t("board.not_mine", LANG, n=number, who=", ".join(assignees), me=me))
        if not assignees:
            self._claim(number, me)
        self._set(it["id"], "Role", role)
        self._set(it["id"], "Status", "In progress")

    def move(self, number: int, status: str, me: str, may_ready: bool = False, may_done: bool = False) -> None:
        """Между In progress и In review; с may_ready (право set_ready) ещё Backlog → Ready,
        с may_done (право set_done) — In review → Done."""
        ready = may_ready and status == "Ready"
        done = may_done and status == "Done"
        if status not in MOVABLE and not ready and not done:
            allowed = ("Ready",) * may_ready + MOVABLE + ("Done",) * may_done
            raise BoardError(t("board.user_status", LANG, status=repr(status), allowed=", ".join(allowed)))
        it = self.item(number)
        if ready and it.get("status") != "Backlog":
            raise BoardError(t("board.not_backlog", LANG, n=number, status=repr(it.get("status"))))
        if done and it.get("status") != "In review":
            raise BoardError(t("board.not_review", LANG, n=number, status=repr(it.get("status"))))
        if not (ready or done) and it.get("status") not in MOVABLE:
            raise BoardError(t("board.not_movable", LANG, n=number, status=repr(it.get("status"))))
        free = ready and not it.get("assignees")  # ничью — можно: своего разработчика назначит take
        if not free and me.casefold() not in self._who(it):
            raise BoardError(t("board.not_mine", LANG, n=number, who=", ".join(it.get("assignees") or [t("board.nobody_acc", LANG)]), me=me))
        self._set(it["id"], "Status", status)

    def comment(self, number: int, body_file: str) -> None:
        """Комментарий в issue — только после проверки на секреты (логи могут содержать пароль прокси)."""
        _check_secrets(body_file)
        self.run(["issue", "comment", str(number), "-R", self.cfg["repo"], "-F", body_file])

    def new_issue(self, title: str, body_file: str, role: str, parent: int | None = None, me: str | None = None) -> int:
        """Новая задача. С parent — подзадача: назначенные родителя, сразу Ready (родитель уже одобрен);
        без parent — в Backlog без назначенных (в работу переводит пользователь)."""
        _check_secrets(body_file)  # баг-репорты бывают с логами
        status, assignees = "Backlog", []
        if parent is not None:
            p = self.item(parent)
            assignees = p.get("assignees") or []
            if me and me.casefold() not in self._who(p):
                raise BoardError(t("board.not_mine", LANG, n=parent, who=", ".join(assignees) or t("board.nobody_acc", LANG), me=me))
            status = "Ready"
        for field, value in (("Role", role), ("Status", status)):  # до создания: иначе issue на доске без статуса
            self._option(field, value)
        cmd = ["issue", "create", "-R", self.cfg["repo"], "-t", title, "-F", body_file]
        for a in assignees:
            cmd += ["--assignee", a]
        url = self.run(cmd).strip()
        number = int(url.rstrip("/").rsplit("/", 1)[-1])
        try:
            item_id = json.loads(self.run(["project", "item-add", str(self.cfg["project"]), "--owner",
                                           self.cfg["owner"], "--url", url, "--format", "json"]))["id"]
        except BoardError as e:
            if "already exists" not in str(e):
                raise
            item_id = self.item(number, attempts=5)["id"]  # автоматизация доски добавила задачу раньше нас
        self._set(item_id, "Role", role)
        for _ in range(3):  # автоматизация доски может перебить статус сразу после добавления
            self._set(item_id, "Status", status)
            if self.item(number, attempts=3).get("status") == status:
                break
            time.sleep(self.claim_settle_seconds)
        if parent is not None:
            ids = [json.loads(self.run(["issue", "view", str(n), "-R", self.cfg["repo"], "--json", "id"]))["id"]
                   for n in (parent, number)]
            self.run(["api", "graphql", "-f", "query=mutation($issueId:ID!,$subIssueId:ID!){addSubIssue("
                      "input:{issueId:$issueId,subIssueId:$subIssueId}){issue{number}}}",
                      "-f", f"issueId={ids[0]}", "-f", f"subIssueId={ids[1]}"])
        return number
