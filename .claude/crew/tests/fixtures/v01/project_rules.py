"""project_rules.py в форме 0.1.x: check(tool, args, role, cfg) и mcp_write_paths(tool, args)."""


def check(tool, args, role, cfg):
    if tool == "Write" and str(args.get("file_path", "")).endswith(".lock") and role != "backend":
        return "только backend пишет .lock"
    return None


def mcp_write_paths(tool, args):
    path = args.get("path")
    return [path] if isinstance(path, str) else []
