"""crew check: проверка конфига проекта (roles.json, project_rules.py, MCP из local.json) до запуска ролей.

Ошибка — то, с чем роль или хук работать не смогут; предупреждение — то, что 0.1.x молча терпел или что, скорее
всего, опечатка. С `role` ошибками считается только то, что ломает эту роль или хук; беды других ролей —
предупреждения (проект на 0.1.x после обновления должен запускаться без правок конфига)."""
import json
import re
from pathlib import Path

import crewlib
from messages import t

KNOWN_TOP = {"project", "lang", "session", "ttl_seconds", "always_denied_dirs", "denied_suffixes", "shared_paths",
             "sandbox", "plans", "editors", "deny_tools", "roles", "companion_suffix", "private_read", "schema",
             "command", "onboarding", "hook_tools", "custom", "cli"}
KNOWN_ROLE = {"zones", "mcp", "prompt", "powers", "effort", "model", "cli"}
KNOWN_EDITOR = {"mcp_prefix", "project_path", "readonly_tools", "ignore_dirs"}
COMMAND_RE = re.compile(r"^[A-Za-z][A-Za-z0-9_-]*$")
GLOBAL = None  # находка не про конкретную роль: ломает хук или всех
RULES = "rules"  # сломанный project_rules.py: блокирует всех, кроме роли с auto_memory — она его и чинит


def _str_list(v) -> bool:
    return isinstance(v, list) and all(isinstance(x, str) for x in v)


def _check_cfg(cfg: dict, root: Path, local: dict | None, source: str,
               errors: list[tuple[str | None, str]], warnings: list[str],
               check_required_role_fields: bool = True,
               base_roles: set[str] | None = None) -> None:
    lang = cfg.get("lang")
    cmd = crewlib.command_name(cfg) if isinstance(cfg.get("command"), str) else "crew"

    def err(text, role=GLOBAL):
        errors.append((role, text))

    roles = cfg.get("roles")
    if check_required_role_fields and (not isinstance(roles, dict) or not roles):
        err(t("check.no_roles", lang))
        roles = {}
    elif not check_required_role_fields and roles is not None and not isinstance(roles, dict):
        err(t("check.no_roles", lang))
        roles = {}
    roles = roles or {}
    for key in sorted(set(cfg) - KNOWN_TOP):
        warnings.append(t("check.unknown_key", lang, name=key, where=source))

    if "cli" in cfg and cfg["cli"] not in crewlib.CLIS:
        err(t("check.bad_cli", lang, value=json.dumps(cfg["cli"], ensure_ascii=False), known=", ".join(crewlib.CLIS)))

    for role, spec in roles.items():
        if not isinstance(spec, dict):  # хук читает zones всех ролей — без них он падает у каждой
            err(t("check.role_field", lang, role=role, field="{…}"))
            continue
        is_new_role = base_roles is not None and role not in base_roles
        req = check_required_role_fields or is_new_role
        if req or "zones" in spec:
            if not _str_list(spec.get("zones")):
                err(t("check.role_field", lang, role=role, field="zones"))
        for field in ("prompt", "mcp"):
            if req or field in spec:
                if not _str_list(spec.get(field)):
                    err(t("check.role_field", lang, role=role, field=field), role)
        for p in spec.get("prompt") if _str_list(spec.get("prompt")) else []:
            if not (root / p).is_file():
                err(t("check.prompt_missing", lang, role=role, path=p), role)
        if "powers" in spec:
            if not _str_list(spec["powers"]):
                err(t("check.role_field", lang, role=role, field="powers"), role)
            else:
                for power in spec["powers"]:
                    if power not in crewlib.POWERS:
                        err(t("check.bad_power", lang, role=role, power=power, known=", ".join(crewlib.POWERS)), role)
        if "effort" in spec and spec["effort"] not in crewlib.EFFORTS:
            err(t("check.bad_effort", lang, role=role, value=json.dumps(spec["effort"], ensure_ascii=False),
                  known=", ".join(crewlib.EFFORTS)), role)
        if "model" in spec and not (isinstance(spec["model"], str) and spec["model"].strip()):
            err(t("check.bad_model", lang, role=role, value=json.dumps(spec["model"], ensure_ascii=False)), role)
        if "cli" in spec and spec["cli"] not in crewlib.CLIS:
            err(t("check.bad_role_cli", lang, role=role, value=json.dumps(spec["cli"], ensure_ascii=False),
                  known=", ".join(crewlib.CLIS)), role)
        for key in sorted(set(spec) - KNOWN_ROLE):
            warnings.append(t("check.unknown_key", lang, name=key, where=f"roles.{role}"))
        if check_required_role_fields and local is not None and _str_list(spec.get("mcp")):
            mcp = local.get("mcp") if isinstance(local.get("mcp"), dict) else {}
            for srv in spec["mcp"]:
                if not isinstance(mcp.get(srv), dict):
                    warnings.append(t("check.mcp_missing", lang, role=role, server=srv))

    editors = cfg.get("editors") or {}
    if not isinstance(editors, dict):
        err(t("check.bad_type", lang, name="editors", expected="{}"))
        editors = {}
    for name, spec in editors.items():
        if not isinstance(spec, dict) or not isinstance(spec.get("mcp_prefix"), str) or not spec.get("mcp_prefix"):
            err(t("check.editor_prefix", lang, editor=name))
            continue
        for key in sorted(set(spec) - KNOWN_EDITOR):
            warnings.append(t("check.unknown_key", lang, name=key, where=f"editors.{name}"))

    hook_tools = cfg.get("hook_tools", {})
    if not (isinstance(hook_tools, dict) and set(hook_tools) <= {"pre", "post"}
            and all(_str_list(v) for v in hook_tools.values())):
        err(t("check.bad_type", lang, name="hook_tools", expected='{"pre": [...], "post": [...]}'))
    if not isinstance(cfg.get("custom", {}), dict):
        err(t("check.bad_type", lang, name="custom", expected="{...}"))
    if not isinstance(cfg.get("onboarding", ""), str):
        err(t("check.bad_type", lang, name="onboarding", expected='"path.md#section"'))
    if "command" in cfg and not (isinstance(cfg["command"], str) and COMMAND_RE.match(cfg["command"])):
        err(t("check.bad_command", lang, value=cfg["command"]))
    if check_required_role_fields:
        schema = cfg.get("schema", 1)
        if not isinstance(schema, int) or isinstance(schema, bool) or schema < 1:
            err(t("check.bad_type", lang, name="schema", expected="1, 2, …"))
        elif schema > crewlib.SCHEMA:
            err(t("check.schema_new", lang, schema=schema, kit=crewlib.SCHEMA, cmd=cmd))
        elif schema < crewlib.SCHEMA:
            warnings.append(t("check.schema_old", lang, schema=schema, kit=crewlib.SCHEMA, cmd=cmd))

        for where, refs in (("deny_tools", [r for v in (cfg.get("deny_tools") or {}).values() if _str_list(v) for r in v]),
                            ("private_read.readers", (cfg.get("private_read") or {}).get("readers") or [])):
            for r in refs:
                if r not in roles:
                    warnings.append(t("check.unknown_role_ref", lang, where=where, role=r))
        warnings += _overlaps(roles, lang)


def findings(root: Path, local: dict | None = None, cli: str | None = None) -> tuple[list[tuple[str | None, str]], list[str]]:
    """([(роль|GLOBAL, ошибка)], [предупреждение]) по всему конфигу (и roles.<cli>.json, если они есть)."""
    errors: list[tuple[str | None, str]] = []
    warnings: list[str] = []
    try:
        base = json.loads((root / ".claude/crew/roles.json").read_text(encoding="utf-8-sig"))
        if not isinstance(base, dict):
            raise ValueError("not a JSON object")
    except (OSError, ValueError) as e:
        return [(GLOBAL, t("check.json", None, error=e))], []
    lang = base.get("lang")
    overlays: dict[str, dict] = {}
    for ocli in crewlib.OVERLAY_CLIS:
        ov, ov_err = crewlib.read_cli_roles(root, ocli)
        if ov_err:
            errors.append((GLOBAL, t("check.overlay_json", lang, file=f"roles.{ocli}.json", error=ov_err)))
        elif ov:
            overlays[ocli] = ov
    cfg = crewlib._merge_roles_cfg(base, overlays[cli]) if (cli in overlays) else base
    _check_cfg(cfg, root, local, "roles.json", errors, warnings, check_required_role_fields=True)
    base_roles = set(base["roles"]) if isinstance(base.get("roles"), dict) else set()
    for ocli, ov in overlays.items():
        if ocli != cli:  # проверить оверлей отдельно даже при обычном crew check
            _check_cfg(dict(ov, lang=lang), root, None, f"roles.{ocli}.json", errors, warnings,
                       check_required_role_fields=False, base_roles=base_roles)
    errors += [(RULES, e) for e in _rules_problems(root, lang)]
    return errors, warnings


def _overlaps(roles: dict, lang) -> list[str]:
    zones = [(z.strip("/").replace("\\", "/"), r) for r, spec in roles.items()
             if isinstance(spec, dict) and _str_list(spec.get("zones")) for z in spec["zones"]]
    out = []
    for inner, a in zones:
        for outer, b in zones:
            if a != b and inner != outer and (inner + "/").casefold().startswith((outer + "/").casefold()):
                out.append(t("check.overlap", lang, inner=inner, a=a, outer=outer, b=b))
    return out


def _rules_problems(root: Path, lang) -> list[str]:
    try:
        rules = crewlib.load_rules(root)
    except BaseException as e:  # noqa: BLE001 — импорт чужого кода: любое исключение — находка
        return [t("check.rules_import", lang, error=repr(e))]
    if rules is None:
        return []
    out = []
    for name in ("check", "mcp_write_paths", "clean_output"):
        fn = getattr(rules, name, None)
        if fn is not None and not callable(fn):
            out.append(t("check.rules_not_callable", lang, name=name))
    if callable(getattr(rules, "check", None)):
        try:
            crewlib.rules_call_style(rules.check)
        except (TypeError, ValueError) as e:
            out.append(t("check.rules_sig", lang, error=e))
    return out


def check(root: Path, role: str | None = None, local: dict | None = None,
          cli: str | None = None) -> tuple[list[str], list[str]]:
    """(ошибки, предупреждения). С role — ошибками только находки этой роли и общие; чужие — предупреждения."""
    found, warnings = findings(root, local, cli)
    blocking = {GLOBAL, role, RULES}
    if role is not None:
        try:
            if "auto_memory" in crewlib.powers(role, crewlib.load_config(root, cli)):
                blocking.discard(RULES)  # роль, которая чинит project_rules.py, должна запуститься
        except (OSError, ValueError, AttributeError):
            pass
    errors = [text for scope, text in found if role is None or scope in blocking]
    others = [text for scope, text in found if role is not None and scope not in blocking]
    return errors, others + warnings
