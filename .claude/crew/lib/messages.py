"""Тексты crew и хуков на двух языках. Язык проекта — "lang" в roles.json ("ru" | "en", по умолчанию "en")."""

MESSAGES: dict[str, dict[str, str]] = {
    # --- хук ---------------------------------------------------------------------------------------
    "hook.unknown_role": {
        "ru": "Неизвестная роль `{role}` в CREW_ROLE. Перезапусти через {cmd}.",
        "en": "Unknown role `{role}` in CREW_ROLE. Restart it with {cmd}.",
    },
    "hook.internal_error": {
        "ru": "crew-hook: внутренняя ошибка, зоны и брони не проверены: {error}. Проверь конфиг: {cmd} check",
        "en": "crew-hook: internal error, zones and locks were not checked: {error}. Check the config: {cmd} check",
    },
    "hook.busy": {
        "ru": "{editor} у `{owner}` с {since} (бронь продлена {renewed}). Напиши ей [EDITOR] или подожди через notify_when_idle.",
        "en": "{editor} is held by `{owner}` since {since} (renewed {renewed}). Send it [EDITOR] or wait with notify_when_idle.",
    },
    "hook.shell_needs_lock": {
        "ru": "Похоже на запись в проект редактора {editor} через оболочку — нужна бронь. {reason}",
        "en": "Looks like a shell write into the {editor} editor project — a lock is needed. {reason}",
    },
    "hook.rules_error": {
        "ru": "Ошибка в .claude/crew/project_rules.py — вызов не пропущен: {error}. Сообщи: {keeper}.",
        "en": "Error in .claude/crew/project_rules.py — call blocked: {error}. Tell: {keeper}.",
    },
    "hook.clean_output_error": {
        "ru": "Ошибка в clean_output (.claude/crew/project_rules.py) — вывод отдан только с общей маской: {error}",
        "en": "Error in clean_output (.claude/crew/project_rules.py) — output passed with the common mask only: {error}",
    },
    "hook.mcp_not_allowed": {
        "ru": "MCP `{server}` не подключён роли `{role}` (roles.json).",
        "en": "MCP `{server}` is not enabled for role `{role}` (roles.json).",
    },
    "hook.tool_denied": {
        "ru": "Инструмент `{tool}` запрещён для роли `{role}` (deny_tools в roles.json).",
        "en": "Tool `{tool}` is denied for role `{role}` (deny_tools in roles.json).",
    },
    "zone.denied_all": {
        "ru": "Запрещено для всех ролей (always_denied_dirs / denied_suffixes в roles.json).",
        "en": "Denied for every role (always_denied_dirs / denied_suffixes in roles.json).",
    },
    "zone.foreign": {
        "ru": "Зона `{owner}`. Отправь ей [ASK].",
        "en": "This is `{owner}`'s zone. Send it an [ASK].",
    },
    "zone.none": {
        "ru": "Путь вне всех зон. Спроси через [ASK]: {keeper}.",
        "en": "The path is outside every zone. Ask with an [ASK]: {keeper}.",
    },
    "guide.default": {"ru": "GUIDE.md ai-crew (раздел «Машина»)", "en": "the ai-crew GUIDE.md (\"Машина\" machine section)"},
    "who.user": {"ru": "пользователь", "en": "the user"},
    "who.or_user": {"ru": "{roles} или пользователь", "en": "{roles} or the user"},
    "lock.free": {"ru": "Бронь {editor} свободна.", "en": "The {editor} lock is free."},
    "lock.foreign": {
        "ru": "Бронь {editor} у `{owner}`, не у тебя. Снять может она, а также {lead}.",
        "en": "The {editor} lock is held by `{owner}`, not you. It can release it, and so can {lead}.",
    },
    "lock.released": {
        "ru": "Бронь {editor} (была у `{owner}`) снята.",
        "en": "The {editor} lock (held by `{owner}`) is released.",
    },
    # --- crew ------------------------------------------------------------------------------------
    "crew.usage": {
        "ru": """{cmd} [--cli claude|agy|codex] — запуск сессий-ролей Claude Code / Antigravity / Codex и работа команды.

  {cmd} <роль> [--new]            запустить роль (по умолчанию продолжить её прошлую сессию)
  {cmd} up [роли...]              поднять роли (по умолчанию из local*.json) в tmux / psmux / Windows Terminal
  {cmd} boot                      после пересоздания контейнера: tmux, gh, команда {cmd} и все роли
  {cmd} adopt <роль>              (Linux, из Bash сессии) зарегистрировать эту сессию Claude / Antigravity / Codex как роль
  {cmd} gen <роль>                только сгенерировать файлы сессии роли (настройки с хуком, MCP, промпт)
  {cmd} status                    брони редакторов и запущенные роли
  {cmd} check                     проверить конфиг проекта (roles*.json, project_rules.py, local*.json)
  {cmd} test                      тесты набора и тесты проекта (.claude/crew/project_tests)
  {cmd} release <редактор>        снять свою бронь (любую — {lead})
  {cmd} agents                    список ролей, кто запущен (claude/agy/codex) и число непрочитанных сообщений
  {cmd} send <роль> "<текст>"     отправить сообщение роли (очередь state/bus/; для длинного текста: --file <путь>)
  {cmd} inbox [--peek]            прочитать входящие сообщения своей роли
  {cmd} wait [--timeout <сек>]    ждать входящее сообщение своей роли (фоновое пробуждение для agy/codex/гибрида)
  {cmd} wake [роли...]            разбудить спящие роли agy/codex с непрочитанными сообщениями (psmux/tmux)
  {cmd} scan-secrets              проверить на секреты файлы и коммиты, которые уйдут в пуш
  {cmd} commit <N> "<сообщение>"  (из роли) коммит только своих файлов: "[роль] сообщение Refs <N>"
  {cmd} self-update <папка|git> [--ref <тег>]   обновить код набора из ai-crew и мигрировать конфиг (роли и настройки проекта не трогает)
  {cmd} migrate                   привести конфиг проекта к схеме набора
  {cmd} version                   версия набора и схемы конфига
  {cmd} board ready|mine|take|move|comment|new   доска задач GitHub Projects (если настроена board.json)""",
        "en": """{cmd} [--cli claude|agy|codex] — runs Claude Code / Antigravity / Codex role sessions and the team workflow.

  {cmd} <role> [--new]            start a role (by default resume its previous session)
  {cmd} up [roles...]             start roles (default: from local*.json) in tmux / psmux / Windows Terminal
  {cmd} boot                      after a container rebuild: tmux, gh, the {cmd} command and all roles
  {cmd} adopt <role>              (Linux, from the session's Bash) register this Claude / Antigravity / Codex session as a role
  {cmd} gen <role>                only generate the role's session files (settings with hooks, MCP, prompt)
  {cmd} status                    editor locks and running roles
  {cmd} check                     check the project config (roles*.json, project_rules.py, local*.json)
  {cmd} test                      the kit's tests and the project's tests (.claude/crew/project_tests)
  {cmd} release <editor>          release your lock (any lock — {lead})
  {cmd} agents                    list roles, running status (claude/agy/codex) and unread message counts
  {cmd} send <role> "<text>"      send a message to a role (state/bus/ queue; for long text: --file <path>)
  {cmd} inbox [--peek]            read incoming messages for your role
  {cmd} wait [--timeout <sec>]    wait for an incoming message for your role (reactive wakeup for agy/codex/hybrid)
  {cmd} wake [roles...]           wake idle agy/codex roles that have unread messages (psmux/tmux)
  {cmd} scan-secrets              scan files and to-be-pushed commits for secrets
  {cmd} commit <N> "<message>"    (from a role) commit only your own files: "[role] message Refs <N>"
  {cmd} self-update <folder|git> [--ref <tag>]   update the kit's code from ai-crew and migrate the config (project roles and settings untouched)
  {cmd} migrate                   bring the project config to the kit's schema
  {cmd} version                   kit and config schema versions
  {cmd} board ready|mine|take|move|comment|new   GitHub Projects board (if board.json is set up)""",
    },
    "crew.roles": {"ru": "роли: {roles}", "en": "roles: {roles}"},
    "crew.role_head": {"ru": "Ты — сессия-роль `{role}` проекта {project}.", "en": "You are the role session `{role}` of the {project} project."},
    "crew.unknown_role": {"ru": "Неизвестная роль `{role}`. Роли: {roles}", "en": "Unknown role `{role}`. Roles: {roles}"},
    "crew.release_usage": {"ru": "использование: {cmd} release <{editors}>", "en": "usage: {cmd} release <{editors}>"},
    "crew.no_editors": {"ru": "в roles.json нет редакторов (`editors`) — брони не используются", "en": "no editors in roles.json (`editors`) — locks are not used"},
    "crew.bad_cli": {"ru": "--cli {value}: допустимо {known}", "en": "--cli {value}: allowed: {known}"},
    "crew.no_bin": {"ru": "Команда `{binary}` не найдена в PATH. Установите её или смените `cli`.", "en": "Command `{binary}` is not on PATH. Install it or change `cli`."},
    "bus.file_error": {"ru": "не удалось прочитать {path}: {error}", "en": "could not read {path}: {error}"},
    "bus.bad_timeout": {"ru": "--timeout {value}: нужно положительное число секунд", "en": "--timeout {value}: expected a positive number of seconds"},
    "local.bad_cli": {"ru": "`cli` = {cli}: ожидается claude, agy или codex", "en": "`cli` = {cli}: expected claude, agy or codex"},
    "local.no_python": {"ru": "нет `python` — путь к Python 3.10+", "en": "no `python` — path to Python 3.10+"},
    "local.bad_mux": {"ru": "`mux` = {mux}: ожидается tmux, psmux, wt или none", "en": "`mux` = {mux}: expected tmux, psmux, wt or none"},
    "local.bad_mcp": {"ru": "`mcp` должен быть объектом", "en": "`mcp` must be an object"},
    "local.bad_roles": {"ru": "`roles` должен быть списком имён ролей", "en": "`roles` must be a list of role names"},
    "local.bad_path_map": {"ru": "`path_map` должен быть объектом", "en": "`path_map` must be an object"},
    "local.missing_mcp": {"ru": "роли `{role}` нужен MCP `{server}`, его нет в local.json", "en": "role `{role}` needs MCP `{server}`, it is missing from local.json"},
    "local.broken": {"ru": ".claude/crew/local.json битый ({error}). Исправьте его или настройте машину заново по {guide}.", "en": ".claude/crew/local.json is broken ({error}). Fix it or set up the machine again with {guide}."},
    "local.missing": {"ru": "Нет .claude/crew/local.json — настройте машину по {guide}.", "en": "No .claude/crew/local.json — set up this machine with {guide}."},
    "local.incomplete": {"ru": "local.json неполный:", "en": "local.json is incomplete:"},
    "up.unknown_roles": {"ru": "Неизвестные роли: {unknown}. Роли: {roles}", "en": "Unknown roles: {unknown}. Roles: {roles}"},
    "up.no_mux": {"ru": "Мультиплексор `{mux}` не найден в PATH. Установите его или смените `mux` в local.json.", "en": "Multiplexer `{mux}` is not on PATH. Install it or change `mux` in local.json."},
    "up.skipped": {"ru": "пропущена `{role}`: {why}", "en": "skipped `{role}`: {why}"},
    "up.already": {"ru": "уже запущены: {roles}", "en": "already running: {roles}"},
    "up.attach": {"ru": "подключиться: {mux} attach -t {session}", "en": "attach: {mux} attach -t {session}"},
    "up.manual": {"ru": "мультиплексор не настроен, запустите роли вручную, каждую в своём терминале:", "en": "no multiplexer configured, start each role in its own terminal:"},
    "status.free": {"ru": "{editor}: свободна", "en": "{editor}: free"},
    "status.held": {"ru": "{editor}: держит `{owner}` с {since}, продлена {renewed}", "en": "{editor}: held by `{owner}` since {since}, renewed {renewed}"},
    "status.expired": {"ru": "{editor}: просрочена у `{owner}` (с {since}, продлена {renewed})", "en": "{editor}: expired for `{owner}` (since {since}, renewed {renewed})"},
    "status.running": {"ru": "запущены: {roles}", "en": "running: {roles}"},
    "status.unregistered": {
        "ru": "роль {role} не зарегистрирована: другие роли её не видят",
        "en": "role {role} is not registered: other roles can't see it",
    },
    "status.foreign_session": {
        "ru": "запись роли {role} занята сессией `{name}` из {cwd}: реестр сессий общий с другим контейнером, см. {guide}",
        "en": "the entry of role {role} is taken by session `{name}` from {cwd}: the session registry is shared with another container, see {guide}",
    },
    # --- crew check --------------------------------------------------------------------------------
    "config.broken": {"ru": "roles.json не читается ({error}) — что не так, покажет: {cmd} check", "en": "roles.json can't be read ({error}) — see what's wrong with: {cmd} check"},
    "check.json": {"ru": "roles.json: не JSON-объект ({error})", "en": "roles.json: not a JSON object ({error})"},
    "check.agy_json": {"ru": "roles.agy.json: не JSON-объект ({error})", "en": "roles.agy.json: not a JSON object ({error})"},
    "check.overlay_json": {"ru": "{file}: не JSON-объект ({error})", "en": "{file}: not a JSON object ({error})"},
    "check.bad_cli": {"ru": "`cli` {value} — допустимо: {known}", "en": "`cli` {value} — allowed: {known}"},
    "check.bad_role_cli": {"ru": "роль `{role}`: `cli` {value} — допустимо: {known}", "en": "role `{role}`: `cli` {value} — allowed: {known}"},
    "check.no_roles": {"ru": "roles.json: нет `roles` (роль → zones, mcp, prompt)", "en": "roles.json: no `roles` (role → zones, mcp, prompt)"},
    "check.role_field": {"ru": "роль `{role}`: `{field}` — нужен список строк", "en": "role `{role}`: `{field}` must be a list of strings"},
    "check.prompt_missing": {"ru": "роль `{role}`: нет файла промпта {path}", "en": "role `{role}`: prompt file {path} is missing"},
    "check.editor_prefix": {"ru": "редактор `{editor}`: нет `mcp_prefix`", "en": "editor `{editor}`: no `mcp_prefix`"},
    "check.bad_power": {"ru": "роль `{role}`: неизвестное право `{power}` (есть: {known})", "en": "role `{role}`: unknown power `{power}` (known: {known})"},
    "check.bad_effort": {"ru": "роль `{role}`: `effort` {value} — допустимо: {known}", "en": "role `{role}`: `effort` {value} — allowed: {known}"},
    "check.bad_model": {"ru": "роль `{role}`: `model` {value} — нужна непустая строка (алиас вроде \"sonnet\" или полное имя модели)", "en": "role `{role}`: `model` {value} — must be a non-empty string (an alias like \"sonnet\" or a full model name)"},
    "check.bad_type": {"ru": "`{name}`: ожидается {expected}", "en": "`{name}`: expected {expected}"},
    "check.bad_command": {"ru": "`command`: «{value}» — латиница, цифры, _ и -, начиная с буквы", "en": "`command`: \"{value}\" — Latin letters, digits, _ and -, starting with a letter"},
    "check.schema_new": {"ru": "`schema` {schema} новее набора (знает {kit}) — обнови набор: {cmd} self-update", "en": "`schema` {schema} is newer than the kit (knows {kit}) — update the kit: {cmd} self-update"},
    "check.schema_old": {"ru": "схема конфига {schema}, у набора {kit} — обнови конфиг: {cmd} migrate", "en": "config schema {schema}, the kit has {kit} — update the config: {cmd} migrate"},
    "check.rules_import": {"ru": "project_rules.py не импортируется: {error}", "en": "project_rules.py does not import: {error}"},
    "check.rules_sig": {"ru": "project_rules.py: {error}", "en": "project_rules.py: {error}"},
    "check.rules_not_callable": {"ru": "project_rules.py: `{name}` должна быть функцией", "en": "project_rules.py: `{name}` must be a function"},
    "check.unknown_key": {"ru": "неизвестный ключ `{name}` в {where} (опечатка?)", "en": "unknown key `{name}` in {where} (typo?)"},
    "check.overlap": {"ru": "зона {inner} роли `{a}` внутри зоны {outer} роли `{b}`: записи туда — у `{a}` (длинная зона выигрывает)", "en": "zone {inner} of role `{a}` is inside zone {outer} of role `{b}`: writes there belong to `{a}` (the longest zone wins)"},
    "check.unknown_role_ref": {"ru": "`{where}`: роли `{role}` нет", "en": "`{where}`: there is no role `{role}`"},
    "check.mcp_missing": {"ru": "роль `{role}`: MCP `{server}` нет в local.json — на этой машине роль не поднимется", "en": "role `{role}`: MCP `{server}` is not in local.json — the role won't start on this machine"},
    "check.errors": {"ru": "Ошибки:", "en": "Errors:"},
    "check.warnings": {"ru": "Предупреждения:", "en": "Warnings:"},
    "check.ok": {"ru": "Конфиг в порядке.", "en": "The config is fine."},
    "gen.launch": {"ru": "запуск: модель {model}, effort {effort}", "en": "launch: model {model}, effort {effort}"},
    "gen.default": {"ru": "по умолчанию (общие настройки клиента)", "en": "default (client's shared settings)"},
    "gen.settings": {"ru": "настройки: {path}", "en": "settings: {path}"},
    "gen.prompt": {"ru": "промпт: {path}", "en": "prompt: {path}"},
    "gen.cli": {"ru": "клиент: {cli}", "en": "client: {cli}"},
    "bus.only_role": {"ru": "{cmd} {sub} — только из сессии роли (CREW_ROLE).", "en": "{cmd} {sub} only works from a role session (CREW_ROLE)."},
    "bus.usage_send": {"ru": "использование: {cmd} send <роль> \"<сообщение>\" (или --file <путь> / - из stdin)", "en": "usage: {cmd} send <role> \"<message>\" (or --file <path> / - from stdin)"},
    "bus.unknown_role": {"ru": "Неизвестная роль `{role}`. Роли: {roles}", "en": "Unknown role `{role}`. Roles: {roles}"},
    "bus.sent": {"ru": "Отправлено `{role}` ({id}).", "en": "Sent to `{role}` ({id})."},
    "bus.sent_not_ready": {
        "ru": "Отправлено `{role}` ({id}); окно не на пустом промпте (возможно, запрос доверия или подтверждения) — получит, когда освободится (или `{cmd} wake {role}`).",
        "en": "Sent to `{role}` ({id}); pane is not at an empty prompt (e.g. trust or approval dialog) — it will receive it when ready (or run `{cmd} wake {role}`).",
    },
    "bus.sent_typing": {
        "ru": "Отправлено `{role}` ({id}); в окне набирается текст — получит при следующем ходе.",
        "en": "Sent to `{role}` ({id}); user is typing in that pane — it will receive it on the next turn.",
    },
    "bus.sent_offline": {"ru": "Положено в очередь `{role}` ({id}); роль сейчас не запущена — получит при старте.", "en": "Queued for `{role}` ({id}); role is currently offline — it will receive it on start."},
    "bus.wake_none": {"ru": "Нет запущенных ролей с непрочитанными сообщениями.", "en": "No running roles have unread messages."},
    "bus.wake_woken": {"ru": "разбужена", "en": "woken"},
    "bus.wake_busy": {"ru": "занята (получит на Stop)", "en": "busy (will receive on Stop)"},
    "bus.wake_waiting": {"ru": "ждёт в crew wait", "en": "waiting in crew wait"},
    "bus.wake_waking": {"ru": "уже просыпается", "en": "already waking"},
    "bus.wake_consumed": {"ru": "сообщения уже прочитаны", "en": "messages already read"},
    "bus.wake_typing": {"ru": "пользователь печатает в окне (пропущено)", "en": "user is typing in pane (skipped)"},
    "bus.wake_not_ready": {"ru": "окно не на пустом промпте (возможно, диалог доверия)", "en": "pane is not at an empty prompt (e.g. trust dialog)"},
    "bus.wake_no_pane": {"ru": "панель мультиплексора не найдена", "en": "multiplexer pane not found"},
    "bus.wake_skipped": {"ru": "пробуждение не требуется", "en": "wake not needed"},
    "bus.empty": {"ru": "Входящих сообщений нет.", "en": "No incoming messages."},
    "bus.timeout": {"ru": "Время ожидания вышло: сообщений нет.", "en": "Timed out: no messages."},
    "bus.online": {"ru": "запущена ({cli}, pid {pid})", "en": "running ({cli}, pid {pid})"},
    "bus.offline": {"ru": "не запущена", "en": "offline"},
    "bus.unread": {"ru": ", входящих: {n}", "en": ", unread: {n}"},
    "board.disabled": {
        "ru": "Доска не настроена (нет .claude/crew/board.json). Задачи ведутся файлами docs/tasks/<N>-<кратко>.md: номер выдаёт тот, кто ставит задачу, статус — первой строкой. Доска GitHub Projects — board.json с owner, project, repo.",
        "en": "No board configured (.claude/crew/board.json is missing). Tasks are files docs/tasks/<N>-<slug>.md: whoever sets the task assigns the number, the status is the first line. GitHub Projects board — board.json with owner, project, repo.",
    },
    "board.no_github": {"ru": "В local.json нет `github` — ник этого разработчика на GitHub (`gh api user --jq .login`).", "en": "No `github` in local.json — this developer's GitHub login (`gh api user --jq .login`)."},
    "board.bad_number": {"ru": "номер задачи — число, а не {value}", "en": "a task number is a number, not {value}"},
    "board.ready_mine": {"ru": "Ready, назначены на {me}:", "en": "Ready, assigned to {me}:"},
    "board.ready_free": {"ru": "Ready, ничьи (можно взять):", "en": "Ready, unassigned (can be taken):"},
    "board.mine": {"ru": "В работе и на приёмке у {me}:", "en": "In progress and in review for {me}:"},
    "board.nobody": {"ru": "никто", "en": "nobody"},
    "board.taken": {"ru": "#{n}: назначена на {me}, Role = {role}, In progress", "en": "#{n}: assigned to {me}, Role = {role}, In progress"},
    "board.commented": {"ru": "#{n}: комментарий добавлен", "en": "#{n}: comment added"},
    "board.created": {"ru": "#{n} создана (Backlog)", "en": "#{n} created (Backlog)"},
    "board.created_sub": {"ru": "#{n} создана (подзадача #{parent}, Ready, назначена как родитель)", "en": "#{n} created (sub-issue of #{parent}, Ready, assigned like the parent)"},
    "board.secret": {"ru": "в тексте похоже на секрет (строки {lines}) — убери и повтори", "en": "the text looks like it contains a secret (lines {lines}) — remove it and retry"},
    "board.too_many": {"ru": "на доске {total} элементов, прочитано {read} — подними LIST_LIMIT", "en": "the board has {total} items, read {read} — raise LIST_LIMIT"},
    "board.no_item": {"ru": "задачи #{n} нет на доске", "en": "issue #{n} is not on the board"},
    "board.no_field": {"ru": "на доске нет поля {field}", "en": "the board has no field {field}"},
    "board.no_option": {"ru": "{field}: нет значения {value}; есть: {options}", "en": "{field}: no option {value}; available: {options}"},
    "board.race": {"ru": "#{n}: задачу одновременно взял {others} — уступаю", "en": "#{n}: {others} took the task at the same time — backing off"},
    "board.not_ready": {"ru": "#{n}: статус {status}, брать можно только Ready", "en": "#{n}: status {status}, only Ready can be taken"},
    "board.many_assignees": {"ru": "#{n}: назначено несколько разработчиков ({who}) — пусть пользователь оставит одного, иначе задачу возьмут обе команды", "en": "#{n}: several developers are assigned ({who}) — ask the user to keep one, or both teams will take it"},
    "board.not_mine": {"ru": "#{n}: назначена на {who}, не на {me}. Не трогаю.", "en": "#{n}: assigned to {who}, not {me}. Not touching it."},
    "board.user_status": {"ru": "статус {status} ставит пользователь; роли ставят только: {allowed}", "en": "the user sets status {status}; roles only set: {allowed}"},
    "board.not_movable": {"ru": "#{n}: статус {status} — двигать можно только между In progress и In review", "en": "#{n}: status {status} — only In progress ↔ In review can be moved"},
    "board.not_backlog": {"ru": "#{n}: статус {status} — в Ready переводится только задача из Backlog", "en": "#{n}: status {status} — only a Backlog task can be moved to Ready"},
    "board.not_review": {"ru": "#{n}: статус {status} — в Done переводится только задача из In review", "en": "#{n}: status {status} — only an In review task can be moved to Done"},
    "board.nobody_acc": {"ru": "никого", "en": "nobody"},
    "secret.url_creds": {"ru": "учётные данные в URL", "en": "credentials in a URL"},
    "secret.url_token": {"ru": "токен в URL", "en": "token in a URL"},
    "secret.private_key": {"ru": "приватный ключ", "en": "private key"},
    "secret.github_token": {"ru": "токен GitHub", "en": "GitHub token"},
    "secret.api_key": {"ru": "ключ API", "en": "API key"},
    "secret.bearer": {"ru": "токен Bearer", "en": "Bearer token"},
    "secret.key_value": {"ru": "ключ, токен или пароль", "en": "key, token or password"},
    "secret.not_git": {"ru": "scan-secrets: это не git-репозиторий или git недоступен", "en": "scan-secrets: not a git repository or git is unavailable"},
    "secret.found": {"ru": "найдено: {n}. Уберите до коммита и пуша (из истории — переписав коммиты).", "en": "found: {n}. Remove them before committing and pushing (from history — by rewriting commits)."},
    "secret.clean": {"ru": "секретов не найдено (файлов: {n}, плюс версии в коммитах для пуша)", "en": "no secrets found (files: {n}, plus versions in commits to be pushed)"},
    "update.bad_src": {"ru": "{src}: это не папка ai-crew (нет VERSION, bin/crew, lib/, hooks/) или это сама установленная копия .claude/crew", "en": "{src}: not an ai-crew folder (no VERSION, bin/crew, lib/, hooks/) or it is the installed .claude/crew copy itself"},
    "update.usage": {"ru": "использование: {cmd} self-update <папка ai-crew | git-адрес> [--ref <тег или ветка>]", "en": "usage: {cmd} self-update <ai-crew folder | git URL> [--ref <tag or branch>]"},
    "update.clone_failed": {"ru": "не удалось склонировать {src}: {error}", "en": "could not clone {src}: {error}"},
    "update.migrate_failed": {"ru": "код набора обновлён, но конфиг проекта не мигрировал (см. выше) — исправь и запусти {cmd} migrate", "en": "the kit's code is updated but the project config did not migrate (see above) — fix it and run {cmd} migrate"},
    "migrate.changed": {"ru": "{file}: изменено {keys}", "en": "{file}: changed {keys}"},
    "migrate.none": {"ru": "схема конфига актуальна ({schema})", "en": "the config schema is up to date ({schema})"},
    "migrate.failed": {"ru": "миграция не выполнена, файлы не тронуты: {error}", "en": "migration failed, files untouched: {error}"},
    "version.line": {"ru": "crew {version}, schema {kit} (project: {project})", "en": "crew {version}, schema {kit} (project: {project})"},
    "update.done": {"ru": "набор crew обновлён: {old} → {new}. Роли, project_rules.py и project_tests не тронуты; конфиг — миграция ниже.", "en": "crew kit updated: {old} → {new}. Roles, project_rules.py and project_tests untouched; the config — migration below."},
    "commit.only_role": {"ru": "{cmd} commit — только из сессии роли (CREW_ROLE).", "en": "{cmd} commit only works from a role session (CREW_ROLE)."},
    "commit.usage": {"ru": "использование: {cmd} commit <номер задачи> \"<сообщение>\" [--only <свои пути>] [-- <общие файлы, например письма в docs/inbox/>]", "en": "usage: {cmd} commit <task number> \"<message>\" [--only <own paths>] [-- <shared files, e.g. docs/inbox/ letters>]"},
    "commit.not_yours": {"ru": "{path}: не твой файл и не общий — коммитить его нельзя", "en": "{path}: neither yours nor shared — you can't commit it"},
    "commit.only_not_own": {"ru": "--only {path}: не в твоей зоне", "en": "--only {path}: not in your zone"},
    "commit.nothing": {"ru": "нечего коммитить: в твоей зоне нет изменений", "en": "nothing to commit: no changes in your zone"},
    "adopt.linux_only": {"ru": "{cmd} adopt — только Linux; на Windows запустите роль через {cmd}.", "en": "{cmd} adopt is Linux-only; on Windows start the role with {cmd}."},
    "adopt.already": {"ru": "Роль `{role}` уже запущена.", "en": "Role `{role}` is already running."},
    "adopt.done": {"ru": "`{role}` = сессия {cli} pid {pid}", "en": "`{role}` = {cli} session pid {pid}"},
    "adopt.not_found": {"ru": "Не нашёл сессию Claude / Antigravity / Codex среди родительских процессов — вызывайте {cmd} adopt из Bash этой сессии.", "en": "No Claude / Antigravity / Codex session among the parent processes — run {cmd} adopt from that session's Bash."},
    "boot.installing": {"ru": "ставлю: {pkgs}", "en": "installing: {pkgs}"},
    "boot.manual": {"ru": "поставьте вручную: {pkgs}", "en": "install manually: {pkgs}"},
    "boot.linked": {"ru": "{cmd} → {link}", "en": "{cmd} → {link}"},
    "boot.gh_auth": {"ru": "gh не авторизован (доска не будет работать): gh auth login -h github.com -p ssh -w -s project,read:project", "en": "gh is not logged in (the board won't work): gh auth login -h github.com -p ssh -w -s project,read:project"},
    "launch.already": {"ru": "Роль `{role}` уже запущена. Если это не так, удалите .claude/crew/state/{role}.pid.", "en": "Role `{role}` is already running. If not, delete .claude/crew/state/{role}.pid."},
}


def t(key: str, lang: str | None = None, **kw) -> str:
    texts = MESSAGES[key]
    text = texts.get(lang) if lang in ("ru", "en") else None
    return (text or texts["en"]).format(**kw)
