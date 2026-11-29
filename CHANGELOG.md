# Changelog

All notable changes to Loom are documented here.

The format loosely follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.2.0] - 2026-11-29

### Highlights

- Get started with searchable help, guided setup, project readiness checks and ready-made examples.
- Find slow or failing work with insights, and control spending with chat budgets and model cost comparisons.
- Ask your Brain for cited answers, tag memories and reuse knowledge from documents and memory packs.
- Add, hold, skip and rerun Orchestra tasks, with done checks and notes to every worker.
- Review changes in one inbox, trace who wrote a line and verify your work before committing.
- Run triggers from files, events or schedules, and connect agent tools and hooks to your workflow.
- Share templates and recipes with teammates, pass chats with context and reuse saved agent profiles.
- Follow work from Mission control or Phone Now, with project notes, quiet hours and notification replies.

### Added

- Help centre (#449): bundled searchable guides, a palette command and status-bar Help button, `loom guide`, `/api/help`, and phone Help.
- What's new (#449): installed-version highlights appear once per device after an update, with Show me links, `loom whatsnew`, and replay from Help.
- Feature tours (#449): replayable Orchestra, Brain, Triggers and Review walkthroughs extend the existing demo engine and remember device progress.
- Terminal tutorial (#449): four interactive offline Demo lessons for send, steer, fleet and memory, with saved progress and `--resume`.
- Project readiness (#449): scored API, `loom ready --fix`, web Settings and phone Project tools, with previews and additive instruction/ignore fixes.
- Starter prompts (#449): existing generic empty-chat suggestions now use detected stack and Git state through a shared API on web and phone.
- Starter templates (#449): extend the existing template API and pickers with API, CLI, static-site and Python starters; `loom init --template` also accepts directories and Git URLs.
- Demo scenarios (#449): extend `loom try` with offline fleet, multi-agent review and learned/reused memory scenarios, plus web and phone buttons.
- Provider setup guide (#449): extend existing provider controls with four tested steps in Settings ▸ Setup and `loom providers:guide`, from a key to a default model agent.
- Examples library (#449): install bundled recipes, fleets, disabled project triggers and prompt templates from Home, phone or `loom examples install` without replacing existing examples.

- Extend existing tool counters with correlated outcomes, failure rates and measured average duration by tool and agent in `loom insights tools`, project APIs, Observatory and phone cards (#450).
- Extend existing turn-duration metrics with first-output and turn p50/p95 by model and agent, durable stream timing, `loom insights latency`, APIs and Observatory charts (#450).
- Approval wait percentiles, responders and most-asked commands in `loom insights approvals` and Observatory, with confirmed owner/owner-phone suggestions for non-shell tool-wide allow rules (#450).
- Extend digest error collapsing with normalized failed-turn groups, counts, last-seen times and example links in `loom insights errors`, project APIs, Observatory and the phone (#450).
- Compare adjacent periods for turns, finish rate, spend and changed lines via `loom insights compare --period 7d`, the project API, Observatory tiles and digest direction markers (#450).
- Extend the event log with filtered, paginated `loom events` queries, a project query API and an Observatory table with saved per-project filters (#450).
- Project reliability and speed alert rules for finish rate, turn minutes, errors per hour and queue depth, persisted and evaluated by the daemon with existing desktop/phone notifications; CLI, web and phone create/list/pause/test controls (#450).
- Extend existing file diff statistics with edit, re-edit and rewind hot spots via `loom insights files`, project APIs and an Observatory card that opens files (#450).
- Agent working-time timesheets by project, agent and UTC day, excluding recorded human waits and overlapping work; `loom insights hours --csv`, project APIs, an Observatory chart and phone summary (#450).

- Price overrides in USD per million tokens through `loom prices`, `/api/prices`, and Settings → Models, shared by existing estimates without inventing unknown prices (#452).
- Export existing usage breakdowns by agent, model, chat or day with date filters, JSON/CSV CLI and API output, a Usage download, and phone sharing; exports include every chat (#452).
- Per-chat spend caps through `loom chat:budget`, the project API and web/phone chat cost menus, with a needs-you state and Raise action before another turn starts (#452).
- Calendar-month project budgets with an 80% warning, month-end run-rate projection, CLI controls, and progress bars in web and phone Usage (#452).
- Per-project spend alert preferences in Settings and `loom budget:alerts`, delivering agent, chat, daily model and monthly warnings/pauses through configured Slack, Discord, SMTP or paired-phone push destinations (#452).
- What-if token repricing with `loom costs:whatif`, the project API and “On another model” chat controls on web and phone, preserving unknown-price markers (#452).
- Extend existing cache-hit percentages with per-model money saved at known cache prices in Usage, `loom costs --cache`, CSV exports and phone usage bars (#452).
- Compare model prices, catalog context sizes, last health latency, recorded finish rates and average costs through `loom models:compare` and the web model picker (#452).
- Extend existing recorded standings and saved fleets with budget-aware `loom fleets:suggest`, `/api/fleets/suggest`, and web/phone fleet-editor suggestions with a reason for each pick (#452).
- Opt-in Saver mode at a chosen share of daily or monthly spend, selecting a named alias only when there is no explicit agent, chat or turn model; configure it on web/phone or `loom budget:saver`, with a composer indicator and thread note (#452).

- Add tasks to active Orchestra runs with optional worker/model and dependency selection through `orchestra:add`, the project API, web and phone (#453).
- Skip individual Orchestra tasks without aborting the run; dependent tasks retain an explicit skipped reason, with CLI, web and phone controls (#453).
- Hold and release an Orchestra run's dispatch while current workers finish; durable Held indicators and controls on web, phone and CLI (#453).
- Extend the existing plan-only preview with validated rename, remove, reorder and reassignment editing on web/phone, plus `orchestra:approve --plan edited.json` (#453).
- Replay saved Orchestra plans with `orchestra:rerun`, optional replacement fleets and failed-task selection, and Run again on web/phone (#453).
- Compare two saved Orchestra runs through `orchestra:diff`, the project compare API and web/phone views of outcomes, elapsed time, cost and changed files; complements the existing Ask several agent comparison (#453).
- Export complete Orchestra run reports with goals, task results, costs, times, changed files and open questions via `orchestra:report --md`, API, web Download and phone Share; complements worker progress reports (#453).
- Require per-worker done checks with `--check` and recipe/run options; bounded repair rounds return failure output to workers before integration, with web/phone configuration (#453).
- Extend existing worker timeout support with `--task-minutes`: tasks exceeding their per-turn limit need a human to Extend, Reassign or Skip, available through API and web/phone (#453).
- Broadcast notes with `orchestra:say` and web/phone Note to all: current workers receive live steering or a queued follow-up, and later worker briefings retain the note (#453).

- **Review inbox (#454).** `loom review:inbox`, the scoped API, a Home card and the phone inbox collect unreviewed chat and run changes, including unmerged run task branches. Loaded projects share cached event projections; unopened projects are reported without starting agents, and clients refresh once a minute or on request.
- **Keep or discard a hunk (#454).** Web and phone diffs can stage or discard a version-checked hunk, with Undo for the last discard and protection for unrelated staged files and project boundaries.
- **Loom line attribution (#454).** `loom blame <file>[:line]` and “Who wrote this?” trace recorded line edits to their chat, turn, agent and prompt, remapping line offsets through later turns.
- **Change summaries (#454).** Extends the existing review triage with per-file plain-language summaries, lockfile and large-change flags, `loom review:summary`, and web and phone review panels.
- **Resolve conflicts with an agent (#454).** `loom git:resolve` and web/phone controls hand both sides and the base to the selected agent, including conflicts prepared from an Apply or landing branch; Visible conflict actions open the review panel; failed hand-offs abort only merges they prepared. Holds are local to the project checkout, clear after an external commit or abort, and can be released explicitly.
- **Verify before commit (#454).** Owner-configured project commands run asynchronously after existing secret checks and before manual, automatic and split commits in that checkout. Verification defaults to ten minutes (`verifyTimeoutMs` is configurable); failures and timeouts hold the commit, retain output, and can be sent to an agent from CLI, web or phone.
- **Split commits (#454).** `loom git:split [--apply]` proposes offline file groups by directory and type, optionally refined by a model; web and phone editors can adjust groups before committing through existing hooks and safety checks.
- **Pull request review (#454).** `loom review:pr <number|url> [agents…]` extends existing read-only reviewers to GitHub and GitLab diffs, with saved editable comment drafts on web and phone for users to copy and post themselves. Scoped callers can fetch only the project origin repository; owners may review other repositories.
- **Viewed files (#454).** Versioned per-chat and per-run markers show review progress on web and phone; subsequent file changes invalidate viewed state and return changes to the inbox.

- Debounced file-change triggers with `--on-change`, `{{files}}`, admin-only configuration, bounded 15-second checks in open projects, and exclusion of `.git`, `.loom`, and worktrees (#455).
- Project event triggers for failed turns, merged PRs, failed CI, completed Orchestra runs, and expired approvals, with event fields and protection against self-triggering and automation chains (#455).
- Branch triggers watch local and fetched remote-tracking commits and supply `{{commits}}` and `{{range}}` (#455).
- Plain-language schedules preview their cron expression and next five runs in CLI, web, and phone; creation and editing retain the existing admin-only gate, with run/pause/resume available to the owner’s phone (#455).
- Trigger conditions for clean/dirty trees, file globs, local hours, and owner-only bounded commands record skipped firings in run history (#455).
- Owner-managed automation quiet hours hold triggers and timed queue prompts durably and release them afterwards, with web and phone held counts (#455).
- Extended existing signed Orchestra completion webhooks into project event subscriptions with the same secret and headers, durable delivery logs, retries, and Send again controls (#455).
- Schedules, incoming webhooks, and event triggers can queue Orchestra recipes, Orchestra goals, or saved routes (#455).
- Public URL watches detect page or selected JSON-value changes with old/new prompt values, bounded responses and timeouts, and DNS-pinned public-address checks (#455).
- Pause all automation indefinitely or for a duration; triggers pause after configurable consecutive failures and notify the owner through the existing needs-input channel (#455).

- **Repo prompt templates (#456).** `loom shared templates publish <name>` writes `.loom/shared/templates/<name>.md`; web and phone Team libraries show validated Team entries alongside personal templates, with variable rendering.
- **Repo Orchestra recipes (#456).** `loom shared recipes publish <name>` writes `.loom/shared/recipes/<name>.json`; CLI, web and phone can explicitly run a shared recipe, with actionable errors for fleet entries unavailable locally.
- **Pass a chat (#456).** `loom pass @login --chat <id> --note "…"` and web/phone Pass actions deliver an expiring read-only hand-off with a summary, branch and open questions through the existing encrypted teammate mention. Links use a reachable address when available and explain when a teammate needs Share-live or network access.
- **Team standup (#456).** `loom team standup --since 1d [--post slack|discord]` and web/phone Team cards group starts, merges and waiting work by person using the existing feed, presence and local history; posting is POST-only and requires the owner or a bridge bound to that project.
- **Review requests (#456).** `loom share --review @login` and web/phone review actions share a changes snapshot through a mention. Visitors can approve or request changes with a note; verdicts appear as chat annotations and never enter agent input.
- **Shared-chat comments (#456).** Read-only visitors can comment on a message with a self-reported name. Links cap lifetime submissions at 100; owners can reply or remove annotations on web and phone, including after revocation. Dollar sequences in comments and transcript labels remain literal.
- **Share changes (#456).** `loom share --changes`, Source Control's Share changes button and phone sharing create expiring read-only file lists and redacted per-file diff snapshots, including new files.
- **Share-link controls (#456).** Optional passcodes, successful-open counts, last-opened times and an opt-in first-open desktop/web/phone notification extend existing read-only links. Passcodes are hashed and visitor grants expire with the link. Stored payloads are cleared on revocation or expiry cleanup, annotations are retained for 30 days after expiry, and link reads are cached.
- **Follow in Share live (#456).** Guests can follow the owner's scroll position and open-file preview in their shared chat; presence shows who is following. File previews are sent only while a guest follows, with immediate updates on entry and chat switches. Following pauses when the owner leaves the shared chat and never opens a private chat.

- MCP `loom://` resources expose scoped chats, memories, boards and Orchestra run reports over HTTP and stdio (#457).
- Existing named prompt templates are also MCP prompts, with required arguments from their `{{variables}}` (#457).
- Six MCP tools expose the existing queue, approvals, task retry, review, costs and triggers with project access checks (#457).
- `loom_consult` asks another agent or model a read-only side question, records the exchange in the asking thread and charges its usage to the asking agent (#457).
- Extend the existing Loom-tools switch with per-tool project controls in web Preferences and phone Tools, plus attributed call logs and `loom mcp:log` (#457).
- `loom api` makes authenticated daemon calls with inline or file JSON and a nonzero exit on HTTP errors (#457).
- Owner-enabled project hooks execute `.loom/hooks/turn-finished`, `needs-you` and `run-completed` with bounded execution, JSON stdin, project logs, CLI and web/phone controls; consent stays outside the repository (#457).
- Draft a disabled, editable SKILL.md from a finished chat using `loom skill:from-chat`, the web Save as skill menu or phone Tools; `loom skill:lint` checks front matter (#457).
- TUI Orchestra and Approvals tabs and palette entries show runs, live tasks and pending decisions, with task retry and allow/deny commands (#457).
- `loom wait <chat|run>` waits for a chat to become idle or a run to settle, with outcome exit codes, timeout and one-object JSON output (#457).

- **Desktop tray (#459).** Running-turn count, needs-you and running-chat menus, chat navigation and a quick-send window; Preferences offers “Keep Loom running in the tray when the window closes” (opt-in on Windows/Linux); a missing tray host falls back to quitting. Tray refreshes run every 10 seconds.
- **Mission control (#459).** A live cross-project chat grid with last line, elapsed time, reported cost and inline Stop/Steer, available from Home, the palette, `GET /api/mission` and `loom mission`. Orchestra/Crew controls target their own instances and label when Stop ends the run or crew. Event-driven projections avoid per-chat history scans; windows and panes share 10-second polls.
- **Needs-you inbox (#459).** Pending approvals, agent questions, failed turns and paused runs in one panel with j/k and a/d triage, sidebar count, `GET /api/inbox` and `loom inbox`; scoped devices see only their projects. Loaded logs use bounded, incremental projections, dormant paused metadata is cached without opening event logs, and later turns clear resolved failures.
- **Named layouts (#459).** Split persistence already existed; named arrangements now retain each pane's project/chat and reopen from the palette or desktop Window menu, with owner-device persistence and per-window active arrangements.
- **Chat pop-outs (#459).** Browser and desktop windows open a chat with minimal chrome, independent navigation and the existing live event stream shared with the main window.
- **Project notes (#459).** Daemon-stored Markdown notes in a right-side pad, selection-to-chat sending, `GET/PUT /api/projects/:id/notes`, `loom notes`, and phone read/edit views; revision checks prevent overwriting edits from another device.
- **Custom colour themes (#459).** Extends existing light/dark and accent presets with four bundled themes, validated JSON import/export and live previews with Apply/Cancel in Preferences → Appearance.
- **Project organisation (#459).** Chat pinning/folders already existed; projects now support pins, named collapsible sections and drag ordering, saved for the owner and refreshed across windows.
- **Recent-chat switcher (#459).** Ctrl+Tab / Ctrl+Shift+Tab preview recently used chats across projects and open the selection on release, preserving independent split-pane selections.
- **Files from this chat (#459).** A panel and `loom chat-files` index received attachments and produced images/screenshots, with authenticated open/download, copy-path and jump-to-message actions, confined to existing files inside the source project, with code-reference fragments and line numbers normalized.

- **Agent profiles (#458).** Save kind, model, effort, access and standing instructions with `loom profiles save|list|rm`; use `loom agents:add --profile` or the web and phone Add agent profile pickers.
- **Archive improvements (#458).** Extend existing archive menus with `loom chat:archive --restore`, archived-only lists and search, phone archive browsing, and optional per-project idle auto-archive.
- **Chat labels (#458).** `loom chat:label` and web/phone label editors add colored chips and label filters to chat lists.
- **Turn time limits (#458).** Project and agent settings bound turn duration, interrupt the exact agent through existing admission controls, and show needs-you with Continue; configure from Settings or `loom agents:limit --turn-minutes`.
- **Idle sleep (#458).** Stop idle processes while preserving roster, baton and saved sessions; wake on the next message and show Asleep in the web, phone and `loom agents`.
- **Catch me up (#458).** `loom catchup` and unread controls summarize new activity offline, with an explicit helper-model opt-in.
- **Duplicate agents (#458).** `loom agents:clone --count --model` and web/phone Duplicate actions copy settings into independent sessions without copying environment secrets or native session IDs.
- **Per-agent environment (#458).** Owner and unscoped-device editors and `loom agents:env` set private daemon-side values for process startup; clients see names only, event and stream output redact values of at least eight characters, and backups exclude them.
- **Retry policy (#458).** Optional bounded retries with backoff handle rate-limit/network failures only when no file changed, retain Stop/admission and budget checks, and show and account for each attempt.

- **Phone Now (#460).** Running turns, unanswered questions and approvals from every paired computer open the correct project and chat; background requests use independent pairing transports. Held approvals include their deadline, retry when quiet ends, and leave a visible timeout entry. Also available in the web panel and `loom phone now`.
- **Phone quiet hours and snooze (#460).** Shared owner nightly windows defaulting to the phone/browser timezone, Snooze 1h / until morning and an explicit hold-approvals choice are persisted by `PUT /api/push/quiet` and enforced before push delivery; phone, web and CLI controls are included.
- **Per-chat notifications (#460).** Long-press a phone chat row or use the web chat menu to choose all, needs-you only or muted; the daemon shares owner preferences across web and phones; scoped pairings stay isolated. Chat mute always allows approvals. `loom phone notify` changes the same preference.
- **Notification text replies (#460).** Finished-turn and question alerts offer Reply, routed by pairing identity through the existing persistent outbox and delivery receipts after the biometric lock opens; reconnect retries also cover non-active computers.
- **Phone quick replies (#460).** Editable, reorderable local chips above the composer insert Continue, Run the tests or Explain that; the web composer has matching locally saved replies.
- **Phone wide layout (#460).** Tablet and landscape screens show a project tab rail, chat list and the existing project pane together; switching tabs and chats keeps the screen's existing draft state.
- **Morning brief (#460).** A phone Board card combines yesterday's finished turns and spend with waiting PRs across paired computers, including unavailable-source notices. An optional local daily reminder opens the Board; web and `loom phone brief` expose the same report.
- **Phone chat swipe actions (#460).** Swipe a chat row for existing pin/read controls plus mute, with haptic feedback and an undo toast; long-press provides the same accessible actions.
- **Phone trigger editing (#460).** Extends the shipped run/pause list with owner-phone schedule and webhook creation/editing, agent selection, next-runs preview and one-time webhook secrets. The existing API accepts `phoneEditor: true` for these owner operations while preserving legacy clients.
- **Phone text size and contrast (#460).** Device-local text scale and high contrast apply to chat, diffs and terminal output, with matching web appearance controls.

## [2.1.0] — 2026-11-19

**Loom 2.1: plan, steer, and share the work.** Preview Orchestra plans, retry individual tasks,
save recipes, and tune model routing; review and explain shared memory; keep working from your
phone with offline sending; and connect teams and integrations with clearer safety controls.
Release notes: docs/release-notes/v2.1.0.md.

### Added

- Retry an individual failed, blocked, or stalled Orchestra task on another agent/model from the API, CLI, web, or phone, preserving its worktree (#417).
- Extend existing Orchestra USD budget pauses with validated run options, web/phone budget controls, and an explicit budget-increase API that resumes pending work (#417).
- Export Orchestra task graphs as Mermaid with `loom orchestra:graph`, the graph API, and web/phone copy actions (#417).
- Save named Orchestra recipes containing a goal, resolved fleet, and run options; launch from web/phone or `loom recipes run <name>` alongside existing queue recipes (#417).
- Detect stalled Orchestra workers after a configurable period without output or reports and offer reassignment without freeing their occupied slots prematurely (#417).
- Extend the existing Orchestra timeline strip with durable per-attempt start, end, report, and reassignment events, a timeline API, and a phone timeline (#417).
- Limit parallel Orchestra workers by agent kind within each run, in addition to the existing overall parallel limit (#417).
- Preview planner output with `--plan-only` and explicit approval before workers start; retain the separate existing plan-file mode (#417).
- Send signed run-completion webhooks using a private project secret, with delivery outcomes visible in web and phone run views (#417).

- **Model aliases (#418).** Owner-managed names such as `fast`, `smart` and `cheap` work in model fields, chat picks, helper models and fleet specs; configure them in Settings → Models or `loom models:config`.
- **Fallback controls (#418).** Extended the existing model-agent 402/429 fallback chain with validated web/phone editing, alias and provider-qualified candidates, and daily-cap enforcement; CLI agents retain their existing quota relay.
- **Project reasoning defaults (#418).** Set low, medium or high effort in web/phone model settings or `loom models:effort`; explicit agent, chat and turn choices take precedence.
- **Model health (#418).** Settings and `loom models --health` probe configured provider models with a bounded one-token request and retain latency and the last probe error.
- **Composer estimates (#418).** Extended the existing rough token count with known context, the selected model's estimated input/output cost, and explicit unavailable-price handling on web and phone.
- **Daily model caps (#418).** Owner-configured USD/token caps aggregate recorded usage across projects, warn at 80%, refuse subsequent turns at 100%, and reset at midnight UTC.
- **Scoreboard CSV (#418).** Export recorded model standings with `loom scoreboard --csv`, the web download button, or phone sharing; quoted cells preserve data and neutralize spreadsheet formulas.
- **Agent option validation (#418).** Validate argument arrays, typed options, sampling and effort before saving; web/phone editors and `loom agents:options` show actionable errors without replacing valid configuration.
- **Weekly scoreboard digest (#418).** `loom digest --scoreboard`, the web scoreboard and phone model settings summarize seven days of results; owners can opt into a once-per-Monday UTC desktop notification that survives restarts.

- **Ask the brain (#451):** offline answers with cited memory ids through `brain:ask`, the project API and web/phone Memory; the configured helper model is an explicit opt-in.
- **Memory tags (#451):** persistent tags, editable chips and filters on web/phone, `brain:tag`, and `--tag` on search, list and export; tags survive portable round trips.
- **Path-scoped memories (#451):** `brain:add --paths` and web/phone editors restrict briefings to mentioned files or recent chat edits, including pins, with file matches in `brain:why`.
- **Project brain inbox (#451):** opt into review before saving extracted memories, then approve, edit or reject through the project API, web/phone or `brain:inbox`; pending proposals never enter retrieval.
- **Brain packs (#451):** save filtered packs, install JSON files or owner-authorized bounded public URLs, list and remove whole packs using `brain:pack` and web/phone controls while preserving scope, privacy, expiry and outside-content trust.
- **Memory usage and feedback (#451):** extend existing usage counts, web sorting and turn explanations with Helpful/Wrong feedback, review of wrong memories, phone usage sorting and `brain:stats`.
- **Docs as knowledge (#451):** `brain:sources` and web/phone controls index repo Markdown/text into read-only chunks, refresh changed files before retrieval with bounded, failure-tolerant scans and stable chunk ids, and cite file/line origins in answers and turn explanations.
- **What the brain learned (#451):** `brain:diff --since 7d`, the project changes API and web/phone change strips show additions, edits, merges and archives from the event journal.
- **Learn from merged PRs (#451):** tracked merge events collect PR titles, descriptions and review comments as lower-trust, chat-scoped memories; review mode holds them in the project inbox learning starts with new merges, skips short comments, caps proposals and stops retries after three failures.
- **Brain interview (#451):** `brain:teach` and web/phone forms ask for test commands, conventions and areas to leave alone, then save the answers as typed project memories.

- **Memory search filters (#419):** combine kind, learning agent and inclusive creation dates in the web/phone Memory views and `loom brain:search` flags.
- **Markdown brain export (#419):** extend JSON export with `loom brain:export --md docs/BRAIN.md` and web/phone controls; repo writes require owner/admin, stay inside the repo and preserve existing files.
- **Duplicate memory review (#419):** extend exact deduplication with near-duplicate suggestions and a reviewed merge that keeps both histories and archives the other memory.
- **Pinned memories and priority (#419):** persist pins and priority, include every eligible pin even beyond the retrieval limit, and expose controls in the web, phone and CLI.
- **Stale memory review (#419):** flag memories unused for 30 days, including never-used memories, and archive/restore them without losing history.
- **Markdown memory import (#419):** extend JSON import with Markdown files, pasted Markdown and bounded public HTTP(S) URLs; preserve scopes on round trips and mark URL content untrusted.
- **Chat-only memory controls (#419):** expose the existing chat scope in web/phone creation and editing and CLI creation; prevent cross-chat deduplication, retrieval and team-sharing leaks.
- **Memory history revert (#419):** extend the event history with before/after values, changed fields, device attribution and audited reverts, available in web, phone and CLI.
- **Per-turn memory explanations (#419):** save the actual memory text, scores and selection reasons at dispatch, view them in chat/Memory or `loom brain:why`, and include explicit pins in native continuity packets.

- **Customizable shortcuts (#422).** Settings ▸ Shortcuts records device-local bindings, rejects conflicts, supports disabling/resetting bindings, and updates desktop menu accelerators and palette labels.
- **Restore the shell (#422).** Project/chat and split-layout persistence already existed; reopening Loom now restores split mode and the active project tab, and the phone remembers its project, chat and tab per machine. Explicit links take precedence.
- **Recent palette commands (#422).** The eight most recently used commands appear first, deduplicated and remembered on this device.
- **Notification history (#422).** A searchable palette command opens the last 100 toasts with timestamps, links back to their chats, and a clear-history action.
- **Accessibility preferences (#422).** Text sizes and OS motion support already existed; Settings now adds a persistent reduced-motion override, including tab transitions, and appearance changes propagate between windows. The phone keeps native font scaling and accessibility motion preferences.
- **Selected-chat synchronization (#422).** Ordinary windows on the same browser profile follow project/chat selections without rebroadcast loops; split panes retain independent conversations.
- **Global chat search in the palette and phone (#422).** Reuses the existing daemon search and `loom find --all`, preserving project-scoped access and guest refusal; unopened projects now return saved chat titles too.
- **Accent presets on the phone (#422).** The six web presets already existed; the phone now offers the same device-local choices, and web windows apply accent changes live.
- **Actionable empty tabs (#422).** Existing empty-state explanations now have direct task, memory and agent actions on web/phone; Team retains its create/join flow and gains a useful fallback when team access is unavailable.

- **NDJSON turns (#426).** `loom ask --json` and `loom send --stream` stream live text deltas, durable events and per-chat outcomes, with request-correlated queued sends, timeouts and interruption exit codes. `loom send --json` still prints one object; it now implies `--wait`.
- **Complete shell suggestions (#426).** Existing command-name completions now derive commands, aliases, subcommands and short/long options from Commander for Bash, Zsh and Fish, including user aliases.
- **Watch an Orchestra run (#426).** `loom watch --run <id>` reuses Orchestra progress events to follow run, task and report changes through completion; `--json` emits only NDJSON and interruption closes the watcher.
- **HTML chat export (#426).** `loom export --format html` reuses the existing standalone replay renderer. The web export is labelled HTML, and phone Project tools can save or share the same HTML file.
- **Starter templates (#426).** `loom init --template web|node|library` and `--list-templates`, plus web and phone new-project pickers, create dependency-free starters without overwriting existing files. Template creation requires an owner or unscoped device.
- **Config validation (#426).** `loom config validate`, project Settings on the web and Project tools on the phone validate the actual `.loom/config.json`, explaining JSON, field-type, duplicate-id and unresolved-agent errors even when the daemon retains its last good config.
- **Agent-facing tools (#426).** `loom_scoreboard`, `loom_fleets`, `loom_try` and `loom_memory_list` expose the existing APIs over both MCP transports, preserving project scope and the owner-only demo/fleet boundary.
- **User command aliases (#426).** `loom alias set <name> -- <command> [args...]`, `list` and `rm`, plus web Settings → CLI aliases, persist literal argument lists, reject cycles and preserve built-in commands. Scoped tokens and shared-chat guests cannot manage machine-wide aliases.
- **TUI scoreboard (#426).** A fifth tab, `/scoreboard` and a palette entry show the existing recorded model standings, refresh live and preserve unknown cost/rate markers. Phone Project tools also provides a scoreboard with time-window filters.

- Generate per-turn commit subjects from the prompt and diff, with an offline template and an optional configured model (#420).
- Draft editable PR descriptions from a chat with `loom pr:describe`, source control and phone controls (#420).
- Opt into a Git branch per chat, created on the first reported edit and reused on later turns (#420).
- Show per-agent lines added/removed and unique file counts in project insights, the API and `loom git:stats` (#420).
- Harden existing single-file checkpoint rewind against path patterns and symlink escapes, and expose it on the phone (#420).
- Preflight Orchestra integration with Git merge prediction and report conflicts before merging (#420).
- Attach standard, security or release review checklists to reviews and PR drafts across CLI, web and phone (#420).
- Honor repository hooks for Orchestra and crew commits, preserve unrelated staged files in turn commits, and surface Git failures in the thread (#420).
- Suggest CHANGELOG bullets from a merged branch's commits in CLI, web and phone (#420).

- **Project tool rules (#427).** Extends Auto's existing allow globs with explicit allow/deny tool patterns, deny precedence in every mode, owner/device safety settings, `loom safety`, and web/phone editors. Adapters that cannot intercept tools refuse hard policies.
- **Secret checks before Git writes (#427).** Extends the existing review scanner to Loom's manual and automatic commits and pushes, including outgoing history. Blocks detected credentials with operation-scoped owner/device overrides in API, CLI, web and phone.
- **Protected project paths (#427).** Relative glob rules prevent agent edits, including symlink and hard-link aliases. Protected-path policies refuse shell and opaque tools that cannot guarantee path protection.
- **Project approval deadlines (#427).** Makes the existing 30-minute auto-deny configurable through safety settings and displays expiry on web and phone approval cards; late answers cannot release expired calls.
- **Visible permission and sandbox status (#427).** Extends existing composer chips with effective sandbox labels, including explicit Codex sandbox overrides, and makes the web indicator visible outside Developer mode; phone shows the same status.
- **Shell command denylist (#427).** Project command patterns block intercepted shell calls before execution, even in Bypass or with allow rules. The safety editors expose the denylist alongside protected paths.
- **Credential redaction (#427).** Extends diagnostic-only redaction to persisted transcripts, historical reads, approval previews, live streams and transcript exports; streaming credentials are held across chunk boundaries.
- **Project permission presets (#427).** Strict, normal and trusting presets apply permission modes and approval deadlines together, with strict protected paths, team-policy checks and refusal to change policy during active work.
- **Risky activity audit (#427).** Extends the existing owner-only audit with `loom audit --risky`, risky tool calls, safety denials, approvals and secret overrides; project safety screens can display the report.

### Fixed

- **Explorer's "Open in terminal" ran shell syntax in folder names (#430).** The `cd` it typed double-quoted the path, so a folder named `$(…)` or with backticks ran as a command. It is now single-quoted for POSIX shells (`cd /d "…"` for cmd.exe).
- **Agent pictures from `.loom/config.json` could inject HTML (#430).** A hand-written `avatar` reached every client unchecked, and the web app checked only its `data:image/…` prefix before writing it into an attribute. The daemon now reports a picture only when the whole value is a small PNG/JPEG/WebP data URL (the avatar API's own rule), and the web app validates and escapes it in the thread, the agent glyph and Project settings.
- **`loom send --wait` to a busy agent printed the running turn's result (#430).** A queued send now waits for the `turn_started` carrying its own request id and reads its outcome from there; a send that ran at once or answered a question reads as before.
- **`loom route` hung when the route failed while starting (#430).** A first step that couldn't start (quarantined, over budget) failed the route inside the start call, before the CLI subscribed. A route that comes back already over now exits at once with its reason, and following is backed by polling the route's state.
- **TUI `/prompt` sent to the agent selected at startup (#430).** It now uses the agent selected now (and the current baton holder and project name) for substitution, handoff and sending.
- **Source Control's five-second refresh wiped a half-written commit message (#430).** The draft, and its caret while focused, survive redraws and switching rail views; it clears after a commit.
- **Phone: leaving Terminal silenced the chat on Loom Cloud (#430).** Both screens share one relay client, and the Terminal's stream replaced the chat's then unsubscribed it. Readers of the same feed now share one subscription, and closing one leaves the others reading.
- **Phone: a dropped Loom Cloud connection left requests pending forever (#430).** Closing the relay client now settles every request in flight with a 503 (so callers' error handling and spinners finish) and answers new ones the same way.
- **Phone: a late 401 from one computer unpaired another (#430).** A 401 now forgets only the pairing that made the request (that address and token); a repeat, or one for a token since replaced, changes nothing, and the screen only moves when the active computer was the one revoked.
- **Phone: replies missed while the feed was down never appeared (#430).** On every stream (re)connection the chat now fetches the events since the newest one shown and reconciles the replies being typed, so a reply that finished offline shows up and a stale half-reply goes.

- **Model tools stay inside the project through symlinks (#431).** `read_file`, `search`, `write_file` and the write preview now resolve every existing path component (and refuse dangling links) before checking containment and the `.git`/`.loom` exclusions, so a link like `leak -> /elsewhere` can no longer read or write outside the project.
- **Model agents run only the tools they were offered (#431).** A tool call the provider returns is executed only if that hop advertised it: `tools: false` runs nothing, `write: false` never writes even under `bypass`, and a model that keeps calling tools past the hop limit is stopped instead of looping.
- **Stop cancels a turn waiting for a daemon slot (#431).** A turn queued behind the turn gate counts as running for Stop; stopping it leaves the gate without taking a slot, and the prompt never runs.
- **Stopping an ACP agent settles its pending requests (#431).** `stop()` rejects outstanding JSON-RPC requests, and a request made with no process refuses at once, so a send waiting on `initialize` or `session/prompt` no longer hangs forever holding its turn slot.
- **Memory updates learned from outside content are untrusted (#431).** An extractor UPDATE from a turn that read web, issue or PR content now marks the memory untrusted (an existing untrusted flag is never cleared), so it is no longer published to the team as trusted.
- **Brain export/import keeps privacy, trust and expiry (#431).** Exports carry `private`, `untrusted` and `expiresAt` and leave expired memories out unless asked; imports keep those flags (a malformed flag errs private/untrusted) and skip entries that have already expired.
- **Making a shared memory private keeps it for its author, and clearing private shares it again (#431).** A withdrawn team memory stays in the author's own briefing pool, and once it is shareable again it is re-published instead of staying withdrawn forever.
- **An edited team memory starts its confirmations over (#431).** When an author's edit or re-publish changes a memory's content, teammates who confirmed the old text no longer count as confirming the new text — on the reference hub and the hosted hub (`supabase/migrations/0014_zones_and_confirmations.sql`).
- **Lease checks cover every hard zone a claim touches (#431).** The coordinator, the reference hub and the hosted hub's `claim_lease`/`extend_lease` (migration 0014) now refuse a claim when any of its hard zones is held, not only the first one listed.
- **Skill install and removal can't escape through a symlinked `skills` directory (#431).** Installing, authoring and removing a project skill now resolve the real destination and refuse anything outside the real project root, so `skills -> /elsewhere` can't redirect a copy or a forced recursive delete.
- **Onboarding retries never delete a directory they didn't create (#431).** Each clone attempt goes into a staging directory the job creates; only that is cleaned up on failure, and a finished clone moves to the destination without replacing anything there (it lands at `name-2` if the destination filled up meanwhile).

- **Alert webhooks after phone access is on (#428).** Without `LOOM_WEBHOOK_SECRET`, `/api/webhooks/alerts` now requires the request's own socket to be loopback (with a loopback Host and no relay marker), not just the daemon's primary bind address. Before, a LAN or tailnet listener added by phone access, or a relayed request, could quarantine agents and move the baton unauthenticated.
- **Screenshots from scoped tokens (#428).** `POST /api/projects/:id/preview/screenshot` is refused to project-scoped tokens. The daemon's browser runs on this machine, so it could load `/api/bootstrap` and photograph the admin token.
- **Provider changes from scoped tokens (#428).** Creating, updating and removing providers (`POST`/`DELETE /api/providers/:id`) needs an owner or unscoped token. Before, a scoped token could point a provider at its own host and collect the stored key on the next model refresh.
- **Revoked and expired sockets (#428).** Revoking a device now closes its open WebSockets. A Share-live guest's socket closes when its link expires and gets no frames after that. Terminal input re-checks the credential, and the heartbeat re-checks every socket.
- **Push notifications across project scopes (#428).** Push recipients are now filtered by the event's project, and for a guest by its chat, so a device paired for one project no longer receives another project's questions, replies or approvals.
- **Console logs across project scopes (#428).** `GET /api/logs` returns a scoped token only its own projects' records, with nothing daemon-wide. `DELETE /api/logs` needs an owner or unscoped token.
- **Prompt history across project scopes (#428).** The machine-wide prompt library and Recent history (`/api/prompts*`) are refused to project-scoped tokens, so they can no longer read or clear prompts sent in other projects.
- **Attachment writes through symlinks (#428).** A new file's nearest existing ancestor must now resolve inside the project, and dangling links are refused. Before, a `.loom/attachments` linked outside the project, or a dangling link at the destination, wrote the file outside it.
- **Duplicate project runtimes (#428).** Concurrent first requests for a project now share one opening runtime. Before, each opened its own, and only the last one was ever closed.
- **Empty files in the explorer (#428).** `GET /api/projects/:id/file` on a zero-byte file answers with empty content. Before, it threw outside Express and the request hung.
- **Shutdown with phones connected (#428).** `close()` now terminates sockets on phone-access listeners and closes their connections, so an update's restart is no longer held open by a connected phone. The update restart also has a 15-second deadline.
- **IPv6 listeners (#428).** WebSocket connections on a daemon bound to `::1` or `::` no longer fail with an invalid-URL error before authentication.
- **Directory previews (#428).** The `/preview/<token>/` link minted for a folder now serves its `index.html` and no longer falls through to the bearer wall.
- **Loom Cloud with `--tailnet` (#428).** The relay now forwards HTTP and stream requests to the address the daemon actually listens on, not a hard-coded 127.0.0.1.

### Added

- **Doctor repairs across surfaces (#423).** Existing `loom doctor --fix` now includes repairs in a single `--json` report; the web and phone Operations panels apply the same safe project fixes and show the resulting checks.
- **Prometheus scraping (#423).** Admin-token `GET /metrics` exports persisted per-project turns, reported USD cost, errors and current queue depth, complementing the existing OTLP exporter.
- **Live daemon log rotation (#423).** The existing startup rotation now also runs every second while the daemon is up, retaining a capped 5 MiB previous generation without invalidating stdout/stderr descriptors.
- **Scheduled backups (#423).** `loom backup --every 1d --keep 7` persists a daemon schedule with private archives, successful-backup retention and one catch-up after downtime; `--status`, `--off`, and web/phone controls manage it. Worktree and backup archives are excluded from snapshots.
- **Redacted crash bundles (#423).** Uncaught exceptions write private diagnostic bundles with stacks, versions and a bounded redacted log tail; the newest ten are available to owners in web and phone Operations.
- **Project disk usage (#423).** `loom du` and project APIs report worktree, log and attachment bytes, including crew/proof and configured worktree locations; web and phone reports show unreadable paths and avoid following symlinks.
- **Worktree retention policy (#423).** Existing seven-day Orchestra cleanup gains configurable age/count limits, hourly sweeps, `loom worktrees:prune --dry-run`, and web/phone previews. Automatic removal preserves dirty or locked worktrees, active runs and branches.
- **Intervening update notes (#423).** CLI, web and phone update checks display the tagged changelog between installed and latest versions, including intermediate releases, with an explicit unavailable state when notes cannot be fetched.
- **Stale-session recovery controls (#423).** Existing stale reporting and reaping now have web/phone project reports and one-click reap; the new action rechecks that the session is still stale before interrupting and respawning it.

- **Phone quick actions (#421).** Home-screen New chat, Approvals, and Projects shortcuts on supported Expo builds, with pairing and unlock respected before navigation.
- **Phone haptics (#421).** Extend existing feedback to approval decisions and completed turns, with a persistent device-local switch to turn feedback off.
- **Offline phone sending (#421).** Persist messages with their chat, agent, and plan selection; retry on reconnect with durable daemon delivery receipts, and show failed or uncertain deliveries for review.
- **Phone chat search (#421).** Reuse the existing chat search API for results and message navigation; search loaded messages with an explicit offline indicator when disconnected.
- **Project push groups (#421).** Group notifications by computer and project on iOS and Android, preserving individual chat links and approval actions; include an Android SDK 52 grouping backport.
- **Phone theme continuity (#421).** Light, dark, and system themes already existed; theme changes now preserve mounted screens, drafts, and navigation state.
- **Phone biometric lock (#421).** Optional Face ID or fingerprint authentication on launch and return, including notification approval actions; cancellation keeps the app locked.
- **Share text into Loom (#421).** Android share intents and an iOS share extension open a project/chat destination and stage shared text for review before sending.
- **Ask about diff lines (#421).** Hold an added, removed, or context line on phone or web to stage a chat question with file, line, side, and code; web also supports split diffs and Alt+Enter.

- **Share expiry presets and countdowns (#424).** Extends existing expiring chat and Share-live links with read-only web/phone sharing controls, 1h/1d/7d choices, a ticking countdown, and project-scoped link revocation; CLI adds `share --expiry`.
- **Read-only Orchestra shares (#424).** Share one run's goal, task statuses and results with an expiring, revocable public link from the web, phone or `share --run`; local paths and worker credentials stay private.
- **Team activity filtering (#424).** The existing starts/merges feed now filters by person, repo and activity kind on web and phone, including mentions, without introducing a second feed.
- **Teammate mentions (#424).** Chat `@github-login` mentions notify matching teammates once per message through the encrypted team feed, web notifications and phone push, with a Team-screen destination.
- **Project approval roles (#424).** Choose which paired devices may approve tool calls per project from web, phone or CLI. Existing access is the default, owner devices retain access, and decisions record the answering device.
- **Team fleets (#424).** Existing personal fleets can now be shared through encrypted hub storage, managed on web/phone/CLI, and saved locally for the Orchestra picker. Only authors or team owners can replace or remove a shared fleet.
- **Audit CSV export (#424).** Export the complete selected period from the existing audit trail through API, web, phone or `audit --csv`, with CSV quoting and spreadsheet formula protection.
- **Revoke team invites (#424).** List and revoke active invites on web, phone or CLI; the hub invalidates copied links too. Team owners may revoke any invite and members their own.
- **Project presence dots (#424).** Extends existing chat presence to web and phone project lists, including live teammates on shared repos, with names and counts that disappear when people leave.

- **GitHub `/loom` issue comments (#425).** Webhook triggers can start a fresh chat for each signed command from a repository collaborator, with persisted delivery deduplication.
- **Linear completion on PR merge (#425).** Linked intake issues move to the team's Done state after their PR merges; failed transitions retry from the PR ledger.
- **Slack Orchestra commands (#425).** `/loom <goal>` starts an Orchestra goal through the existing Socket Mode bridge and its user/channel allow-lists.
- **Webhook template preview (#425).** Existing payload interpolation now has issue/CI presets and a side-effect-free preview in the API, CLI, web and phone.
- **Jira intake (#425).** Assigned open issues arrive through paginated REST intake, with credentials in providers, chat/Orchestra starts, PR backlinks and web/phone selectors.
- **GitLab MR feedback (#425).** Attach merge requests for pipeline failures and trusted inline/discussion feedback using the existing chat feedback modes and deduplication.
- **Discord Orchestra threads (#425).** Each run gets a persisted progress thread in a configured channel, with ordered updates and retry of failed delivery.
- **Schedule calendar feeds (#425).** Export iCalendar or subscribe using a private, revocable URL; web, CLI and phone expose the next 100 occurrences per schedule.
- **SMTP email digests (#425).** Schedule, preview and send the existing activity digest through TLS or STARTTLS, with owner/phone settings and passwords kept on the daemon.

- Pin messages per chat, with persistent pinned strips and message navigation on web and phone.
- Project Bookmarks lists and `loom bookmarks`, extending existing message stars across chats.
- Linked quote replies on web and phone, preserving source Markdown above the reply and sending it as agent context.
- Daemon-backed per-chat composer drafts shared by desktop and phone, with revision checks to protect concurrent edits.
- Named prompt templates with `{{variables}}`, web and phone forms, `/template name`, and `loom templates`, reusing the saved prompt library with owner-only writes.
- Copy source Markdown for individual messages or entire chats on web and phone, alongside the existing chat export.
- Remember expanded and collapsed tool outputs per message across visits and devices.
- Show the current chat's total cost, tokens, and completed turns in web and phone headers, using existing usage accounting.
- Open chats at their first unread reply with an Unread divider on web and phone, including replies before the latest history page.

- Retain refused queued prompts when resumed immediately after budgets or policy change (#429).
- Enforce team agent allowlists for resolved Orchestra orchestrators before setup and every turn (#429).
- Wait for Orchestra preparation and interrupted sends during abort, preventing workers from starting afterward (#429).
- Refuse Orchestra Apply during an existing merge and only abort merges started by Apply (#429).
- Preserve dirty Orchestra worktrees during cleanup and keep run directories when cleanup fails (#429).
- Prepare isolated worktrees before starting agents added, enabled, or reloaded at runtime (#429).
- Serialize Orchestra goal admission so simultaneous starts respect concurrent-goal limits (#429).
- Clear failed goal transfers' moving state durably and resume source execution (#429).
- Refuse chat moves while an associated Orchestra run can still write (#429).
- Skip removed agents during chat Stop and late turn memory extraction (#429).
- Hold the prompt queue when chat Stop interrupts either a turn or dispatch preparation (#429).
- Retry the failed chat's prompt instead of an interleaved prompt from another chat (#429).
- Resolve linked worktrees' actual Git directories for checkpoints and rewind previews (#429).
- Attribute turn changes using content snapshots, including further edits to dirty and untracked files (#429).
- Serialize trigger deliveries per project and trigger so concurrent first deliveries share admission and chat state (#429).

## [2.0.0] — 2026-11-17

**Loom 2: every agent, every model, as many as you want.** Fleets of agents on different models,
steering, Ask several and a model scoreboard; `loom try` and a guided walkthrough for someone
with no agents or keys; Home with Get started and one-click agent installs; Loom skills and an MCP
server so agents can drive Loom; and a phone app that starts anything from anywhere. Release
notes: docs/release-notes/v2.0.0.md. How the feature set was chosen: docs/v2/LOOM-2.md.

### Added

- **Chat titles, editor launchers, and diagnostic bundles (#407).** Default-named chats receive local titles after their first finished turn; `chatTitles: "model"` opts into bounded provider generation with local fallback. `loom chat:title` shows/sets titles without automatic overwrites of user names. Owner/unscoped editor discovery and project launch APIs back `loom open --in`, remember the last editor, and reject path/symlink escapes. `loom triage` saves redacted doctor results, versions and recent logs, optionally starts a diagnosis chat, and prints (never posts) issue bodies. Web/phone screens are separate work. Approach credit: T3 Code (MIT) for titles, editor labels and triage; Agent Orchestrator (Apache-2.0) for Open in Editor.

- **Get started progress and agent installs (#403).** `loom setup` / `--json` and `/api/onboarding` derive demo, agent, project, chat, fleet, phone, skills and optional sharing progress from real state, with persistent dismiss/restore. Owner/admin-only `loom setup install <kind>` and `/api/setup/install` run fixed npm commands, stream WebSocket progress and verify the installed version. `/api/setup/requirements` reports runtime tools, global npm permissions and disk space. Web and phone screens remain separate work. Approach credit: Agent Orchestrator and T3 Code.

- **Loom as an MCP server (#404).** `loom mcp-server` serves the agent tools over stdio, and `POST /mcp` serves the same tools with existing bearer authentication and project scope. `loom connect` registers Loom through Claude Code, Codex, OpenCode or Grok's CLI, with dry-run and listing support. The `loomTools` project option attaches temporary project-scoped credentials; Orchestra workers receive native report and memory tools automatically. Includes request-correlated waits, chat-message API, daemon-backed tests, and MCP setup/API documentation. Design reference: T3 Code's MCP server/toolkits (MIT).

- **Model scoreboard and saved fleets (#406).** `loom scoreboard` and `GET /api/scoreboard` aggregate model turns, costs, tokens, race/compare picks and recorded orchestra reviews across projects and 7-day, 30-day or all-time windows. Save reusable fleets with `loom fleets:save`, manage them through `/api/fleets`, and use `@name` in orchestra, compare and chain. Opt in to evidence-based selection with `loom compare --best N` or orchestra `-w best:N`; insufficient history retains the configured fleet. API contracts are documented for web and phone clients; screens are separate work.

- **Try Loom without an agent account (#402).** `loom try` and `POST /api/try` create a bundled todo project with free, offline Demo agents, real edits, simulated streaming and usage, steering, interruption, and Orchestra/race/compare support. Demo models are offered by the shared agent catalog. Web and phone tour screens are separate work.

- **Skills for agents (#405).** Bundle the MIT Loom skills (eight at 2.0, including loom-mcp) with a version stamp and sync script. `loom skills agents`, `install loom`, and `uninstall loom` inspect and manage agent CLI installs without a daemon, protect unmanaged folders, and support dry runs. Owner/admin install APIs and a shared onboarding helper accompany automatic startup updates of older managed copies (`agentSkills.autoUpdate`, default true). Startup installation approach credit: Agent Orchestrator (Apache-2.0). Web and phone screens are separate work.

- **Phone: Terminal and Files.** A Terminal tab opens a shell in the project (its own session, beside the desktop's) with Ctrl‑C, Tab, arrows and Esc keys; a Files tab browses the project tree and shows files read-only with line numbers and light syntax colouring. The terminal is now refused to project-scoped tokens and guests, over HTTP and the socket alike (#380).

### Fixed

- **Desktop Browser tab (#363):** external sites use an isolated Electron webview, so framing restrictions no longer block them. Back, forward and reload use native page history, and URL suggestions persist per project and pane. Permissions, downloads, popups and non-HTTP(S) navigation are denied. Web/phone and proxied localhost previews keep their iframe. Approach credit: Nuphos (Apache-2.0).

- **ACP agents receive the project's MCP servers.** New and loaded sessions now get enabled servers that pass health filtering, with arguments and environment for stdio and headers for HTTP/SSE. Remote servers are sent only when the agent advertises support for their transport.

### Added

- Move a chat between machines with `loom chat:move <chat> --to <runner>` and the owner-only chat move API (#364). Moves wait for the active turn, seal bounded history and eligible native resume cursors as team jobs, preserve imported authors/timestamps, and leave a source redirect. Targets retain the chat in a project and brief the next turn when native history is unavailable. Web and phone menus are separate work. Approach credit: Nuphos's runtime switcher.

- **In-place chat branches (#375).** Edit a prompt or retry a reply through the daemon API and `loom chat:edit` / `loom chat:retry`; list and switch with `loom chat:branches` / `loom chat:branch`. History, replay and extraction follow active ancestry, native resume cursors stay with their branch, and file rewinds require an explicit request with a checkpoint diff preview. API sibling metadata supports upcoming web/phone arrow controls. Approach credit: Agent Orchestrator (Apache-2.0).

- Start assigned GitHub or Linear issues in separate chats or queued orchestra goals with `loom intake` (#382). Owner/device APIs expose issue and session links; a durable ledger prevents repeat starts, PRs link back to their issues, and optional intake schedules are disabled by default. Linear supports environment or stored provider keys.

- **Several accounts per agent CLI (#379).** Register Claude Code and Codex accounts with `loom accounts add`, sign in with `loom accounts login`, and select them with `loom agents:add --account` or `options.configDir`. The owner/unscoped accounts API stores only labels and paths and asks CLIs for sign-in status. Quota Relay tries another account of the same CLI before switching kinds; Orchestra spreads fleet copies across accounts and persists the selection in `workerDetails`. Web and phone screens are separate. Approach credit: Agent Orchestrator's account switching (Apache-2.0).

- Compare one prompt across 2–8 coding-agent fleet entrants with `loom compare "..." -w agent@model,... [--wait]` and `POST /api/projects/:id/compare` (#377). Uses Orchestra races, with isolated worktrees, replies, diffs, cost, time and change statistics. `loom compare <run> --keep <task>` applies one result and removes the other worktrees. API shapes and events are documented for composer/phone clients. Approach credit: T3 Code's multi-model threads.

- **Share live: presence API and CLI.** The daemon tracks each guest socket and announced owner/device view in memory, with chat-scoped snapshots, typing updates, 20-second client heartbeats and 45-second expiry. `loom presence [chat] [--watch] [--json]` shows viewers; `loom chat` announces viewing and typing. Shared TypeScript contracts support the upcoming web and phone displays (#362).

- Per-message model and reasoning effort overrides through `POST /api/projects/:id/messages` and `loom send --model <model> --effort <level>` (#381). Overrides use chat-binding validation, leave chat and agent defaults unchanged, and stay with queued messages across chat edits and daemon restarts.

- **Private side questions (#376).** `loom btw "<question>" [--chat c]` and the side-chat API answer with the parent's agent and model without changing its log, memory or native cursor. Claude/Codex use separate read-only native forks, with recent-message context as a fallback. Side messages stream only to owners and unscoped devices. Web and phone drawer screens are separate work.

- PR feedback follows Loom-created PRs back to their owning chats (#378). Persistent watches queue CI failures and optional human review comments, including inline replies, with per-chat `off` / `ci` / `ci+reviews` settings. Merge and close notices end polling; owner-only attachment, listing APIs, `loom prs` and `loom prs:watch` support existing PRs. Approach credit: Agent Orchestrator lifecycle reactions (Apache-2.0).

- **Orchestra workers report progress during a turn (#374).** `loom report` and fenced `loom-report` messages persist checkpoints, requests for input, blockers, and completion reports. Run-scoped worker credentials authorize the report API; reports reach orchestra events and CLI `--progress`, and requests for input or blockers notify the orchestrator in a batch. Approach credit: Agent Orchestrator’s report coordinator (Apache-2.0).

- Per-chat agent, model and reasoning effort selection through the daemon API and `loom chat:create` / `loom chat:agent` (#370). Native providers and ACP use session selection where supported; process-bound adapters reuse separate model instances. Changing a chat leaves the running turn and agent defaults alone. Approach credit: T3 Code (MIT). Web and phone picker changes are separate.

- Steer a running Codex or Claude turn with `loom steer <text> [--chat <chat>]`, or the steering API. Unsupported or idle agents fall back to the prompt queue with a reason; queued prompts can be promoted, and accepted steering appears as a user message in the same chat. Agent status exposes `capabilities.steer` for clients (#373).

- Create projects from any directory with `loom new <name> [--agent kind[@model][xN] ...] [--no-git]`, or clone with `loom clone <url> [--name <name>]`. The daemon's owner-only creation API also accepts unscoped paired devices, reports clone progress over WebSocket and polling, and uses a configurable `projectsRoot` (default `~/Loom Projects`) without overwriting existing folders.
  - Credits: approach from T3 Code's AddProjectScreen (MIT).

- Orchestra fleets accept `agent[@model][:effort][xN]` in CLI, API and chain options, with distinct worker ids and per-spawn model/effort overrides (#369). Selections survive restarts and appear in planner briefings, plan files, CLI text/JSON and API/events for web and phone clients. Approach credit: Agent Orchestrator's `ao spawn --agent --model --effort` (Apache-2.0).

### Fixed

- Orchestra races honor the parallel limit and keep task ids unique for repeated agents and long model names (#369).

- **Phone: Triggers.** A Triggers tab lists each schedule and webhook with when it runs next and how its last runs went, with Run now and a Pause/Resume switch. The owner's own (unscoped) phone may now fire a trigger and switch it on or off; adding, editing and removing stay on the computer (#361).

- **Phone: start a chat with any agent on any model.** New chat opens a sheet: an optional title, who answers (each agent's kind and current model), and the model, chosen from the agent's own list or typed. A project can hold a chat on Opus 5.5 next to one on GPT‑5.6 (#372).

- Add up to eight agent sessions at once, pinned to one model: `loom agents:add <kind> --model <id> --count <n> [--as <name>]`. The app's add-agent flows also offer a model picker and count for building Orchestra fleets.

### Fixed

- **Slack and Discord: live turn status and channel approvals.** A status message shows the current tool and is replaced by the final answer. Allow / Deny buttons let configured `approvers` (default: `users`) answer in the channel, with their names recorded in the audit trail. Configure approvers in Settings, the bridge API, or `loom bridge --approvers`.

- Watch `.loom/config.json` for debounced edits and update running projects in place. Agent changes wait for their current turn to finish; applied changes and invalid edits are reported in the thread, with the last working config kept on errors (#358).

- Routes keep the chat they were started in. A queued `auto` prompt now sends every hop and its route events to the original thread (#357).

## [1.3.0] — 2026-10-26

### Added

- **Triggers: a schedule or a webhook starts an agent's turn on its own.** Use `loom triggers:add "<prompt>" --every 2h | --cron "0 9 * * 1-5" | --webhook`.
  - Each trigger has its own thread, and its turns go through the queue.
  - A trigger whose last run is still waiting skips its next firing.
  - Webhooks are checked against their secret (HMAC like GitHub's, or the plain secret) and fill the prompt from the payload.
  - Redeliveries run once, and there's an optional flood guard.
  - Every run is recorded.
  - Only the machine's owner can add, change or fire a trigger.
  - The approach comes from [Nuphos](https://github.com/nuphos/nuphos) (Apache-2.0, credited in THIRD_PARTY_NOTICES.md).

- **Slack and Discord bridges.** `loom bridge slack --bot-token … --app-token … --user U…` (or `discord`): mention the bot and the message goes to a Loom thread, and the agent's answer comes back in the Slack thread or Discord channel.
  - The bot runs in the daemon with your own tokens: Slack over Socket Mode, Discord over its gateway. No public URL is needed.
  - Only listed users are heard; other bots and un-mentioned chatter are ignored.
  - Approvals stay in Loom and on your phone, and the channel is told when a turn waits on one.
  - Tokens are stored 0600 and masked whenever read back.
  - Approach credit: Nuphos and openab.

- **Any ACP agent: the `acp` kind.** `loom agents:add acp --preset gemini|claude|codex|opencode|grok` (or `--cmd "<command>"`) drives any Agent Client Protocol agent over stdio.
  - Each chat is one ACP session, resumed with `session/load` where supported. Replayed history is kept out of the thread.
  - Thoughts, plans, tool calls, results and diffs become Loom events.
  - Permission requests follow the agent's Loom mode: bypass, Auto policy, or a real approval card. They fail closed.
  - Interrupt sends `session/cancel`.
  - Approach credit: Nuphos.

- **Split workspace.** ⌘D splits the window side by side, ⌘⇧D one above the other; each pane is a whole Loom view.
  - Drag a chat onto a pane's edge to open it there, or drag a pane by its grip to move it.
  - The layout is saved.
  - Panes keep their contents when the layout changes.
  - The desktop menu gets Split Right and Split Down, and other menu commands reach the focused pane.
  - The layout model is ported from Nuphos (Apache-2.0).

- **Share live: a teammate in the same chat.** Use the chat menu ▸ Share live…, or `loom share --live --name … --role view|reply|approve --hours …`. It makes a one-use link for a teammate's browser.
  - Their token reaches that chat only: its events (whatever chat they ask for), its live socket, and, as their role allows, sending, stopping and that chat's approvals. Everything else gets a 403, and terminals are never reachable from a guest socket.
  - Messages carry their name, and an approval records who decided it.
  - Access expires and can be revoked under Devices.
  - Works over Loom Cloud.
  - Approach credit: Nuphos's shared sessions.

- **Phone: every computer, one app.** The app pairs with several computers and lists them under Account ▸ Computers: live status and latency, one tap to switch, long-press to rename or forget.
  - Pairing adds a computer instead of replacing one, and a computer is named by its hostname (`/api/version` now reports it).
  - When a computer revokes the phone, the next paired one carries on.
  - Phones paired before this keep their computer, which becomes the first entry.
- **Phone: Share live from your pocket.** Long-press a chat ▸ Share live, and choose read along, talk, or talk and approve. That opens the share sheet with a one-use, 24-hour guest link. Your own unscoped phone may mint guest links; device pairing stays the owner's alone.
- **Phone: Allow / Deny on the approval alert.** Approval pushes carry the `loom-approval` category, the approval id and the computer's hostname. The phone answers on the computer that asked, without opening the app.

- **Search every session:** `loom find --all "<words>"` (`GET /api/search`) searches every project's chats, newest first. A scoped token searches only its projects. Unloaded projects are read without being started.
- **Audit trail:** `loom audit --since 7d` (`GET /api/audit`, owner only) lists approvals answered and by whom, shared-chat messages, Slack and Discord messages, triggers fired or skipped, and baton handoffs.
- **/compact from the composer:** the "/" menu sends the agent its own `/compact`.

- **Triggers and Slack & Discord in the app.** The project menu ▸ Triggers… (or ⌘K ▸ Triggers) lists each trigger with its schedule, next run and last runs, with Run now, Pause and Remove, and a form to add one. A webhook's URL and secret show once. Settings ▸ Slack & Discord connects either bot, with masked tokens, connection status and heard/ignored counts.

- **`loom top`: what the agents cost this machine.** Each agent CLI, MCP server and dev server the daemon started, with everything it spawned: memory, CPU and process count, heaviest first. Shown beside free memory, load and the turn cap. `--watch` refreshes it; `GET /api/resources` is owner only.

- **Instructions for a conversation:** a chat's menu ▸ Instructions…, or `loom chat:instructions "…" --chat <chat>`. Standing guidance for one chat (main included) that goes with every turn in it, whichever agent answers.

- **A task can carry its own time limit.** The orchestrator can give a long task `"timeoutMin": 60` (clamped to 5–240), and that task's turns run that long. Antigravity honours it, where its default stays at 30 min. Field: a browser audit was cut at 30 min twice in one night.

### Fixed

- **A run a worker already pushed:** `loom chain` and `orchestrate --apply` fetch origin. When `origin/<branch>` already has the run's work, they fast-forward local to it and say "already on origin", with nothing to push. Before, local was left behind and the run still said "apply it". `orchestra:apply` records a run that's already in the branch without an empty merge commit.
- **`loom chain --json` says each project's outcome as it happens,** as `{"step":…}` lines on stderr, including projects that weren't found or didn't start. Stdout stays the one summary.
- The alerts webhook now checks its secret in constant time.

## [1.2.8] — 2026-10-26

### Security

- **Each phone gets its own Loom Cloud key.** Every phone paired to a computer shared one relay key, so a phone you revoked could still read the replies meant for the others until `loom cloud rotate` re-paired everyone. A new pairing link now carries a key for that phone alone, and revoking the phone drops it: it can't send anything the daemon will open or read anyone else's replies. The wire format is unchanged, so every phone build works; phones paired earlier keep the channel's key until you run `loom cloud rotate` once.

### Added

- **`loom defaults`**: the agents every project should have and their access (`--agents grok-code,codex --mode bypass --mode-for codex=auto --gitignore on`), kept in `~/.loom/defaults.json`. `loom init` applies them. It adds missing agents that are installed here and sets a mode on agents that haven't chosen one. It never removes an agent or overrides a mode you set, and it says what it changed.
- **`loom chain --check`** checks every line and runs nothing. It confirms the project and its folder exist, there are no uncommitted changes the merge would hit, `.loom/` is ignored, the orchestrator and workers resolve the way the run would resolve them, and the config has no typos. It also shows each worker's access. `--json` is available for scripts, and it exits 1 on any problem.
- **`--progress` on `loom chain`, `orchestrate --apply` and `orchestra --wait`** prints one line per task event: planned for X, running (attempt n), done with N files, failed with the reason, review round k. With `--json` the events are JSON lines on stderr, so stdout stays the one summary.
- **Daemon swaps are said out loud.** When a newer CLI replaces an older daemon, it prints `updated the daemon 1.2.7 → 1.2.8 — no turns were running`. The new daemon logs the swap, `loom version` shows it, and a chain's `--progress` notes it. `loom config auto-restart off` (or `LOOM_AUTO_RESTART=off`) keeps a long unattended chain on the build it started with.
- **A running `loom chain`, `orchestrate --apply`/watch or `orchestra --wait` counts as busy,** gaps between runs included. Before, the guard looked only at running turns, and 1.2.6 → 1.2.7 landed in the gap between two chained projects. A newer CLI now leaves the daemon alone while one is following its runs, and so does `loom up --restart` unless you add `--force`. If a restart happens anyway, their polls ride it out (up to 90 s) instead of failing the step: orchestra runs carry on across restarts.

### Changed

- **The phone sends no usage ping before the welcome screen,** and the welcome now says what is sent (the region's country, once a day) and where to turn it off.

## [1.2.7] — 2026-10-25

### Added

- **`loom chain` takes run options** — `-o/--orchestrator`, `-w/--workers`, `-p/--parallel`, `--solo`, `--max-usd` for every line, and a line can override them in brackets before its goal: `api :: [-o grok-code -w codex,opencode] add rate limiting`. Without them every run was planned by the default orchestrator (claude-code when installed).
- **`loom doctor` and `loom init` warn on agent keys Loom doesn't read** — a typo or an option written on the agent instead of under `options` (`"model"` → `options.model`) used to do nothing, silently.

### Fixed

- **`"permissions": "bypass"` on an agent in `.loom/config.json` now counts.** Loom keeps the mode in the agent's `options.permissions`; written on the agent itself — the natural place, and what we told people to do — it was ignored, so codex stayed sandboxed in every orchestra worker (no network, read-only `.git`). Both spellings work now; `options.permissions` wins if both are there. `loom orchestra <run>` shows each worker's mode beside it (`workers codex (bypass), …`; `workerModes` in `--json`).

### Changed

- **`loom orchestra --json` always lists every task count** — `done`, `running`, `pending`, `needs_input`, `conflict`, `failed`, `cancelled` — with 0 when there are none, so a script can read `tasks.failed` without checking it's there.

## [1.2.6] — 2026-10-25

A cap that keeps a busy machine from falling over, chained goals across projects, read-only thread links, and orchestras scripts can trust.

### Added

- **A read-only link to a thread** (#199). `loom share [chat]` gives a link a teammate opens in a browser to read that chat — prompts, replies, what ran, what changed — with no pairing. It expires (`--hours`, default 24, up to 30 days), `loom share --list` shows yours and `--revoke <id>` ends one; only a hash of each link's token is kept. It works for anyone who can reach the daemon (`loom up --tailnet` for another computer).
- **Goals across several projects, one after another, merged as they finish** (#340). `loom chain plan.txt` takes one `<project> :: <goal>` per line (project by name or folder): each runs as an orchestra, and when it completes its changes are scanned for secrets and merged into that project's branch before the next starts — `--push` pushes each, `--keep-going` carries on past a failure, `--json` summarises. `loom orchestrate "…" --apply` does the same for one goal. The secret scan (keys, tokens, hard-coded credentials, `.env`/private-key files) is the one review triage already used.
- **A daemon-wide cap on turns at once, and a free-memory floor** (#339). Six agent turns at once — each with a dev server and headless Chrome — exhausted 16 GB and reset a Mac. Every agent turn, from any project (chats, orchestra workers, crews, reviews), now passes one gate: past the cap (one turn per 4 GB by default, so 4 on 16 GB) or with less than 15% of memory free, it waits for a slot and says so in its thread. `loom limits --turns 2 --min-free 25` changes it without a restart; a turn that's waited 10 minutes starts anyway, so nothing deadlocks.
- **`loom orchestra --json` and `--wait`** (#341). `--json` gives each run's `status` — one of starting, planning, running, reviewing, waiting_human, completed, failed, aborted, moved — whether that's `terminal`, and its tasks by outcome. `loom orchestra <run> --wait` waits for the end (reviewing isn't the end — a script took it for one and skipped the apply) and exits 0 completed, 1 failed/aborted, 2 waiting on you, 124 timed out.

### Fixed

- **A `loom` command run during a daemon restart waits for it.** When one command swaps a stale daemon for the newer build (only ever while no turns run), another command that lands in that second — a script's next step — waited for nothing and reached the daemon going away, or started a second one. The restarting command now holds a short lock, and others wait for the new daemon.
- **A task that recovers frees the ones waiting on it.** When a task failed (an agent timed out) and the orchestrator's follow-up then got it done, the task depending on it stayed failed with "a dependency failed" — the run showed the same task as done and as failed. Tasks failed only on a dependency's account now go back to pending, and run, once it's done.
- **antigravity gets 30 minutes a turn by default**, up from 15: an e2e-sized turn ran past 15 and timed out (`timeoutMs` on the agent still decides).
- **A run says what happened to every task** (#342). "completed 9/13" left the other four a mystery; the list and the run now show "9 done · 2 failed · 2 cancelled".

## [1.2.5] — 2026-10-25

Fixes from a day of real use farming builds out to codex, antigravity and opencode: Loom no longer kills turns when it updates, every agent starts (and says why when it can't), and scripts get honest exits.

### Changed

- **`loom init` keeps `.loom/` out of git when no one's there to ask.** In a script (no terminal), it now adds `.loom/` to `.gitignore` instead of printing a tip that agents skim past — the folder holds the event log and transcripts. `--no-gitignore` leaves `.gitignore` alone; in a terminal it still asks.

### Added

- **`loom agents:mode <agent> [bypass|auto|ask]`** — see what each access mode means for that agent and switch it. Codex's default (Auto) is its `workspace-write` sandbox: no network and a read-only `.git`, so it can edit files but not commit, push or reach a dev server; **Bypass** lifts the sandbox. `loom agents` now shows each agent's access on a second line.

### Fixed

- **A turn that reports no cost says so.** `send --wait --json` gave `costUsd: 0` for a subscription CLI's turn (a 3.6-minute codex run), which reads as "free"; it's now `null` — not reported.
- **Updating the CLI no longer kills running turns.** A `loom` command run with a newer CLI restarted a daemon on an older build automatically — and took every turn in flight down with it (three long `send --wait` runs died this way in the field). It now leaves a busy daemon alone and says how to restart once the turns finish; `loom up --restart` refuses too while turns run, unless you add `--force`.
- **`send --wait` says when a restart interrupted the turn**, instead of "event log is closed" or "fetch failed": it exits 75, names the agent, and gives the command to carry on (`--json`: `{"status":"interrupted", …, "resume": "…"}`).
- **`send` to an agent without the baton, from a script, no longer exits 0 having sent nothing.** It printed a yes/no prompt nobody could answer and quietly did nothing. With no terminal (or with `--json`) it now fails with a clear message; **`--handoff`** takes the baton and sends.
- **antigravity no longer ends a build turn on "I'll await the notification".** Agents that started tests in the background and said they'd wait to be notified ended the turn right there — nothing wakes a headless agent — leaving the work half done and uncommitted (2 of 2 field build turns). Every antigravity turn now says the turn ends at its reply and to run tests and builds in the foreground.
- **A dead opencode server ends its turn at once.** If `opencode serve` died mid-turn, the turn kept polling the dead port for up to an hour and the agent answered "busy" until `loom reap`. Now the turn ends with what happened, and the next send starts a new server.
- **An opencode session that silently swallows prompts no longer hangs every turn.** A session bound to a model opencode's session engine can't run (`opencode/big-pickle` on 1.18.31) took each prompt, stored nothing and stayed "busy" forever, and Loom reused that session every time — every send timed out. Loom now notices within 45s that the prompt never reached the session, carries on once in a fresh session (which takes opencode's current default model), and if that fails too, says which model and where opencode's log is.
- **opencode never started when `OPENCODE_SERVER_PASSWORD` was set.** opencode serve then requires a password on every request, and Loom's own readiness checks didn't send one — every start ended in "timed out waiting for condition" after 30s. A server Loom starts now gets a random password of its own (so nothing else on the machine can drive the agent through its port), and every request carries it; a server you run (`baseUrl`) uses your `OPENCODE_SERVER_PASSWORD`.
- **opencode says why it didn't start.** "timed out waiting for condition" now names what it waited for and shows the last thing `opencode serve` printed — or that it exited early — with how to check it yourself.
- `loom agents` (and `agents:available`) outside a project said "no Loom project here" and stopped; it now lists the agents this machine can drive, with `loom init` as the next step (`--json` gives `{ project: null, machine: [...] }`).
- `loom status` inside a project now lists that project first, marked **← here**, so "is my turn running here?" doesn't mean scanning the whole board.

## [1.2.4] — 2026-10-22

Team auto-orchestration, set up in one step and steadier on a teammate's machine.

### Added

- **`loom team auto` — two machines, one goal, set up in one step.** `loom team auto` says whether team auto-orchestration is ready in this project, which teammates' agents a goal would get, and what's missing; `loom team auto on` shares the project, writes `loom.team.json` with `runners.shared` when the repo has none (commit and merge it), and turns on this machine's shared runner. The Team tab shows the same as a **Two machines, one goal** card with a **Turn on** button.

### Fixed

- **A teammate's task could still fail to commit on their machine.** The clone's own Loom takes its end-of-turn checkpoint in the git index at the same moment the task commits, and could undo the task's staging ("nothing to commit"). The runner now builds the task's commit in a private index, so nothing else in the clone can disturb it.
- `loom crew status` in a project with several crews said "which crew?" instead of listing them; it lists every crew unless you name one.
- **A follow-up to a teammate's task re-ran the original prompt.** When the orchestrator sent a follow-up ("also fix the test"), the teammate's machine got the task from scratch. It now gets the follow-up, on top of the first attempt's work, with the original task for context.

## [1.2.3] — 2026-10-22

Teams that work together on their own: one goal splits across teammates' machines. Plus Simple mode, hub hardening, and the fourth field round.

### Added

- **Team auto-orchestration: two people, one goal, both machines.** With a teammate's Loom running as a shared runner (`loom runner start --shared`, and `runners.shared` in the repo's `loom.team.json`), the goal you start splits across both of you: your orchestrator gets their agents as `team:<agent>` workers, a task sent to one is claimed by their runner on its own and run with *their* agent in a fresh clone, and its commits come back through origin into your goal's integration branch — still one PR, from your machine. `loom orchestrate --solo` keeps a goal local. A task no teammate's machine claims within 10 minutes goes back to the orchestrator to hand to someone else. Hub jobs gain a `task` kind (migration 0012).
- **Simple mode, and it's the default.** A project opens on five plain tabs — Chat, Team, Agents, Board, Memory — and a composer that's just a box, the agent and Plan. No Orchestra or Crew tabs, no Insights metrics, no terminal, console, browser or right-hand panel, no model, permission or context chips, no cost meter or baton in the status bar, no MCP/skills menu; ⌘K and the menu shortcuts leave those out too, and a stray link to one says where it is instead of half-opening it.
- **Developer mode** (Settings → Preferences → Mode) turns every one of those back on, instantly and per device. Nothing was removed — it's all where it was.
- `loom memory:repair --dry-run` shows each memory it would change, before → after, and writes nothing (#326).
- `loom crew status --json`: crews, goals and every card with its id, stage, touches and hold (#329).

### Security

- **Hub hardening (migration 0012).** Presence rows get an opaque key, so a disconnect no longer broadcasts another team's repo names to every signed-in subscriber (Realtime skips RLS on deletes); a member can no longer overwrite a teammate's key envelope; the membership helpers aren't callable by anonymous users; stale presence, expired leases and invites, and feed older than 90 days are pruned hourly.

### Fixed

- **`loom runner stop` really stops taking work.** A stopped runner still claimed a job the hub pushed to it; it now takes nothing new until it's started again.
- Simple mode no longer shows Developer vocabulary: the chat's handoff chip drops the word "baton" (and the opening hand-out from nobody), and the Agents tab hides the baton and permission badges.
- The Verified card quoted an agent's claim with its raw `**`/backticks; it quotes the words.
- A workspace tab could fail to switch when the window wasn't painting (backgrounded), because its crossfade never ran; the click now switches it regardless.
- **`memory:repair` now shows in `loom memory` and briefings** (#325). A decision is kept twice: an event (the record) and a memory (the live copy). The repair fixed the memory, but the Memory view and every handoff briefing read the record, so the old text stayed. They now read the live copy.
- **A crew card no longer loops on its own lease** (#327). Codex reports edits by absolute path inside the card's worktree, and leases are repo-relative globs, so every edit looked out of bounds. The card re-held within a minute of each `crew overlap`, and the builder never ran a turn. Paths are now made repo-relative before matching.
- **Crew checkouts follow orchestra's** (#328). A project on another disk keeps them in `.loom-worktrees` beside it, not on the internal disk; `orchestra.worktreeDir` decides for both. A checkout that already exists stays where it is.
- **`crew status` shows card ids** (#329), plus a hint per failed card (`loom crew accept --card <id>`). A lease hold now points at `crew overlap` rather than `crew say`. The goal's `failed` event lists `failedCards`.


## [1.2.2] — 2026-10-18

The Team tab and GitHub sign-in, and everything a third stress test (5 projects at once, restarts mid-run) found.

### Added

- **A Team tab.** Teams were a block at the bottom of Agents; they're Loom's reason to exist, so they get their own tab, right after Chat. Signed out it says what Teams does, with one **Sign in with GitHub** button, a box for an invite link, and a self-hosted hub behind a disclosure; signed in it's your team — members (with their GitHub pictures), Invite, live sessions, who's touching which files, the feed and costs. The phone keeps the team in its Fleet sheet.
- **Loom Desktop opens on "Sign in with GitHub"** until you sign in, or choose "Continue without an account" (Loom works alone; the account is for Teams). Sign out from the Team tab's account chip.

### Changed

- **Agents shows this project's agents only.** Other projects are on the home screen; teammates are in the Team tab.
- **Accounts are GitHub only.** The hosted hub refuses any other sign-up at the database, and a profile's GitHub login comes from GitHub itself — an email sign-up could claim someone else's login (migration 0011, applied).

### Fixed

- **Invite and join said "admin only" in Loom Desktop.** The desktop window paired itself like a phone; it now holds an owner session (minted only with the admin token, one per machine — re-launches replace it instead of piling up "phone" entries). A phone or browser that tries is told where inviting works.

### Fixed (round-3 stress test)

- **The cold-session warning prices what you'll really pay** — from this agent's own past cold turns (or its blended rate), with the cache write on top. It showed $0.34 for a re-read that cost $6.03; it now says ~$4.80. In a terminal it asks, `--wait` or not (#300).
- **A night shift after a restart runs each task once, in order**: a queued prompt is sent once, never over a turn in progress (it goes back first in line), and the report waits until the tasks' chats have been quiet for 15s — no report written while a task was still running (#302, #303).
- **Councils resume**: `loom council:resume <id>` (and Resume on the card) carries on from the first unfinished stage, reusing the plan, the backtest, the verdicts and Proof (#304). `loom orchestra` says "interrupted (resumable)", not "aborted" (#305).
- **`loom up --restart` no longer swaps Loom Desktop's daemon for the CLI's** — it says Desktop runs it (`--force` to replace); a CLI with a different build uses Desktop's daemon and says the builds differ instead of restarting it (#306).
- **A window reloads itself when the daemon restarts under it**, instead of showing a daemon that's gone until you reload (#307).
- **Crew: a merge-conflict repair has its own budget**, and the re-review judges the resolution, not the whole card again (#308). **Accept it anyway** — a failed card's work is merged as it stands and the cards waiting on it run (`loom crew accept --card <id>`) (#309).
- **Reviews**: a review sent to a reviewer mid-turn waits for it (#310); a reviewer that has never finished a review here is named up front (#311); a reviewer left out at its time limit is stopped, process and all, and an interrupted OpenCode turn lets go within 20s (#312).
- **A shift or council starting on uncommitted edits says so** and points to Rewind (#313).
- `loom watch --json` keeps its banner off stdout (#314); `loom projects --json` and `loom status --json` (#315).
- **Files changed through the shell are logged as edits**, from the turn's diff (#316).
- `brain:conflicts` no longer flags two accepted review findings on one file (#317). **`loom memory:repair`** mends decisions whose underscores were stripped before 1.2.1, from the planner's own reply (#318).
- `loom doctor` and `loom agents` don't count a signed-out agent as able to hold the baton (#319).
- **`loom clients --prune [--days 30]`** retires devices that never came back (never one with push, nor Loom Desktop) (#320).
- **A turn that would cross an agent's daily budget doesn't start** (its typical turn cost is checked first): $8.47 of an $8.00 cap won't happen (#321).
- The window's "● N working" counts working projects, as `loom status` does (#322).

## [1.2.1] — 2026-10-18

From two field tests of 1.2.0: a full `loom council` run on a real project, and six projects running at once.

### Fixed

- **Proof no longer says "the tests fail" when it couldn't run them.** It re-runs the test command the turn itself ran and passed (or `proof.testCommand`), guesses pytest through the project's `.venv` or `python3` rather than a bare `python`, borrows dependency folders from the project's own folder too, and treats exit 126/127 or "command not found" as unverified. The council's Prove stage is a ✓ only when verified (#276).
- **Council decisions keep the planner's words** — underscores, backticks and paths were stripped from the notes stored in project memory (#275).
- **The council's fix round gets every finding**, low ones included; the planner rejects what it won't do, out loud (#277).
- **A reviewer that answers with nothing is a failed reviewer**, not a finished one (#278).
- **Plans go to `.loom/plans/`**, not a new `plans/` folder in your repo (#279).
- **Proof re-runs only the test part of the command the turn ran**: `pytest | tail -3` exits with tail's status, so re-running it whole would pass whatever the tests did. Pytest's `-q` summary line ("52 passed in 24.43s") is now counted (#276).
- **Grok shows as signed out when its session has expired**, and `loom doctor` reports a sign-in failure a real turn hit, remembered across restarts (#274).

### Added

- A reviewer that takes longer than `review.timeoutMin` (default 15 minutes) is stopped and left out of the review, so one slow free model doesn't hold up a council.
- `loom send` warns before resuming a 100k+ token session whose prompt cache has likely expired, with the re-read's estimated cost; `--fresh` starts the agent's session in that chat over (#280).

### Fixed (stress test)

- **A council read another turn's reply as the planner's fix answer.** When a reviewer ran out of quota, its review was relayed to the planner as a turn of its own; the council's fix prompt queued behind it and took that turn's end for its answer ("0 fixed · 2 undecided"). A council now waits for the turn after its own request, and a reviewer out of quota is just left out (#289).
- **Crew: a reviewer's `changes_requested` is read** (and needs-changes, revise, approved…), so the card goes back to its builder instead of the goal failing (#282). **Seats follow the project's roles** — writers build and lead, reviewers review — and `--lead/--builders/--reviewer/--tester` name them (#283). `loom crew budget` before any goal sets the next goal's budget (#284).
- **Night shift tasks no longer interleave**: the queue holds while a loop nudge goes in, so the next task can't start in the gap (#285). **The report says what stopped a task** — the shield, the loop watch, Stop, a quota — not "was Loom restarted?" (#288).
- **Loop watch: five different edits to one file aren't a loop** (and the label names the tool once) (#286).
- **Shield: rm's arguments end at the next command** — a later `curl -o /dev/null` was read as a delete target, and every rm on a line is checked (#287).
- **Antigravity: only files it changed that turn are edits** — every `file://` link in a review was logged as one (#290).
- **OpenCode: a prompt accepted but never begun fails after 3 minutes** instead of an hour; `loom review --json` prints JSON on every exit path, partial results included (#291).
- **A route that ends on a reviewer gives the baton back** to the step that did the work (#292).
- **Web: "While you were away" is the open project's**, names it, and closes on Escape (#293). **`loom status` counts an orchestra, crew, council, shift or review as working** (#294), and **the phone board shows a working dot** (#296).
- **`loom digest` across midnight shows dates, and repeats collapse into ×N** (#297).

### Added (stress test)

- Orchestra disk hygiene: worktrees of a project on another disk live beside it (`orchestra.worktreeDir` to choose); finished runs' worktrees go after 7 days; `loom doctor` names orphaned run folders and `loom orchestra:clean` removes them (#295).

## [1.2.0] — 2026-10-17

From a full field test of 1.1 on a real project (#244–#261), and the workflow it asked for.

### Added

- **`loom council "<goal>" --planner <id> --reviewers <ids>`** — plan → backtest → decide → build → prove → forward-test → fix, in one chat and one card in the app. Only the planner writes; every finding it accepts or rejects is recorded as a decision; Proof re-runs the tests (#272).
- **`loom review <agents…>`** — several agents review the uncommitted changes (or `--file`, `--text`) at once, read-only, without taking the baton. Findings land on one card, worst first, with agreement merged; accept one and it becomes a project decision (`loom review:accept|reject`, `loom reviews`). A reviewer that edits files anyway is flagged (#253, #271).
- **`loom send --wait [--json] [--timeout s]`** — blocks until the turn ends and prints the reply and cost; exit 0 done, 1 failed, 2 asked, 124 timed out (#254).
- **`loom doctor`** compares the daemon's PATH, sign-ins and keys with your shell (naming the missing PATH folder), checks every provider answers with the daemon's key, and suggests `pool:free` for a free model that keeps getting 429/503 (#270).
- **Cost estimates** — agents that report tokens but no price (Codex, Grok) show `~$x est.` in `loom costs` and the Usage view, priced from OpenRouter's public model list; never added to totals or budgets (#269).
- Per-project `readPaths` and `permissions.allow` in `.loom/config.json` (#255).
- `loom init` offers to add `.loom/` to `.gitignore` (#256).

### Fixed

- **Claude's Auto mode runs the project's commands** — the test command, `cd <project> && …`, quoted paths with spaces — and refuses paths outside the project and commands that can't be undone, saying which rule fired and how to allow it. The permission badge explains each mode (#244, #260, #261).
- **Failed runs are reported as failed**: an Antigravity turn that timed out or returned nothing, and a failed subtask, read as success (#246, #247).
- `loom providers` shows the daemon's view; a key only your shell has is called out (#249, #250).
- Proof doesn't check a plan-only turn or count a refused command (#245); memory is credited only to a successful turn's reply (#248).
- Signed-out agents show as signed out in `loom init`, the roster and Desktop (#251); `loom status` says working (#252); a model agent without write shows as read-only (#257).
- `loom ask` checks provider keys before sending anything (#258).
- The app is "Loom Desktop" in Spotlight, the menu bar and the window (#259).
- A spawned subtask's reply lands in the chat it was asked in.

## [1.1.2] — 2026-10-17

### Fixed

- **A working agent's row in the Fleet spun over the row below it.** The
  spinner's style applied to anything marked busy, so a busy Fleet row
  shrank to a spinning dot with its name and status spilling over the next
  row. The same thing happened to the terminal's input while a command ran,
  the ✨ commit-message button while it worked, and busy nodes in the
  Observatory graph. Only the spinner spins now.


## [1.1.1] — 2026-10-16

Found installing 1.1.0 on a Mac whose projects live on an external drive.

### Fixed

- **Loom Desktop explains a slow start instead of sitting blank.** The first
  time it reads projects on an external drive (or in Documents or Desktop),
  macOS asks whether Loom Desktop may access those files, and the background
  service waits for the answer. The window now says *Starting Loom…* at once,
  and after a few seconds that macOS may be asking, and to choose Allow.
- **It no longer starts a second background service** onto a port that's
  taken when the first is running but waiting on that prompt. It waits for
  the first one, up to five minutes.
- **The error page gives an installed app's advice**: quit and reopen, where
  the permission lives in System Settings, and where the log is. It no longer
  says "run npm run build". The pairing request has a timeout.
- **Builds prune compiled files whose source is gone.** Leftovers in a
  long-lived checkout changed the build fingerprint the desktop app and the
  CLI compare, so the same release could look like two builds and each would
  restart the other's background service.


## [1.1.0] — 2026-10-16

### Can you trust what your agents did?

- **Proof**: when a reply claims the tests, build, typecheck or lint pass,
  Loom checks the claim against what that turn actually ran, and re-runs the
  tests in a clean worktree holding exactly the agent's changes. The verdict
  is a card in the thread: Verified, Didn't hold (with why), or Unverified.
  Every turn card has **Check it**; `loom proof` from a terminal.
- **Loop watch**: the same command failing three times in a turn (or the same
  call five times) gets a card with Stop / Nudge it / Hand it off, and a push.
  `watchdog.auto: "nudge"` also stops it and tells it to step back, once.
- **Blast-Radius Shield**: a force-push, `reset --hard`, a recursive delete
  outside the project, `DROP TABLE`, `terraform destroy`, `npm publish`,
  `sudo`, `curl | sh`, and the like get a red card and a push the moment an
  agent runs them. `shield.auto: "stop"` (the default on a night shift) stops
  the turn.
- **Review Triage**: every turn card says which files to read first, and why:
  an added secret, a deleted or skipped test, auth code, a migration, CI,
  dependencies, risky calls, a big change with no test.
- **Scorecards**: each agent's record of how often its "done" held up, its
  circles and shield trips, and cost per verified result, in the
  Observatory leaderboard, the phone, and `loom scorecard`.

### Work that carries on without you

- **Night Shift**: line up tasks, one per line. They run one after another, a
  chat each, while you're away, guarded by Proof, the loop watch and the
  shield, and stop at a stop-by time or a budget. One morning report says how
  each went. Desktop ⋯ → Night shift, phone 🌙, or `loom shift`.
- **Quota Relay**: an agent that hits its usage limit mid-task hands its work
  (and a briefing) to the next agent, routes new prompts there while it's out,
  and takes the baton back when the window resets.
- **Pre-flight forecast**: the composer shows what a turn on the chosen agent
  usually costs and takes, from its own recent turns, and turns amber when
  one more could cross its daily budget.
- **Replay**: export any chat as one self-contained HTML page to share, with
  no scripts and nothing to load. ⋯ → Export as replay, or `loom replay`.
- **Design Mode**: a picked element in the Browser tab brings its computed
  styles and its own screenshot into the composer.

### Agent Teams

- **Persistent teammates** (P2) with their own native sessions and **crew
  memory**. Teammates can now `remember` decisions, constraints and
  conventions themselves.
- **Parallel builders** in isolated worktrees, and **races** where you pick
  the result (P3).
- **Team coordination**: crews across teammates' daemons, owner requests, and
  runners that execute crew goals. Full crew controls on desktop and phone.

### Windows and a lighter daemon

- Windows **Job Object** containment, native continuity on Windows, and
  OpenCode 1.19 continuity. Fixes for ConPTY exit races and CLI launching.
- **Memory**: the daemon starts ~25 MB lighter (the Claude SDK loads on first
  use), idle OpenCode servers stop after 30 minutes, CLI probes are cached,
  event reads are indexed, and long sessions no longer leak turn text,
  attachments or socket backlogs.
- OpenCode bash calls report their exit code, so a failing command no longer
  reads as a success.

### Fixed

- A prompt sent to an agent just after its usage window reset, before the
  baton came back, failed with "does not hold the baton". A stand-in that was
  mid-turn at the reset kept the baton for good.
- A runner's dropped progress heartbeat left a goal's PR invisible to the
  team for up to a minute; it's re-sent after 5 seconds.
- Phone sign-in aligned with GitHub; OAuth callbacks are validated.


### One link to bring a teammate in, and crews of agents

- **Invite** (a project's header, or `loom invite`) gives you one https link.
  Opening it signs the teammate in with GitHub, joins the team, and clones the
  repo; for a private repo, your Loom grants push access on join and theirs
  accepts GitHub's invitation. It then opens the repo with *their* agents,
  shares it with the team, and sets up your crews. Without Loom, the link's
  page shows one command that installs it and joins. `loom join <link>` does
  the same from a terminal.
- **Crews** (Agent Teams, Phase 1): a lead, builders, a reviewer and a tester
  work one goal in its own worktree. The Lead plans, you approve, and each card
  is built, reviewed (with rounds of changes) and tested; then you apply the
  branch. Use the Crew tab, or `loom crew create|goal|say|approve|stop|resume|apply`.
- The Crew tab: the crew's faces in a hero, each teammate as a card that
  lights up while it works, the goal's progress, a board with a column per
  stage, an approval banner, the channel as a conversation, and a composer
  that knows whether you're starting, answering or changing the plan. Pick
  which agent sits in each seat when you make a crew, and swap one later.
- Crews keep going when an agent misbehaves: a teammate that goes silent is
  interrupted and retried once (`stallMinutes`, default 8); a turn that errors
  is retried once; a reviewer or tester whose turn failed fails the card
  instead of approving it.
- **Fixed:** OpenCode chat turns could end after a step that only ran tools,
  before the answer, when the model was slow to start its next step. And
  interrupting an OpenCode turn that never answered no longer waits out the hour.
- **Fixed:** a project forgot which tab you were on whenever it redrew while
  loading, so you landed back on Chat.
- Team invite links are https links now. `loom://team/join#…` links still work
  anywhere a link is accepted.

### A hundred small things (the enhancement sweep)

Ranked, filed as #109–#208, and built top down. Each one was tried in the
running app with real agents before the next started.

**In the thread**
- **Find** (⌘F) with highlighted matches; **drafts** that survive reloads and
  chat switches; **↑** recalls your last prompts; **[ / ]** jump between them.
- A reply's ⋯ menu: **Retry**, **Retry with…** another agent, **Continue** a
  stopped reply, **Edit & resend**, **Quote**, **Star**, **Copy link**
  (permalinks), **Branch from here**, **Make a card**, **Read aloud**.
- 👍 / 👎 on replies, counted on the Insights leaderboard.
- Day separators, relative times that stay fresh, **Show more** on very long
  messages, a token estimate in the composer, **Reply length** (Brief /
  Normal / Detailed), `{{variables}}` in saved prompts.
- **Mermaid** blocks get *Draw diagram* — the renderer is fetched the first
  time you press it, never before.
- Export a thread to Markdown (also `loom export`).
- Error cards you can act on: a countdown on rate limits, *Send to…* another
  agent, *Copy details*.
- A prompt sent while Loom is down waits and sends itself.
- Very long live threads trim themselves; the outline rail lists your prompts.

**The sidebar**
- Pin, archive and unread dots on chats; **folders** (right-click → Move to
  folder…, fold them, rename or ungroup); **Group chats by agent**.
- *Since you were here*: back on a new day, Main opens with what happened
  while you were away.

**Orchestra**
- The plan as a **graph** and a **timeline**; a live cost and time ticker;
  **Run again**; a finish flourish.
- **Resume**: a run Loom stopped by restarting picks up where it was.
- **Race**: every picked agent takes the same goal in its own worktree; the
  entrants sit side by side with a diff each, and *Pick this one* merges only
  that one.

**Agents, memory, board, insights**
- Per-agent **standing instructions**, **pictures**, model **temperature and
  max tokens**, and **Check** — installed, signed in, model listed, no prompt
  sent.
- Memory you can **edit**, **export** and **import**; which memories agents
  actually get (*used N×*, Most used); a **graph** of memories joined by the
  files they share.
- Board cards with **priority** and **due** dates; **WIP limits** on columns.
- Insights: an agent **leaderboard**, an activity **heatmap**, costs as
  **CSV**, and month-end at this pace.
- Diffs **side by side**, and **revert one file** of a turn.

**The app around it**
- Tab title and favicon show what's working and who needs you; a finished turn
  in a hidden tab notifies (with an optional chime); **?** lists every
  shortcut; **focus mode** (⌘.); a first-run tour.
- Text size, density and accent colour; view transitions between tabs;
  reduced-motion respected; skeleton loaders; the branch in the status bar;
  empty states you can recognise; a project whose folder is gone says so.
- Terminal find and clear. Diagnostics says what's running. Project settings →
  Storage shows the log's size and compacts it.
- Voice input without a transcriber uses the browser's own speech recognition.
- CLI: `loom backup`, `loom export`, `loom stats`, `loom completion zsh|bash`,
  `loom orchestra:resume`; `loom pair` carries the Loom Cloud route.
- Hardened edges: security headers, a throttled pairing claim, JSON errors
  instead of Express's HTML pages (which leaked stack traces).

**On the phone**
- Follows the system theme; long-press a message to copy or share; a copy
  button on code; pull to refresh; unread and working dots on the chat chips;
  haptics.
- The daemon card graphs **link quality** over the last two minutes.
- An **offline copy** of the project list and your last eight threads, per
  paired daemon, cleared on unpair.
- Android's status bar no longer covers every screen's header.

**Fixed on the way**
- Every *Rename…* used `window.prompt`, which the desktop app doesn't have —
  they silently did nothing. An in-app dialog replaces all seven.
- A turn's diff was logged to Main whatever chat the turn ran in.
- An orchestra task's second attempt sent an empty prompt.
- A queued prompt lost its reply length.
- A skipped tab transition filled the console with uncaught rejections.
- `npm test` skipped four DOM suites; it runs them now.

### Replies you can watch being written

- **The thread showed nothing between your send and the finished reply** —
  fifteen seconds of a blank pane, then a wall of text. Nothing between an
  adapter and the socket carried text that wasn't a finished event.
- Replies now stream token by token: Claude Code (`--include-partial-messages`),
  OpenCode 1.18+ (`session.next.text.delta`, which the adapter had never
  listened for), OpenAI-compatible model agents, and every orchestra worker in
  its own task thread. The typing is a `stream` socket frame and is **never
  logged** — the finished message is still the record, exactly once.
- Model agents logged a reply as a message per sentence (and a message per
  reasoning token), which read as one answer chopped into a stack of bubbles.
  They log it once now.
- **Stop keeps what was written.** A turn stopped mid-reply used to throw away
  everything you'd watched arrive; it's kept, marked *stopped*.
- From the moment you send, the thread shows who's on it, for how long, and
  what they're doing ("Codex · shell: npm test · 54s") instead of nothing.

### A thread that reads like a document

- One reading column; replies have a byline (the agent's mark, name, model and
  time) instead of a bordered bubble; prose is Geist, mono only for code.
- A run of tool calls folds into one line — *Ran 3 commands, read 2 files* —
  that opens to the list.
- Every turn ends on a footer: who, how long, which model, what it cost.
- An orchestrator's plan is a card of tasks, agents and files, not a page of
  JSON. An empty round says "still looking" rather than "didn't parse". A
  task's status updates in its own row instead of adding a line per state.
- Code blocks are syntax-highlighted with a language label; markdown tables
  render; errors are a card with the provider's raw payload folded away.
- The thread stays where you are when you've scrolled up to read, with a
  **Latest** pill, instead of yanking you to the bottom on every event.
- **Load earlier messages** pages the thread backwards (`?before=` on the
  events API); it stopped at the last 60 events before.
- An empty thread offers something to start with instead of a blank pane.

### Picking who and on what

- The agent and its model are one control in the composer. The agent picker
  shows each agent's model and permission mode, hides switched-off agents, and
  ticks with a check (it was the info icon).
- The model picker has descriptions, keyboard navigation, **free models
  first**, and fits the window (it ran off the top with Orchestrate open).
- **Picking a model agent's model from the list broke the agent.** The list
  leads each id with its provider (`openrouter/google/gemma…`), and that whole
  string went to the provider as the model name. It's split now, on save and
  for configs already saved that way.
- A model agent with the generic id is named by its model ("gemma-4-31b-it").
- **Ask several models** is in the composer's More menu: tick models, and
  what's in the box goes to each, a thread apiece. It was CLI-only.

### Orchestrate

- The cast panel reads as Lead / Team / At once, and each worker chip has two
  zones — include/leave out, and its model and mode — so a click on the chip
  no longer lands on a badge and opens a menu instead.
- The cast is remembered per project; a reload reset it to "every agent" and
  the next run quietly used agents you'd left out.
- Each task thread is pinned to its worker: the sidebar says who, and the
  composer in that thread aims at that agent.
- A finished run ends on a result card with **Apply to your branch**; a run
  that ended before any task finished no longer offers an Apply with nothing
  on its branch.
- Loom's own `.loom/` state no longer counts as "uncommitted changes" in the
  warning every run showed.
- Fleet said "no agents running" above a run with workers in flight.

### One workspace at every window size

- **Narrowing the window swapped in the phone layout** and took the sidebar,
  the tabs and the panels away. On anything with a mouse the workspace now
  stays at every width: the sidebar slims, then slides in behind a toggle; tabs
  go icon-only (each with a tooltip); the right panel steps aside. The single
  column is for touch phones only.
- Tabs say what they are: **Chat, Orchestra, Agents, Board, Memory, Insights**
  (they were Thread, Fleet, Brain and Observatory), each with a one-line hint.
- A turn reads as a timeline: the agent's mark, a hairline through its tool
  steps, a node where it ends. Your prompt is the card that opens a turn;
  code blocks have an editor header; file edits are a review card
  ("Edited 3 files +12 −4"); a reply can be copied from its byline; the
  composer's border lights up when you're in it and send lights up when
  there's something to send.

### And the rest

- **Loom on Node older than 22.5 showed every thread empty** — no node:sqlite,
  so it opened a fresh JSONL log beside the real one (a shell that put nvm's
  Node 20 first after a reboot). The CLI now refuses to start on <22.5 and says
  why, and the log refuses to open an empty fallback beside a log.db.

- `loom up --restart` left the old daemon alive — its port freed, the process
  and everything it held still running — because shutdown waited on the
  browser's keep-alive and WebSocket connections forever. They're closed now,
  and a stuck shutdown exits after five seconds.
- The sidebar rebuilt itself every five seconds, dropping hover and focus under
  the pointer; it only redraws when something changed. Older threads fold
  behind "Show N older".
- The everyday confirmations (abort a run, remove a project, clear the queue,
  update Loom) are an in-app dialog; the browser's own was dismissed unseen by
  some embedders, so Abort simply did nothing.
- Escape closes any composer menu; the right panel opens by default only on
  wide windows; a reload reopens the project you were in.
- **Reload mid-reply and the reply is still there.** A thread's first page
  carries what agents are typing in it right now, and stream frames carry their
  offset, so a window opened mid-answer shows the whole reply so far and keeps
  going without repeating or dropping words.
- When the daemon stops answering, one banner says so and how to start it,
  instead of a "Failed to fetch" toast every few seconds; it clears itself and
  the views refresh when the daemon is back.
- Terminals stopped stacking a "restored scrollback" divider and prompt for
  every restart nobody typed through.

### On the phone

- Replies stream in live, over the LAN, the tailnet or Loom Cloud, and render
  as markdown — code blocks, lists, bold, inline code. The orchestrator's plan
  reads as a plan card, not a JSON dump, and the Fleet previews drop the marks.
- The Pair screen's second button said "Paste link instead" and actually
  submitted the fields. It now says Connect when something's typed (Enter works
  too) and pastes from the clipboard when nothing is.
- A thread that can't load (the route still settling, the daemon down) says so
  and retries until it does, instead of sitting blank; "Network request failed"
  became a sentence that says what to check.

## [1.0.1] — 2026-09-21

### Orchestra spawns its workers again

- **An orchestrator's plan was being thrown away before it ran.** Every run
  planned tasks and started none: the Fleet sat idle, no task threads appeared,
  and the thread said *"your reply had no ```loom actions block"* directly
  underneath a reply that plainly contained one.
- The engine parses accumulated turn text, and that text was capped to its
  **last** 20,000 characters. A plan's block sits at the END of a long reply,
  so the cap kept the closing fence and threw away the opening one; the parser
  saw an unterminated block and reported nothing to run. **The better the
  orchestrator planned, the more certainly its plan was binned.** Measured on a
  real run: seven consecutive plans of 6, 5, 5, 5, 5, 8 and 8 tasks, every one
  parseable from the log and every one destroyed.
- The budget is now far clear of any plausible reply, and when it is reached
  the cut is made at the start of the actions block rather than at a blind
  character offset — so what protects memory can never decapitate the payload.

### Answer an agent where it asked

- **An agent's question is now a card you can answer in the thread.** It was a
  line of text with nothing to click, which made the one moment Loom exists to
  surface — an agent blocked on a human — the worst affordance in the app.
- The answer goes to **the agent that asked**, taken from the card. Through the
  composer it went to `state.selected`, which in an orchestra thread is the
  orchestrator — so answering a worker sent the answer to the wrong agent.
- A question that plainly offers a choice becomes buttons. Anything ambiguous
  falls back to the text box, because a wrong guess puts words in your mouth
  and sends them to an agent.

### A giant icon no longer eats the Board

- Board → GitHub rendered a single enormous ⓘ filling the pane whenever `gh`
  couldn't list pull requests, pushing the columns out of view.
- `svg()` emitted no width or height, so an icon in a container that forgot its
  CSS rule stretched to fill the line — and `.bnote` was such a container.
  Icons now carry an intrinsic size, so a **future** icon dropped somewhere
  unstyled looks slightly wrong instead of covering the screen.

## [1.0.0] — 2026-09-21

### Rewind — put the work back the way it was

- **A checkpoint before every turn**, and **Rewind** on the Update card of the
  turn it undoes. There is a **Rewind…** list under More for all of them, and
  `loom rewind` in the terminal. The honest answer to *undo that* used to be
  "read the diff and retype it": `turn_diff` looks like the answer and isn't,
  since its patch is truncated at 12KB and an untracked file appears in it as
  a line with no content.
- **It restores files, not history.** HEAD does not move, your commits are not
  touched, and the thread is not edited. What happened still happened.
- **`.gitignore` applies at capture**, so `node_modules`, build output, `.env`
  and `.loom/` are never read, never stored and never restored — which is why
  a rewind cannot eat the event log.
- **A rewind is itself rewindable.** It saves what it is about to replace
  before replacing it, and hands that back: *Undo the rewind* in the thread,
  an id on the command line.
- **Refused while an agent is mid-turn**, naming who. Replacing the tree under
  a running agent puts the damage in whatever it writes next.
- Checkpoints live on hidden refs under `refs/loom/checkpoints/`, so no branch
  listing, no stash and no `git log` shows one. The newest 60 are kept.

### A transcript you can turn up

- **Normal / Thinking / Verbose**, under More. Normal drops reasoning entirely
  rather than folding it — the working out is not the transcript. Verbose
  opens it and attaches the raw payload to tool calls and to the
  orchestrator's brief, the two places a summary stands in for something
  bigger. Remembered per project.
- **A long block is readable to the end.** Code wraps instead of scrolling out
  of the bubble, and every block — markdown or raw — carries a copy button.
  The orchestrator's `{"actions": …}` plan used to be clipped in a scroll box
  with no way to reach the closing brace.

### Orchestrating from Main stays in Main

- **The orchestrator answers in the thread you asked in.** It used to open one
  of its own and walk you into it, leaving the goal you typed behind in a
  thread that then said nothing about it.
- **Each task row opens that task's thread.** They were findable only by
  hunting the sidebar for a title you half remembered.
- **A borrowed thread is given back.** Replying in a run's own thread steers
  the run for good; a thread the run borrowed stops answering for it once the
  run is terminal, so Main goes back to being Main rather than forwarding
  every later message to a finished goal.

### A thread says who's working in it, and whether it's still going

- **A task thread is labelled with the agent doing that task**, not with
  whoever holds the project baton. During a run with four workers every task
  thread used to claim to be the baton holder, so a Codex task and an
  Antigravity task looked identical. A thread pinned to an agent answers the
  same way.
- **Thread rows show status** — a live pulse while a task runs, green when it
  finishes, red when it fails, amber when it's waiting. Every answer comes
  from a status the daemon already reports; a thread it can't know about gets
  no mark rather than a guess.
- The status payload now carries one row per task (thread, agent, kind,
  state) instead of only a count, which is what made both of those possible.

### Models in Orchestrate

- **Every agent chip carries its model**, orchestrator and workers alike,
  beside its permission chip. Orchestrate could pick who ran a goal and never
  what they ran it on: the model picker was bound to the one agent the chat
  composer is aimed at, which in Orchestrate is nobody.
- **A dashed “+ model” chip** adds an API model to the cast and opens its
  picker straight away. Until a model is picked the chip warns, and Orchestrate
  refuses to start — naming the agent — rather than failing three tasks in.
- The model list's provider-asked source had no case in its footer, so it
  printed *“no model list for this agent”* directly above 446 of them. And it
  no longer offers a model agent a **Default**, which for that kind is the one
  option that cannot work.

## [0.2.6] — 2026-09-20

### Right-click, and a composer that fits

- **Right-click a project** for everything you can do to it: open, new chat,
  settings, **rename**, copy path, and **Remove from Loom**. Those were
  scattered — settings behind a gear, rename nowhere at all, and removing a
  project only in `loom projects --forget`.
- It says **Remove from Loom**, not Delete, and the confirm says the folder,
  the history and `.loom/` stay on disk. A menu item that says delete and
  doesn't is as bad as one that says delete and does.
- **Right-click a thread** to open it, rename it, pin which agent answers in
  it, or forget it. The main thread offers only what applies to it, rather
  than offering everything and refusing half.
- Escape and any click outside close the menu, arrow keys walk it, and it
  flips rather than hanging off the edge of the window.
- **MCPs and Skills moved into a More menu** in the composer, which also
  reaches Prompts and Attach. That row was holding the model, the agent, a
  permission chip, five buttons and send, and wrapped on a narrow window. The
  count badge stayed outside — *two skills are on* is the part you need
  without opening anything.

### Setup tells the truth about this machine

- **Claude Code showed "not installed" on machines where it is.** Anthropic's
  installer puts the binary in `~/.local/bin`, and Loom trusted `PATH` alone —
  which an interactive shell has and a detached daemon may not. Codex, Grok
  and Antigravity already looked in their known locations; claude-code was the
  one still guessing. Telling someone to reinstall software they already have
  is the worst kind of wrong answer.
- **The Model (API) row said "couldn't confirm it's signed in" and printed a
  blank command.** There is nothing to sign in to: a model agent is usable
  when a provider has a key, so it says which providers are configured, and
  when none is, it gives you `loom providers:set …` instead of an empty box.
- **The desktop app says Loom in the menu bar**, in a dev run as well as a
  packaged one. macOS takes that title from the running bundle, not from
  `app.setName()` — which is why setting the name in code never fixed it. The
  `.app` filename is unchanged, so the Homebrew cask keeps working.

## [0.2.5] — 2026-09-20

### Install it with Homebrew

- **`brew tap nickthelegend/loom https://github.com/nickthelegend/loom` then
  `brew install --cask loom-desktop`** — and `brew upgrade --cask` after that,
  which is a real update path for the macOS build that can't replace itself.
  The cask carries both architectures and is regenerated from the published
  checksums by the release job, so it can't go stale.
- **Check for Updates… recognises a Homebrew install** and hands you the
  `brew upgrade` command instead of downloading over a copy brew is tracking —
  the same rule the Linux `.deb` already had. **Run it in Loom** runs it in
  Loom's own terminal, the one in the dock, so you watch the upgrade rather
  than having it happen invisibly inside the app.
- It does **not** get you past Gatekeeper, and doesn't pretend to: brew
  quarantines cask downloads on purpose. First launch asks once, as it does
  for a dmg you downloaded yourself. The cask deliberately does not strip the
  quarantine attribute — that protection exists *because* the app is unsigned.

### A model agent can write, when you say so

- **`--write`** gives a model agent `write_file`, and **`--run "npm test"`**
  gives it `run` with an allow-list. Every write and every command is a card
  in the thread that you allow or deny before anything happens — the same
  approval surface Claude Code's "always ask" already uses, now asked from
  inside the daemon instead of over MCP.
- **It asks in `auto` too**, which is stricter than the CLI mapping and
  deliberately so: a CLI in your roster is one you installed and signed into,
  and a model agent is a name you picked off a provider's list an hour ago.
  `bypass` is the only mode that doesn't ask, because that is what bypass
  means.
- **The card says what would happen** — *write src/app.ts: 40 lines
  (replacing 12) — fix the port* — rather than dumping the whole new file at
  you.
- The allow-list is a prefix match on whole commands and there is no shell, so
  `npm test` permits `npm test --watch` and refuses `npm testify`,
  `npm test; rm -rf ~`, backticks, pipes and redirection. A tool is only
  offered when it can be used: no allow-list, no `run` tool at all.
- With nobody to ask — no daemon, a script, a test — the answer is **no**. A
  tool that proceeded because the UI wasn't wired up would be the worst
  failure this could have.

### A model agent can read the project

- **`"tools": true`** on a `model` agent gives it `read_file`, `list_files`
  and `search` — read-only, inside the project, `.git` and `.loom` excluded,
  every path resolved and proven contained before anything opens it. A
  reviewer that can't read the file it's reviewing is being asked to guess.
- Each call appears in the thread as a `tool_call`, like any other agent's
  work, and the loop is bounded: after eight hops the model is told to answer
  with what it has rather than being cut off mid-thought.
- **No writing and no shell.** A model that can write files is exactly as
  dangerous as a CLI that can, and the right answer is the permission layer
  Loom already has. That's the rest of #87, and it stays open for it — a free
  model editing a repository because it felt like it is not a thing to ship
  quietly.

### Ask several models at once

- **`loom ask --models a,b,c "…"`** sends one prompt to several models at the
  same time, each in its own thread named after the model, with the project's
  memory brief attached. `--free` picks the free ones the providers have right
  now, up to `--limit`. With free quota, asking five models costs what asking
  one costs — and *which of these is right* is a judgement a person makes in
  ten seconds and a model makes badly.
- The agents that run are **transient**: five asks don't leave five agents in
  your roster. The threads stay, because those are the part worth keeping.
- One model failing doesn't take the others down — its thread carries the
  error, the rest carry their answers.

### A thread remembers who answers in it

- **Pin an agent to a thread** and it answers there, whoever holds the baton —
  so two threads can be talking to two agents at once, which is the point of
  having agents that cost nothing. Picking an agent for a new chat now pins it
  instead of handing over the baton, and the sidebar shows which thread is
  with whom.
- **It doesn't take the baton.** The baton is the write lock for work on the
  repository; a conversation doesn't need it, and taking it would stop
  whatever is actually working.
- A thread can pin a **model** too, for agents that can change model per turn
  (the `model` kind). Binding one to an agent that bakes its model into a
  spawned process is refused where you can fix it, rather than ignored where
  you'd never notice. The main thread still follows the baton — that's what
  makes it the main thread — and a thread whose agent has left the roster
  falls back to the baton rather than becoming one nobody can type in.

### Agents that are models, not CLIs

- **A new agent kind, `model`.** It's an HTTP endpoint rather than a
  subprocess: OpenAI-compatible chat completions, streamed into the thread as
  they arrive, with reasoning shown as reasoning and token counts on
  `run_complete`. Nothing to install. It has no tools yet, so what it's for is
  the thinking work — planning, reviewing, summarising, answering — which is
  most of what a fleet does between edits.
- **Providers, and keys where keys belong.** OpenRouter, AgentRouter, OpenAI,
  Groq and a local Ollama are known by name; anything else speaking
  `/v1/chat/completions` works with a base URL. The project config names a
  *provider*, never a secret: keys live in the environment or in
  `~/.loom/providers.json` (0600), and no route, log or listing ever returns
  one — you get the last four characters. `loom providers`,
  `loom providers:set <id> --key …`.
- **`loom models`** asks each configured provider what it can run right now,
  cached for ten minutes and refreshable, with the free ones marked. A model
  list that's typed out by hand goes stale; one that's asked for doesn't.
- **Fallbacks that read the answer.** A dry free pool (402) or a rate limit
  (429) moves to the next model in `fallbacks` and says so once in the thread;
  a wrong or retired model name (503) stops, because trying something else
  would hide the typo rather than fix it. Each refusal is explained in its own
  terms — a rejected *client* is not a rejected key.

### Retrieval that can follow a synonym

- **A semantic channel for the brain** (`brain.semantic`, or Settings →
  Brain): all-MiniLM-L6-v2 embeddings unioned with the three lexical channels,
  so *how does login work* reaches a note about Supabase JWKS. Measured on the
  recall set that shipped with 0.2.4: recall@5 **0.50 → 1.00** on synonyms,
  **0.80 → 1.00** across word forms, unchanged at **1.00** on literal queries.
  Warm cost is about a millisecond a query.
- It is **not** a dependency and never will be: the model is 23MB but its ONNX
  runtime is ~470MB, so Loom asks you to install that yourself
  (`npm i -g @huggingface/transformers`) and behaves exactly as before when
  it's missing — a channel that can be absent must fail into the old answer,
  not into an error. Vectors are cached per memory hash beside the brain, and
  the model stays offline after its first download.

### macOS gets the update too

- **Help → Check for Updates… on macOS** now finds the build for your
  architecture, downloads it, and **verifies its SHA-256** against the
  checksums the release publishes — a file that doesn't match is deleted
  rather than opened — then opens the disk image for you to drag across. The
  drag stays yours: macOS only lets an app signed by a certificate it trusts
  replace itself, and this build is ad-hoc signed. The checking is the part
  worth having; the checksums have shipped since 0.2.0 and nobody compares
  them by hand.

## [0.2.4] — 2026-09-20

### The desktop app can update itself, where that's honest

- **Help → Check for Updates…** on **Windows** and the **Linux AppImage**:
  it asks before downloading, installs on quit, and restarts only when you
  press Restart. On **macOS** it refuses and says why — the build is ad-hoc
  signed, and macOS only replaces an app signed by a certificate it already
  trusts — and opens the releases page instead. A `.deb` install is left to
  the package manager that owns it. The release now publishes the update feed
  for those two platforms and deliberately not for macOS: advertising an
  update the OS will refuse to install is worse than advertising none.

### Dark mode in the preview

- **Auto / light / dark for the previewed page**, independent of Loom's own
  theme and remembered per project, alongside the widths. It re-points the
  page's own `prefers-color-scheme` rules through the proxy bridge and makes
  `matchMedia` answer to match, so both CSS-themed and JS-themed apps follow;
  Auto restores every rule exactly as it shipped. Where Loom can't reach the
  page it says so rather than offering a switch that does nothing, and the
  screenshot — a real browser — honours the scheme either way.
- The width you chose is now actually **read back**: it was being saved and
  never restored, which is the same as not remembering it.
- A screenshot and an element pick both carry the conditions they were taken
  under (*375×812, dark mode*) into the prompt.

### The baton can carry the work

- **`git.mergeOnHandoff`** (with `worktreePerAgent`): handing the baton from A
  to B merges `agent/A` into B's checkout, so the next agent starts from what
  the last one finished. It refuses rather than guesses — uncommitted work on
  either side, or a merge already in progress, is reported instead of merged —
  and a conflict is left in the tree with the files named, in the briefing and
  in the handoff event. A conflict stops a route instead of prompting an agent
  on top of conflict markers.

### Routes: steps that decide whether to run

- **A route step can carry a condition on the previous turn** and is skipped
  when it doesn't hold: `loom route 'planner,executor,reviewer?lines>200' "…"`,
  or `{ "step": "reviewer", "when": "lines>200" }` in the project config.
  Conditions read the turn's own diff — `changed>N`, `changed<N`, `lines>N`,
  `lines<N`, `touched:<glob>`, `!touched:<glob>` — and nothing else: a
  condition must be something Loom measured, never a judgement about the work.
  Unreadable ones are refused when the route is defined rather than quietly
  never matching, the first step can't be conditional (no turn to measure),
  and a skipped step appears in the thread with the numbers that decided it.
  Skipping isn't failing — the route completes.

### A pull request you asked for

- **Open PR on a review card.** With branch-per-card on, a card in review shows
  what a PR would carry — the branch, its commits, its files and the exact
  command — and opens it only when you press the button. Asking pushes
  nothing; publishing has never been implicit and still isn't.

### Coming back to a project

- **A digest of what happened while you were away** — goals, landings,
  failures, a dead server, and what's waiting on you, newest first and each
  line clicking through to the moment it came from. Shown when you've actually
  been away; `loom digest --since 8` in the terminal.
- **The desktop app's notifications carry the question itself**, not "an agent
  needs you", and on macOS you can answer from the notification. Nothing fires
  while you're looking at that conversation.

### Goals: a spend cap, and more than one at a time

- **`loom orchestrate --max-usd 2`** stops a goal at its cap the way the team
  budget always did — running work finishes, nothing new starts, and the goal
  waits for you. A project default lives in `budgets.perGoalUsd`, and a word
  lands in the thread at 80% rather than the stop being the first you hear.
- **`maxConcurrentGoals`** lets disjoint goals run side by side. A goal's
  scope is the `touches` its plan declares; one that hasn't said what it
  touches counts as everything and waits. Overlaps queue with the collision
  named. Still one at a time unless you ask for more.

### The queue can wait, and can be kept

- **Queue for later**: a prompt can be held for a time, until a goal actually
  **lands**, until that goal's **checks go green**, or until the project has
  been quiet for a while. The row says what it's waiting for and a click
  releases it. (`loom queue at 03:00 …`, `loom queue after green:<runId> …`)
- **Recipes**: save what's queued and run it on any project. Steps remember
  their target by **role**, so a recipe travels; anything the project can't
  resolve becomes an Auto prompt rather than a refusal. (`loom queue save`,
  `loom queue run`, `loom queue recipes`)
- **Drag to reorder** in the web app; the arrows stay for anyone who can't
  drag, and the phone gained up/down controls it never had.

## [0.2.3] — 2026-09-20

### The Browser tab knows your dev servers

- **Loom can run them.** Declared under `servers` in `.loom/config.json` and
  suggested from `package.json` (a suggestion you accept, never something that
  starts itself). Start, stop and restart from the Browser tab or the CLI.
- **The state is a fact, not a guess**: *running* means a port answered,
  *starting* means the process is up and nothing is listening yet, and
  *crashed* carries the exit code.
- **Its output is there too**, under the page it serves — which is where the
  reason for a blank frame usually is — and a server that dies while an agent
  is working against it says so in the thread.
- Clicking a server points the preview at it; no more typing ports from memory.
- Every server Loom started is stopped when the daemon goes, so nothing is left
  holding a port.
- `loom servers`, `loom servers start|stop|restart <name>`, `loom servers logs
  <name>`.
- **The preview emulates a width** — Fit / 375 / 768 / 1280, remembered per
  project and scaled down when the dock is narrower than the page.
- **It reloads when an agent changes files** (a toggle, on by default), so
  watching a change land doesn't involve remembering to refresh.
- **The previewed page reports back.** Loom previews a server through its own
  proxy — forwarding everything, including the hot-reload socket — and injects
  one script. The **Page** pane shows the page's console and its requests,
  live, and a click puts a line into the composer as context.
- **An element picker.** Click the thing that's wrong in the preview and its
  selector, text, box and markup land in the composer.
- **A camera button puts the view into the composer.** The page is another
  origin and can't photograph itself, so the daemon takes the shot with the
  project's own Playwright; a project without it is told exactly that.

### An Update button that actually updates

- **Loom says when a newer version is out** — checked against the published
  release, cached for hours, shown as a pill in the status bar.
- **One button in Settings → Updates**, which says exactly what it will run
  before it runs it: a git checkout pulls and rebuilds, a global npm install
  reinstalls itself, and anything else is pointed at the release rather than
  having a command guessed at and run over it.
- **A checkout with uncommitted changes is refused** (modified tracked files —
  an untracked scratch file doesn't stop a fast-forward).
- The commands' output streams while they run, then the daemon restarts on the
  new build and the page reconnects to it.
- `loom update [--check] [--yes]` does the same from the terminal.

## [0.2.1] — 2026-09-20

### The prompt queue

- **What you type while something is running now waits where you can see it.** A
  prompt sent to a busy agent used to be queued invisibly — logged into the
  thread as if it had been sent, with nothing to look at and nothing to change —
  and a goal typed while another goal ran was refused outright.
- **The queue is a surface**, above the composer on the web, the desktop app and
  the phone, and `loom queue` in the terminal: every waiting prompt with who
  takes it, editable in place, movable, removable, pausable.
- **Each prompt names its own target:** one agent, the **orchestrator** (a whole
  new goal, started when the running one finishes), or the auto router — and you
  can change it while the prompt waits. The baton moves with it.
- **A question holds the queue:** an agent that stops to ask you something isn't
  answered by whatever you queued behind it. The queue waits and names who
  asked; your typed reply goes straight out and lifts the hold, so what was
  waiting runs next. A pause you set yourself stays until you resume it.
- **Stop pauses the queue** instead of emptying it, and a prompt that can't be
  sent (budget, quarantine, a policy, a missing agent) stays put with the reason
  on the queue rather than disappearing.
- **A prompt enters the conversation when it is sent**, not when it is queued, so
  the thread stays an honest record of what each agent was actually asked.
- Survives a daemon restart, reloaded **paused** (`.loom/queue.json`). API:
  `GET/POST /api/projects/:id/queue`, `PATCH|DELETE .../queue/:itemId`,
  `POST .../queue/pause`, `DELETE .../queue`, plus a live `queue` socket frame.

### Fixed

- **An override of `loom/review` made while that review is still running** is no
  longer overwritten when the review finishes (D61) — found on a real PR, where
  a late review wrote `failure` over the owner's decision.
- **A turn is no longer blamed for Loom's own `.loom/` files.** In a project that
  doesn't gitignore `.loom/`, the event log and the queue file were landing in
  the agent's turn diff.
- **grok-code and agy** are detected from their own auth files instead of being
  reported signed-out, and the status bar says **live**, not offline, before a
  project is open.
- **A reply that lands after its window closed** no longer throws from a redraw.
- **An overridden review leaves its status where the owner put it.** A review
  coming back to a commit that was already overridden kept the decision but
  posted nothing, leaving its own "reviewing…" status pending — on a repo that
  requires `loom/review`, for ever.
- **Retargeting a queued prompt** to an agent the project doesn't have is
  refused when you make the change, not when the queue reaches it.

### Loom Teams, Phase 6: land in turn, hear it now

- **6 more design decisions** (D79–D84), settled with the owner.
- **The landing train:** on a repo with no merge queue, Land queues a goal in its
  lanes and Loom merges it on its turn: fresh main in, the fast tests, a push,
  green checks on that commit, then `gh pr merge --squash`. The slot is a team-hub
  lease on `.loom/landing/<lane>` held as a hard zone, so every hub (in-memory,
  `loom hub`, hosted SQL) arbitrates it with no new API. Waiting goals show
  **queued** and go as soon as the lane frees. A red check on its turn hands the
  lane on, and the goal rejoins when it's green. Repos with a merge queue land as
  before.
- **Lanes:** `landing.lanes` in `loom.team.json` are path scopes; goals in
  different lanes land at the same time.
- **GitHub webhooks into the hub, no App needed:** `loom hub` takes
  `POST /github/webhook/:teamId`, checks `X-Hub-Signature-256` against the team's
  secret, and posts PR, check, review and deploy events to the feed.
  `loom team webhook [--install] [--rotate]` sets it up. The hosted hub gets a
  `github-webhook` Edge Function and `supabase/migrations/0009_phase6.sql`
  (deployment pending).
- **Polling and webhooks agree:** one mapping (`src/core/github-events.ts`) gives
  both the same dedupe keys, so a fact is posted once. Failing checks are now one
  feed event per check and commit, and `gh pr list` polling reads `headRefOid`.
- **Faster fixes:** a check result or merge for one of your goal PRs makes your
  daemon look at it immediately, not at the next 30-second poll.
- **UI:** a `queued` landing chip (desktop and phone), and feed lines for the
  train and for reviews that arrive by webhook.

## [0.2.0] — 2026-09-19

Loom Teams: five phases, 78 design decisions, several people and their agents on
one repo. The sections below go phase by phase, newest first.

### Loom Teams: loose ends closed

- **Paste-the-URL sign-in** for the hosted hub on machines without a browser
  (`loom team signin --paste`; `loom runner join` uses it by default).
- **Stacks fold when a lower PR keeps failing:** its lower PRs close and the top
  one retargets the base branch, so the normal fix loop can fix it.
- **CI minutes per goal:** Actions time on a goal's branch is recorded when it
  lands and shown in team spend (desktop and phone).
- **Docs:** a Teams user guide ([docs/teams.md](docs/teams.md)), a docs index,
  a source map, and READMEs for `supabase/`, `src/hub/`, `test/`, `scripts/`
  and `hardware/`.

### Loom Teams, Phase 5: runners

- **12 more design decisions** (D67–D78), settled in a design interview.
- **Runners:** a member's always-on Loom daemon that takes goals from the team
  hub. Pair it with `loom runner pair` / `join` (a device of the same member,
  revocable with key rotation); keep it up with `loom runner install` or
  `Dockerfile.runner`.
- **Jobs on the hub:** start / continue / fix / return / land, with atomic claims,
  heartbeats carrying a progress snapshot, and stale reclaim (MemoryHub, `loom
  hub`, SQL `0007_runners.sql`).
- **Move a running goal** to a runner at a safe point (branches pushed to
  `refs/loom/run/<id>/*`, the orchestrator resumes there) and **bring it back**;
  Land reaches goals that live on a runner.
- **Trust tier:** a fresh clone (or container) per goal, a scrubbed environment,
  `runners.permissions` as the ceiling, shared runners only when
  `runners.shared` allows, a fine-grained token checked by `loom runner doctor`.
- **Away-from-keyboard CI fixes:** the owner's runner takes a goal that needs
  someone once the owner has been offline 15 minutes.
- **Deploys and release notes:** deployment results in the feed, a phone alert
  when a failed deploy contains your goal, `loom team release-notes --since`.
- **Phone:** tapping an alert opens its project and goal.

### Loom Teams, Phase 4: land safely

- **15 more design decisions** (D52–D66), settled in a design interview.
- **Checks come back to the owner:** the owner's daemon polls its goal PRs every
  30s (`gh pr checks --required`). A failing check is rerun once; a pass on rerun
  is labelled `loom:flaky`. A real failure's log tail (fenced as untrusted) reopens
  the goal, and the fix is pushed to the same PR. At most 2 attempts, then the
  goal needs a human and the phone is alerted.
- **Cross-vendor review:** a different-vendor agent reviews each goal PR on open
  and after each fix (max 3), posts a COMMENT review and a `loom/review` status;
  only high findings fail it, and they share the fix budget. Owners can override
  with a reason.
- **Land** (`loom land`, a button on desktop and phone): fresh main merged in,
  `landing.fastTest` from `loom.team.json`, push, `gh pr merge --auto --squash`.
  Conflicts get one agent attempt; hard-zone conflicts go to a human.
- **Stacks** (opt-in, `delivery.stack: "auto"`): big goals become 2–4 PRs cut
  along the integration branch's merge commits, landed bottom-up.
- **Adopt:** a teammate takes a stuck goal whose owner is away, fixes it on the
  owner's branch, and hands it back; the owner's daemon backs off meanwhile.
- **Budgets:** per-goal cap (pauses the goal) and per-member daily cap (no new
  goals); cost rollups per member/day, per goal and per landed PR.
- **Doctor:** `loom team doctor` reports merge-queue traps and opens a PR adding
  `merge_group:` to workflows. It never changes settings.
- **Hosted hub:** `SupabaseHubClient` over RPC and Realtime, GitHub sign-in via
  Supabase (loopback), `loom team signin` defaults to hosted; SQL `0005`
  (`extend_lease`, `team_member_list`) and `0006` (landing feed events).

### Loom Teams, Phase 3: one brain

- **12 more design decisions** (D40–D51), settled in a design interview.
- **Team memories:** durable memories from a shared project are published to the
  hub sealed under the team key, with an HMAC of the normalized text. The hub
  merges exact twins as confirmations without reading them (MemoryHub, `loom hub`
  and SQL `0004_team_memories.sql`, tested on Postgres).
- **Who can change what:** only a memory's author edits or forgets it; a teammate
  records a correction that supersedes it. Resolving keeps the loser, linked to
  the winner, which inherits its confirmations.
- **Tiered briefings:** canon > confirmed by 2+ > your own > a teammate's
  proposal, each line labelled. Failures and facts age out of briefings after ~90
  days unless re-confirmed.
- **Untrusted memories:** a turn that read the web, GitHub issue/PR text or a
  fetched URL marks what it taught as untrusted. Untrusted memories stay personal
  until you trust them.
- **Canon in `AGENTS.md`:** a Loom-managed section with per-line markers; lines
  added by hand count too. Promotion goes through one rolling `loom/canon` PR,
  which also adds `@AGENTS.md` to `CLAUDE.md`. The native-memory import skips the
  section, so canon never loops back in.
- **Live team context** in worker and handoff briefings, up to 1.5k characters:
  - teammates' leases on the same paths;
  - open PRs that change them (PR feed events now carry changed paths);
  - failing checks;
  - predicted conflicts.
- **Inbox:** contradictions, near-duplicates, corrections, untrusted memories and
  promotion candidates. REST `/api/projects/:id/team/brain[/:action]` and
  `loom team brain`.

### Loom Teams, Phase 2: stop colliding

- **12 more design decisions** (D28–D39), settled in a design interview.
- **Leases:**
  - scopes are expanded to real files plus directory prefixes, and hard zones come
    from `loom.team.json`;
  - hub claim, extend, renew, landing and release, with atomic hard-zone
    arbitration, in both MemoryHub and SQL (tested on Postgres).
- **Orchestra holds** stop a task from starting:
  - **decide:** the task overlaps a teammate's lease and needs an `overlap`
    decision;
  - **wait:** it waits for another goal's PR to merge, then rebases onto main;
  - **zone:** it queues behind a held hard zone;
  - **capacity:** the team is at its agent limit;
  - "Stop waiting" releases a wait by hand.
- **Drift:** when a worker edits outside its declared touches, the lease widens and
  the team is told. Drift into someone else's hard zone pauses the worker.
- **WIP refs** (`refs/loom/wip/<member>/<run>`) plus `git merge-tree` predict
  conflicts. Both owners and both orchestrators hear about them.
- **Leases are released when the goal lands.** "Landing" means a merged PR, a
  delivered push, or an applied run.
- **Team policy enforced:** permission ceiling (`bypassRequiresPlan`), agent
  allowlist, protected-branch delivery (forces a PR), and per-member and
  team-wide concurrency caps.
- **Fixes:**
  - an orchestrator replying with no actions while nothing was running looped
    until the round limit, and now waits for a human;
  - an abort during a run's final wrap-up was overwritten by "completed";
  - a member's own `gh` poll reporting their PR merged was ignored.

### Loom Teams, Phase 1: see each other

- **The design is settled:** 27 decisions from a design interview, recorded in
  docs/teams-architecture.md §1a.
- **Team crypto:**
  - an XChaCha20-Poly1305 team key;
  - an X25519 sealed box for key envelopes;
  - Ed25519 signatures on everything a daemon publishes;
  - the invite link carries the key in its `#fragment`.
- **The hub:**
  - the `HubClient` protocol, with `MemoryHub` as the reference rules;
  - `loom hub`, a self-hosted hub over HTTP + WebSocket;
  - the hosted hub's SQL (RLS plus rule functions), tested against a real Postgres.
- **Team Link in the daemon:**
  - sign-in, create, invite, join and leave;
  - removal rotates the key forward;
  - opt-in project sharing, with auto-match on the git remote;
  - heartbeats carry intent only;
  - a goal/plan/PR feed, with `gh` polling when there is no GitHub App.
- **Worker commits carry `Loom-Goal`, `Loom-Task`, `Loom-Agent` and `Loom-Member`
  trailers.**
- **The orchestra protocol gains `touches`** (declared file globs per task).
- **Fix:** a removed member's daemon now hears its own removal. It was cut off
  before the announcement.

### Permissions, plan mode, git delivery, fleet, prompts

- **Permission modes per agent: bypass, auto, always ask.**
  - Each is mapped onto each CLI's own flags, and every cell was verified against
    the real CLI (`scripts/verify-permissions.mjs`).
  - Always ask on Claude Code routes each tool use to a real approval in Loom,
    through a built-in MCP permission-prompt server. Verified with the real CLI
    (`scripts/verify-approvals.mjs`).
  - Two cells measured broken are shown as unavailable instead of lying: OpenCode
    "ask", and Antigravity "auto" (which writes to agy's scratch folder).
- **Plan mode.**
  - Chat turns write a markdown plan instead of code.
  - Orchestras commit `plans/<run>/PLAN.md` plus a spec per task before workers
    start, and write results back at the end.
- **Git delivery policy: none, commit, push, or PR.** Covers chat turns and finished
  orchestras. PR mode pushes the run's branch and opens a PR with `gh`.
- **Fleet:** `GET /api/activity` and a Fleet view of every agent's thread, task and
  last step.
- **Prompt manager:** saved and pinned prompts, plus automatic sent-prompt history
  (`/api/prompts`).
- **Teams:** researched architecture in docs/teams-architecture.md.

### Orchestra: one orchestrator, many parallel workers

- **`loom orchestrate "<goal>"`**, plus Orchestrate mode in the app.
  - Any agent can orchestrate: Claude Code, Codex, Antigravity, Grok or OpenCode.
    It plans the goal into a task graph.
  - Worker agents run every ready task at once, mixed kinds or several of the same
    kind. Each task gets its own thread and git worktree.
  - Finished work merges into `loom/orchestra/<run>/main`, and the orchestrator
    reviews, follows up, or finishes.
  - `orchestra:apply` merges the run into your branch. Nothing touches it before
    that.
  - Verified against the real CLIs:
    - Claude orchestrating Codex and Antigravity (278 s);
    - Codex orchestrating Grok, OpenCode and Claude Code (82 s, $0.31).
    - Both delivered working code with passing tests
      (`scripts/verify-orchestra.mjs`).
  - Design credit: Agent Orchestrator (Apache-2.0). See THIRD_PARTY_NOTICES.md.

### Loom Cloud: reach your agents from any network

- A Supabase Realtime relay, end-to-end encrypted (XChaCha20-Poly1305). The key
  exists only in the pairing QR's URL fragment, so Supabase relays ciphertext.
- Relayed requests run against the daemon with the phone's own token. The admin
  bootstrap is refused over the relay.
- New commands: `loom cloud enable|disable|rotate`. Setup guide: docs/cloud.md.
- Connection patterns credited to T3 Code (MIT).

### Fixes found by running the real agents

- A worker's `.loom/` state made `git add` fail whenever the project gitignored
  `.loom/`. That failed every real Codex task.
- A project reached through a symlink (every macOS temp dir) registered twice, so
  two runtimes ran over one `.loom/`.
- OpenCode's default model is refused headless ("Model is unavailable"). With no
  model pinned, the adapter now picks one the server can actually run.
- `test/git.test.ts` assumed the default branch is `main`; CI runners use `master`.


### Hardening (production-readiness pass)

- **Closed a DNS-rebinding path to the admin token.** `GET /api/bootstrap` handed
  the admin token to any loopback socket; it now also requires a loopback `Host`
  header, so a malicious page (whose hostname rebinds to 127.0.0.1 but is still
  sent as the `Host`) is refused — while the genuine local console still boots.
- **WebSocket token out of the URL.** The durable bearer token rode in `/ws?token=`
  (browser history, proxy logs); it now travels in a `loom.bearer.<token>`
  subprotocol header, with `?token=` kept as a fallback for the CLI/native clients.
- **git flag-injection guard.** A ref/branch beginning with `-` (e.g. `-f`, which
  would force-discard the working tree) is rejected in `checkout` and worktree add.
- **No phantom daemon on an occupied port.** `loom daemon` on a taken port now
  reports "port already in use" and exits non-zero, instead of Express firing the
  listen callback on EADDRINUSE and printing a false "listening".
- The **security model** section of the README is rewritten to match: the local
  admin bootstrap and its rebinding check, the shared-host caveat, and the honest
  note that a paired client can open a real shell (arbitrary code as the daemon
  user) — bearer + tailnet is the boundary, so pair only devices you control.

### `loom tui` — a tabbed workspace, not just a thread

- The TUI is now four views: **Thread** (the streamed conversation), **Board**
  (agents, your cards, issues and PRs in the four flow columns), **Brain** (the
  memory the project has learned, grouped by kind with failures first and who
  learned each), and **Diff** (the working tree — changed files and a colourised
  patch). **`shift+tab`** cycles them, `/board /brain /diff /thread` and the
  `ctrl+p` palette jump straight to one, `pgup/pgdn` scrolls, and the viewport
  tracks a terminal resize. Everything the single pane did — routes, handoff,
  `/pair` QR, interrupt, the palette — stays. Backed by real data (new
  `brain`/`board` daemon-client methods) with pure, unit-tested formatters.

### Connect a phone — a QR from inside the app

- A **Connect a phone** button beside the terminal opens a modal with a QR (or a
  copy link) and a **Local network / Tailnet** toggle. When the daemon is still
  localhost-only, **Enable phone access** adds a *second listener* on the chosen
  LAN/tailnet IP — localhost is never torn down, so there's no dropped-socket
  window and none of the EADDRINUSE races a live rebind to `0.0.0.0` hits. The
  local (loopback) window bootstraps the admin token, so it can pair phones with
  no pairing dance of its own; a paired phone is never admin.
- **Client errors reach the Console.** `window.onerror` and unhandled rejections
  now stream into the same Console tab as the daemon's own logs, with the error
  dot — nothing dies silently in the browser.

### Brain — stronger injection, and it's genuinely shared

- The learned memory reaches every agent, not just Claude: the brief rides in
  Grok's `--rules` (a real system channel), and for Codex/OpenCode it's framed as
  an unmissable `LOOM SESSION MEMORY — authoritative, read first` block instead of
  loose preamble. The brain is the **project's** — a fact one agent learns reaches
  whoever takes the baton next ([`brain-shared` test](test/brain-shared.test.ts):
  five agents, five prompts, one shared memory). An opt-in eval
  (`LOOM_TEST_REAL=1`) checks a real model actually *uses* an injected brief.

### Native search — one palette over everything (⌘K)

- **⌘K / Ctrl+K** opens a command palette from anywhere, even mid-type. One box
  searches across **commands** (go to Thread/Board/Brain, open a panel, New task,
  Settings, toggle terminal/theme…), **agents** (talk to one), **files** and
  **code** (the project's own `/find` + `/grep`), **conversations**, and
  **worktrees** (jump to one — it `cd`s there in the terminal). Commands, agents
  and worktrees filter instantly; the daemon-backed sections stream in as you
  type. ↑↓ navigate a flat list, ↵ acts, esc closes. A ⌘K affordance sits in the
  sidebar search.

### Connect GitHub from the status bar

- The bottom bar shows whether `gh` is signed in and as whom. When it isn't, a
  **Connect GitHub** button runs the interactive `gh auth login --web` in the
  real terminal (Loom never touches the token — gh stores it) and polls until
  you're in, then lights the board up. The whole GitHub half (PRs, Projects,
  review) depends on this being true, so it lives where you can see it.

### GitHub & Linear, native

- **One board, three sources.** A segmented control switches the Board between
  **GitHub** (the live kanban), **Projects** (browse the owner's GitHub Project v2
  boards, items laid out by their Status column), and **Linear** (recent issues).
- **Review and approve PRs in place.** Open a PR's diff in-app and post the three
  reviewer verbs — comment, request changes, approve — through your own `gh`, signed
  as you. Approve asks first, because it publishes.
- **Open a worktree from any task.** One click cuts a checked-out branch in its own
  sibling directory: a PR worktree checks the branch out (forks included, via
  `gh pr checkout` into a detached worktree); an issue worktree cuts a fresh branch.
- **File a Linear issue with a team selector.** Loom reads `LINEAR_API_KEY` from the
  daemon's own environment and never stores it — the same bet it makes with `gh`. No
  key → an honest "not connected", never a dead form.

### Settings — one sectioned screen

- The lone Setup modal is now **Settings**, with a nav rail: **Setup** (what the
  machine still needs), **Diagnostics** (`loom doctor`, run live), **Updates** (build
  rev + how far the checkout is behind its remote), **Preferences** (theme, brain
  extractor, handoff brief style, default agent — read live, no restart), **Devices**
  (paired clients, revoke, pair), and **About**.
- `/api/setup`, `/api/doctor`, and `/api/updates` moved behind the auth wall — they
  inventory the machine, which matters the moment the daemon binds past localhost.

### The Brain learns on its own (mem0-style)

- After each turn a small Claude reads what changed and files typed memory **units**
  — constraint, decision, convention, fact, failure — reconciled on write
  (add / update / forget, never a growing blob), the approach mem0 pioneered, adapted
  to Loom's event log. Every unit's evidence is verified against the turn before it's
  kept. Retrieval unions an entity index with BM25.
- The **Brain tab** shows the learned units by kind; the extractor toggles off per
  project in Settings.

### Composer

- The agent chip is a real **picker** now — click it to switch which agent the
  composer talks to, instead of hunting the sidebar. Each control (attach, switch
  agent, model, send) is its own labelled button, and the message box starts at two
  lines, grows, then scrolls.

### Real agent output

- Agent **thinking** is shown in a collapsible block, kept apart from the reply, and
  messages render as **rich markdown** (headings, lists, code, inline code) instead of
  raw text.

### Board — everything in flight, and Tasks folded into it

- **The Tasks tab is gone.** The Board covers it: search issues and pull
  requests from the board itself, in GitHub's own query language
  (`is:issue is:open label:bug`), and **Start** still hands an issue to an
  agent. Tabs are Thread | Board | Brain.
- **Add your own cards.** `+ Task`, or the `+` in any column — including Ready
  to merge. These are yours, so the column *is* the state: dragging one really
  moves it and it persists. That's the difference from a PR card, whose truth
  belongs to GitHub and can only be pinned. Click a card's title to retitle it.
- Issues only appear when you search for them — a repo's whole backlog would
  bury the work actually in flight. And asking for issues no longer also hands
  back unrelated PRs: `gh pr list --search "is:issue …"` ignores the qualifier
  and returns open PRs, so the board now asks for what you actually asked for.

### Board — everything in flight, in one place

- A **Board** tab replaces Routes: four columns — working → needs you → in
  review → ready to merge — holding every piece of live work in the project.
- Cards are derived from real state, never stored. Loom supplies the ones with
  no PR yet (which agent is running, which is blocked on a question); the
  project's GitHub remote supplies the rest through your own `gh`: draft,
  review pending, CI failed, changes requested, approved. A card shows the
  agent's own logo, the branch, and links to the PR.
- **Drag a card** and it stays where you put it (per project, across reloads).
  A pin only moves a card — the badge keeps reporting what GitHub and the daemon
  actually say, because a drag can't approve a review or turn a red build green.
  Drop it back where its state says it belongs, or click its `pinned` mark, and
  it goes back to being placed by reality.
- No remote, or no `gh`? The agent half of the board is ours and still real —
  it renders, with a line saying why the pull requests are missing.
- **Routes lost its tab, not its home**: named pipelines and custom step lists
  both live in the New task modal (several agents *is* a pipeline), and live
  route state plus abort live in the Source Control rail. The mobile route sheet
  is untouched.

### Chats, and roles you name yourself

- **A project holds conversations.** The sidebar nests chats under each
  project; create, rename (double-click), and forget them. Everything else
  stays shared — one brain, one baton, one working tree. Only the talking is
  split. Forgetting a chat unlists it and nothing more: the log is append-only
  and the brain is built from all of it, so deleting a conversation shouldn't
  quietly rewrite what the project decided.
- Agents moved to the rail's roster, which is where they belong — an agent
  works the whole project, not one conversation.
- **Roles are free text.** Not planner|executor|reviewer|general any more: call
  an agent "architect" or "the one that writes docs". Click the role and type.
  Those three names still mean something if you use them (they seed the default
  ship pipeline, the rules router prefers a reviewer last, a route step matches
  by role) and nothing if you don't.
- The event log gained a `chat` column. **The first cut of that migration
  destroyed logs**: the chat index was created before the column was added,
  sqlite threw "no such column", and `EventLog.open` caught it and quietly
  started an *empty* JSONL log beside a database full of history. Migrate
  first, then index — and that catch now only covers the one case it was for
  (a runtime with no `node:sqlite`). If the module is there and the log won't
  open, it throws: losing the thread is worse than failing loudly.

### ADE brand marks

- Claude Code, Antigravity, opencode, Kiro and Codex now appear as their own
  logos wherever an agent does: the sidebar, the thread, agent chips, the New
  task modal, and board cards. Rendered from
  [@lobehub/icons](https://github.com/lobehub/lobe-icons) (MIT) by
  `scripts/gen-brand-icons.mjs` and frozen into an SVG sprite — the web app has
  no build step and no CDN, so it can't import React components.
- Keyed by adapter *kind*, not by name: you can call an agent anything, but its
  kind is what it is. A kind with no mark (a custom adapter, `echo`) keeps the
  hue monogram rather than borrowing someone else's brand.
- **Bridges are visible at last.** Antigravity is a bridge, and every view
  filtered bridges out — so a configured bridge rendered nowhere and Loom looked
  like it had ignored your config. Bridges now show in the sidebar, marked as
  bridges and not clickable, because they never hold the baton.

### Tasks — start work from a real GitHub issue

- New **Tasks** tab per project: the repo's open issues and pull requests in a
  sortable table (id, title, author, labels, assignees, status, updated), with
  an `Issues`/`PRs` switch, `Open` / `Assigned to me` filters, a query box that
  accepts GitHub's own search syntax (`assignee:@me is:issue is:open`), and
  pagination. Labels wear the colours GitHub reports for them.
- **Start** on any row opens Create task with the issue number, title, and URL
  already drafted, so a GitHub issue becomes an agent task in two clicks.
- Data comes from **your own `gh` CLI**, which already holds your auth — Loom
  needs no token, no OAuth app, no PAT of its own. It shells out the same way
  the adapters shell out to the coding agents you have installed.
- When it can't list, it says why (`gh` not installed, signed out, or no GitHub
  remote) instead of showing an empty table that reads as "no issues". The
  fetch is capped at 60, and a capped list says so rather than letting the last
  page imply it's the last issue. GitLab and Linear appear disabled — the row
  shows which providers exist and which one Loom can actually read.

- **The phone gets Tasks too**, which is where the feature always wanted to
  live: see an issue on the train, tap it, confirm, and an agent is working
  before you look up. Same daemon endpoint, same honest unavailable states. It
  asks for confirmation first — the desktop shows the brief in an editable field
  before it goes, and a tap on a scrolling list has no such beat.

### New project

- A **New project** button in the sidebar (shortcut <kbd>P</kbd>) with a proper
  modal, replacing the inline path field. It reports which ADEs were detected
  on the host after registering, and refuses a bad path out loud.
- In the desktop app the folder comes from a **native macOS picker**; in a
  browser the path is typed, since the daemon may be on another host. The
  preload exposes only that one call — no `require`, no ipc passthrough.

### Fixed

- The right rail showed the project you just navigated away from: it renders
  from `state.project`, which only a fetch filled in, so every switch left it
  one project behind until you touched it.
- **Enter did nothing on the pairing screen.** Paste a token, press Enter — the
  entire gesture that screen exists for — and nothing happened; only the button
  worked. Same in the route form. Both now submit on Enter, like every other
  field in the app.
- The Tasks `Issues`/`PRs` toggle was dead while the first `gh` fetch was in
  flight — the loading branch rendered the buttons but returned before wiring
  them, so they were inert for exactly as long as anyone would be looking at
  them.
- The GitHub mark in the Tasks provider row was an enabled button with hover and
  a pointer cursor, and no handler. It's the only provider Loom reads, so it's
  now the indicator it always was, not a control that does nothing.
- Dead code and CSS removed: an unused `dockShowing`, two write-only state hooks
  no consumer ever read, and five rules for classes nothing renders. `route()`
  now also clears `state.retheme`, which alone survived a view teardown holding
  the previous render's terminals.
- **Tasks blamed a missing remote for every failure it didn't recognise.** A
  timeout, a 500, a rate limit, or a private repo you lack scope for all told
  you to "add a GitHub remote and reload" — with the remote right there. gh's
  failures are now sorted by what gh actually prints, and the panel shows gh's
  own words. Fixes a live mis-read too: gh's message for a *non-GitHub* remote
  mentions `gh auth login`, so a GitLab remote was reported as "signed out".
- The terminal routes answered **429 "too many requests" for any failure to
  start a shell**, and `/term/input` could hand a JSON client Express's HTML
  error page. Only the session cap is a 429 now, and it says what the cap is.
- `cliAvailable()` had no timeout. It runs in front of HTTP handlers (Tasks
  probes `gh` on every request), so one wedged `gh --version` hung that request
  forever with no reply. Bounded at 5s, and the child is reaped.

### Documentation

- **Every SDK example told you to import from `loom-agents/sdk` — a package that
  has never existed.** It's `threadloom/sdk`. `test/docs.test.ts` now checks that
  the docs only import packages that resolve, and only names the SDK exports.
- `ARCHITECTURE.md` is the pre-build design record, and read as though it were
  the current map: two surfaces instead of four, an iOS-first app over APNs
  (it's Android-first over Expo), and settled questions still framed as risks.
  It now says what it is, and the corrections are marked inline.
- `desktop/README.md` claimed the bootstrap was unit-tested (it wasn't — now it
  is) and that `main.js` "only creates the window" (it owns the menu and the
  folder-picker IPC).
- The `LOOM_*` environment variables are documented, and Loom's own
  `LOOM_TERMINAL=1` marker is written down.

### Terminal — real PTYs

- Terminals now run on a real pseudo-terminal via **node-pty**, rendered with
  **xterm.js**: the shell is on a tty, so it draws its own prompt, echoes, and
  job control works — `^C`/`^Z`, `less`, `vim`, `htop`, window size. Verified
  end to end in the desktop app: `$(tty)` resolves to a real device, `stty`
  reports the fitted window, and `vi` repaints the alternate screen.
- node-pty is an **optionalDependency** with a probing loader, so a machine
  that can't build it still installs Loom and quietly gets the previous
  pipe-backed shell (`cd`/vars persist, `^C` works). `npm i -g threadloom`
  never breaks. `LOOM_NO_PTY=1` forces the fallback, and CI runs the suite
  both ways so it can't rot.
- Fixes a node-pty packaging bug: its prebuilt `spawn-helper` ships without the
  executable bit, so every spawn died with a bare "posix_spawnp failed". The
  loader repairs it, and proves it can spawn rather than trusting the require.
- Terminal input now travels over the project WebSocket (a tty needs a
  round-trip per keystroke); sessions keep scrollback and replay it, so a
  reload rejoins the session it left. Adds `/term/resize`, tab titles from OSC,
  clipboard keys, and reports the active mode from `/api/health`.
- Terminal logic moved out of `server.ts` into `src/daemon/terminals.ts`.

### Security

- **A symlink inside a project could read files anywhere on disk.** The
  Explorer endpoints resolved paths with `path.resolve`, which resolves
  straight *through* symlinks, so the sandbox only stopped lexical `../`
  traversal. Containment is now verified twice — lexically and again against
  `fs.realpathSync`. Found by the new workspace tests.

### Testing

- `test/workspace.test.ts` (34 tests) covers the surfaces the desktop UI is
  built on and previously had none: Explorer listing/reading/find, the sandbox
  (traversal, absolute paths, symlink escape, unauthenticated access), and the
  terminal end-to-end (streams output, exit codes, no sentinel leakage, `cd`
  and variables persisting, terminal isolation, and Ctrl+C giving exit 130
  while the shell survives).
- `test/desktop-app.test.ts` covers the Electron bootstrap, which had claimed to
  be unit-tested without being it: the build-rev fingerprint (including that a
  UI-only rebuild moves it), the stale-daemon decision (and that an
  un-fingerprintable daemon is never killed), and the pairing handshake —
  against a fake daemon, so no test can spawn or kill a real one. The
  rev-mirrors-the-daemon check imports the built daemon's own `BUILD_REV`
  rather than re-deriving it, so the two can't drift in agreement.
- **Two tests couldn't fail**, which is worse than not having them. The
  interrupt test passed in pty mode with `PtySession.interrupt()` gutted: a pty
  echoes what you type, so it matched `/alive/` on the echo of `echo alive`
  while `sleep 30` still held the shell. And `LOOM_EXPECT_PTY` was referenced
  once, set nowhere, and inverted — no value of it could fail the pty suite
  when node-pty was absent, so a failed build (it's optional, and has no Linux
  prebuild) would have downgraded every pty test to a no-op with CI green.
  `LOOM_EXPECT_PTY=1` now asserts the backend and CI sets it; that run confirms
  the runner really does build node-pty.
- `test/tasks.test.ts` locks gh's failure classification against the strings gh
  actually prints, and `test/docs.test.ts` checks the docs only import things
  that resolve. Every new test above was checked by breaking the code and
  watching it go red.
- CI now typechecks `app/`, which nothing was compiling.
- Suite: 96 → 179.

### Accessibility

- Every icon-only control now carries an `aria-label`, mirrored from its
  tooltip by an observer so string-rendered UI can't miss one. Verified: 17
  icon-only controls on desktop, 6 on mobile, none unnamed.

### Design — quiet graphite (2026-07-16)

- Every surface redesigned on one system adapted from
  [Orca](https://github.com/stablyai/orca) (MIT): neutral monochrome tokens,
  1px hairlines, three elevation tiers with a glass floating layer, and color
  reserved for state — thread cyan (live), shuttle magenta (baton), selvage
  edges per agent. Spec in `docs/design-system.md`.
- Web app: light + dark themes with a persisted in-app toggle, Geist variable
  type served by the daemon at `/app/fonts/geist.woff2` (SIL OFL 1.1, embedded
  — no CDN), SVG icon set replacing emoji, Orca button/input/card/chip
  variants, sleek scrollbars, and a readable centered thread column.
- Desktop web shell (≥900px) is the full Orca workspace: project groups with
  nested agent rows in the sidebar (status dots, baton badge, click-to-target),
  a tab strip over the pane (Thread | Changes | Brain | Routes), per-file diff
  cards with add/delete washes, a Source-control right rail (≥1200px) whose
  file rows jump to their diff, and a status bar (websocket liveness, host,
  baton, working count, total spend).
- Desktop shell: Orca window chrome — canvas-colored background, macOS
  traffic lights centered in the app's own top strip, 600×400 minimums,
  restyled failure page.
- Phone app: graphite surfaces, near-white primary CTA, accessory-key agent
  chips, session top bar + neutral-underline tabs, command-dock composer with
  an arming send button, diff washes, numbered pairing steps.
- Desktop chrome tightened to Orca's: tabs live in the 40px top strip beside
  the project context; the sidebar gains a Search row (filters projects and
  agents), an add-project action, and a bottom utility rail.
- Split workspace: the Changes pane docks beside the Thread (persisted
  toggle, default on ≥1280px) under a project/branch breadcrumb; diff cards
  gain old/new line-number gutters; `turn_diff` events render as expandable
  terminal-style `Update(n files)` cards; the thread tops with an agent
  header block (monogram, role, baton, project dir); sidebar projects wear
  hash-hued repo glyphs and the status bar a real spend meter. `BUILD_REV`
  now also hashes the served app so UI-only rebuilds bump the rev.
- Right rail is a 4-view panel (Explorer / Search / Source Control / Tasks)
  with a top icon switcher, open by default on the Explorer. Explorer is a
  lazy project file tree (folders expand on click; files open in the dock —
  changed files as a diff, others as a read-only preview). Search finds files
  by name; Source Control lists the branch + changed files; Tasks holds a
  per-project New-task button and the agent roster. Backed by new sandboxed
  daemon endpoints: `GET /files`, `/file` (400KB cap), `/find` (200 results).
- The Changes/diff view is no longer an always-on split — it's a dock to the
  right of the chat that opens only when you click a change (an `Update(…)`
  card in the thread, or a file in Explorer / Search / Source Control) and
  closes with an X. The rail itself collapses from the tab strip (PanelRight).
- Real terminals: each tab owns a long-lived shell in the project directory
  (`POST /term/open|input|signal|close`, streamed over the project
  WebSocket), so `cd` and exported vars persist between commands. A sentinel
  printed after each command carries the exit code and cwd — the daemon
  strips it from the stream, so the prompt tracks the live directory and
  non-zero exits surface. Ctrl+C signals the shell's process group and the
  shell survives via a no-op INT trap, giving real `^C → exit 130 → prompt`
  behaviour. Includes ANSI colour rendering, ArrowUp/Down history, Ctrl+L,
  click-to-focus, multiple tabs, drag-resize, and a Ctrl+backtick toggle.
- Every column is drag-resizable with persisted widths and double-click to
  reset — sidebar, diff dock, and right rail, each clamped so the chat can't
  be squeezed out.
- New Task flow (Orca's Create Worktree): a sidebar action, the Tasks rail
  view, and the `n` shortcut open a modal to pick a project, a task, and
  **one ADE or several** — one agent messages it directly; several run it as
  a pipeline hop to hop (e.g. claude → codex).
- Phone home rebuilt to the Orca mobile layout: Welcome-back hero, stat
  tiles (Projects / Agents / Spend), a Daemon card, a Resume card, hue-glyph
  project cards, and quick-action pills.
- Fixed: the desktop web shell now renders the hash-addressed project on
  first load; live websocket frames buffer until history hydrates (an early
  event could previously wipe the rendered backlog).
- Fixed: the desktop shell could open yesterday's UI. `BUILD_REV` is now a
  content hash (mtimes skew across runtimes on exFAT), the shell restarts a
  stale daemon before loading, spawns the daemon under a real Node runtime
  (Electron's bundled Node predates `node:sqlite`, silently degrading the
  event store), and `/app` is served `Cache-Control: no-store`.

## [0.1.0] — 2026-07-15

### Core engine

- Scaffold TypeScript project with verified integration notes.
- Event log (SQLite + JSONL), agent registry, baton, projections, suggestions, and notify subsystem.
- Shared claude-cli helper and LLM-synthesized projections (opt-in, template fallback).
- Echo, claude-code, and opencode adapters with antigravity bridge and factory.
- Auto-capture `Decision:` lines into shared memory; handoff events snapshot outgoing tree state.
- Cost telemetry — per-agent ledger rehydrated from the log, route cost attribution, `loom costs`, $ on board/TUI/app.
- Adapter SDK guide, README, MIT license, and architecture design spec.

### Routing

- Multi-hop route engine — role/id pipelines, pause-on-question, auto-resume, abort, timeouts, bridge refresh every hop.
- Dynamic mode — LLM router picks each hop (claude headless, rules fallback), hop budget, reasons in `route_step`; `loom route auto --router --max-hops`.
- Per-step instructions in named routes (`{step, instruction}`); rich pipeline docs and LLM projections.
- `loom route` / `loom routes` CLI — live follow, `--status`, `--abort`, `--detach`, route events in chat and board.
- Route picker sheet on the phone app — auto/named/custom dropdown, start+abort, hop reasons in banner.
- Routing guide covering pipelines, pause/resume, and precedence rules.

### Surfaces (TUI / CLI / phone app)

- Full-screen TUI as the default command — tab-based agent switching, slash commands, live stream, route progress, in-TUI QR pairing.
- Ctrl+P command palette — fuzzy filter over shifts/routes/commands, template insertion, arrow+enter.
- Complete CLI command set — `init`, `up`/`down`, chat REPL, handoff confirm, pair QR, board, log follow.
- `loom doctor` — environment, daemon, and project diagnostics with actionable fixes.
- Phone web app served at `/app` — QR deep-link pairing, board, live thread over WebSocket, agent chips with shift-on-send, route banner, interrupt, install-to-home-screen manifest.
- Form-submit composer for mobile keyboards; phone-over-Tailscale walkthrough.

### Security & operations

- Multi-project daemon with REST + WebSocket server, bearer auth, QR pairing tokens, and tailnet binding.
- Paired-device management — `loom clients`, admin-only revoke, immediate 401 for revoked tokens.
- Read-modify-write daemon config on claim/revoke so PID/host/port survive pairing.
- Stale-build auto-restart via health endpoint; `loom up --restart`; pair refuses unreachable localhost QR with exact fix steps.
- Hot-reload edited `.loom/config.json` when project is quiet.
- Auto-clear ghost baton holders after agent removal.
- Sanitize inherited Claude-session env vars (`CLAUDECODE`, `CLAUDE_CODE_*`, `ANTHROPIC_BASE_URL`) when spawning agent CLIs.

### Testing & CI

- Unit + end-to-end suite (76 tests) covering eventlog, baton, projection, suggestions, auth, costs, and daemon e2e.
- Routing e2e tests — completion, role/named resolution, pause-on-question + auto-resume, abort, manual-handoff cancel, 409 double-start.
- GitHub Actions CI (Node 22 and 24, build + test).
- OpenCode adapter hardening from dogfooding Loom on itself — poll-based turn completion, error surfacing, model validation, orphan serve reaping.

[Unreleased]: https://github.com/nickthelegend/loom/compare/v2.2.0...HEAD
[2.2.0]: https://github.com/nickthelegend/loom/compare/v2.1.0...v2.2.0
[2.1.0]: https://github.com/nickthelegend/loom/compare/v2.0.0...v2.1.0
