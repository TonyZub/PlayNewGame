"""Общие помощники тестов: временный корень проекта с тестовым roles.json (tests/fixtures)."""
import os
import shutil
import sys
import tempfile
from pathlib import Path

CREW_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(CREW_DIR / "lib"))


def make_root() -> Path:
    root = Path(tempfile.mkdtemp(prefix="crewtest-"))
    (root / ".claude/crew").mkdir(parents=True)
    shutil.copy(CREW_DIR / "tests/fixtures/roles.json", root / ".claude/crew/roles.json")
    write_local(root, {"path_map": {"C:\\Projects\\Demo": str(root), "/c/Projects/Demo": str(root)}})
    os.environ["CREW_ROOT"] = str(root)
    return root


def write_local(root: Path, data) -> None:
    import json
    (root / ".claude/crew/local.json").write_text(json.dumps(data), encoding="utf-8")


def drop_root(root: Path) -> None:
    shutil.rmtree(root, ignore_errors=True)
    os.environ.pop("CREW_ROOT", None)
