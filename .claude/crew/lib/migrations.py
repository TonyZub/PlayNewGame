"""Миграции конфигов проекта (roles.json, local.json, board.json) до схемы набора (crewlib.SCHEMA).

STEPS[i] переводит схему i+1 в i+2: (roles, local, board) -> (roles, local, board); local и board — None, если файла
нет. Сначала все шаги в памяти, потом запись — ошибка шага не оставляет файлы наполовину обновлёнными."""
import copy
import json
import os
from pathlib import Path

import crewlib


class MigrationError(Exception):
    pass


def _v1_to_v2(roles: dict, local: dict | None, board: dict | None):
    """0.1.x → 0.2.0: все новые ключи необязательны, меняется только номер схемы."""
    return dict(roles, schema=2), local, board


STEPS = [_v1_to_v2]

FILES = ("roles.json", "local.json", "board.json")


def _read(path: Path) -> dict | None:
    if not path.exists():
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8-sig"))  # utf-8-sig: PowerShell 5.1 пишет BOM
    except (OSError, ValueError) as e:
        raise MigrationError(f"{path.name}: {e}") from None
    if not isinstance(data, dict):
        raise MigrationError(f"{path.name}: not a JSON object")
    return data


def plan(root: Path) -> list[tuple[Path, dict, list[str]]]:
    """[(файл, новое содержимое, изменённые ключи верхнего уровня)] — только файлы, которые меняются."""
    crew = root / ".claude/crew"
    before = [_read(crew / name) for name in FILES]
    if before[0] is None:
        raise MigrationError("roles.json: missing")
    schema = before[0].get("schema", 1)
    if not isinstance(schema, int) or isinstance(schema, bool) or not 1 <= schema:
        raise MigrationError(f"roles.json: bad schema {schema!r}")
    if schema > crewlib.SCHEMA:
        raise MigrationError(f"roles.json: schema {schema} is newer than this kit ({crewlib.SCHEMA})")
    after = copy.deepcopy(before)
    for step in STEPS[schema - 1:]:
        try:
            after = list(step(*after))
        except Exception as e:  # noqa: BLE001 — шаг миграции не должен уронить crew, файлы не трогаем
            raise MigrationError(f"{step.__name__}: {e!r}") from None
    changes = []
    for name, old, new in zip(FILES, before, after):
        if new is not None and new != old:
            keys = sorted(k for k in set(new) | set(old or {}) if (old or {}).get(k) != new.get(k))
            changes.append((crew / name, new, keys))
    return changes


def _replace(tmp: Path, path: Path, attempts: int = 40) -> None:
    """Windows: хуки запущенных ролей то и дело читают roles.json — replace на миг получает PermissionError."""
    import time
    for k in range(attempts):
        try:
            os.replace(tmp, path)
            return
        except PermissionError:
            if k == attempts - 1:
                tmp.unlink(missing_ok=True)
                raise
            time.sleep(0.05)


def apply(changes: list[tuple[Path, dict, list[str]]]) -> None:
    for path, data, _ in changes:
        tmp = path.with_name(f"{path.name}.{os.getpid()}.tmp")
        tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        _replace(tmp, path)
