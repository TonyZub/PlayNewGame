"""Помощники тестов проекта: временный корень с roles.json и project_rules.py PlayNewGame."""
import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

CREW_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = CREW_DIR.parents[1]
sys.path.insert(0, str(CREW_DIR / "lib"))
sys.path.insert(0, str(CREW_DIR / "hooks"))


def make_root() -> Path:
    root = Path(tempfile.mkdtemp(prefix="pngtest-"))
    (root / ".claude/crew").mkdir(parents=True)
    for name in ("roles.json", "project_rules.py"):
        shutil.copy(CREW_DIR / name, root / ".claude/crew" / name)
    (root / ".claude/crew/local.json").write_text(json.dumps({"path_map": {}}), encoding="utf-8")
    os.environ["CREW_ROOT"] = str(root)
    return root


def drop_root(root: Path) -> None:
    shutil.rmtree(root, ignore_errors=True)
    os.environ.pop("CREW_ROOT", None)
