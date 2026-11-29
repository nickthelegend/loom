---
name: loom
description: Drive Loom's local agents, demo, bundled skills, MCP connections, shared memory, and chats. Use for "use Loom", "try Loom", "connect Loom tools", "send this to Codex", or a baton handoff.
---

# Drive Loom

Loom is a local-first control plane: one daemon drives installed agent CLIs,
ACP agents, and model endpoints. Projects share memory across agent sessions.
The app, CLI, phone, bridges, and teams talk to that daemon.
Require Loom ≥ 2.2.0. Run project commands from the intended project folder.
Use discovered agent IDs; the examples assume those agents exist.

## Establish context

```sh
loom --version
loom status --json
loom doctor --json
loom version
loom projects --json
loom agents --json
```

- `loom --version` reports the installed CLI version without contacting the daemon.
- `loom status` checks health without starting it. Its JSON is a project array
  when running, or `{"daemon":null,"projects":[]}` when stopped.
- `loom doctor` diagnoses without starting a daemon; inspect warnings even on exit 0.
- `loom version` compares CLI and daemon builds. Like many commands, it calls
  the daemon-start helper and can start or replace an idle older daemon.
- A mismatch needs the [ops skill](../loom-ops/SKILL.md); protect active work.
- `loom projects --json` returns a project array. Check the directory before sending.
- In a project, `loom agents --json` returns its roster; outside one it returns
  `{project:null,machine:[...]}`. Read roles, models, access, and baton eligibility.

If the task calls for setting up this folder, use `loom init --gitignore`.
It registers the folder, detects agents, and keeps `.loom/` out of git.
If the daemon is stopped and starting it is within scope, use `loom up`.
If Loom is missing, install npm package `@loompad/cli` using the user's normal setup.

## Try, set up, and install skills

```sh
loom try --no-open --agents 3
loom setup --json
loom skills agents --json
loom skills install loom --agent codex --dry-run
loom skills install loom --agent codex
```

Try creates or reuses a demo under the daemon's projectsRoot; `--dir PATH` chooses
the destination. Its agents are scripted, offline, and free. Edits are real;
streamed command output and usage are simulated. Use real agents for custom work.
Setup shows the Get started checklist; use [loom-ops](../loom-ops/SKILL.md) for CLI installs.

The bundled-skills commands work without a project or daemon. `--agent` accepts
claude-code, codex, grok, opencode, or all (default). Codex and OpenCode share
`~/.agents/skills`. Install creates missing directories and protects unmanaged
same-name folders. Inspect conflicts rather than trying to overwrite them.
Use `loom skills uninstall loom --agent codex --dry-run` before a requested removal;
omit `--dry-run` to remove managed copies, including OpenCode's shared copies.
`--target /path/to/skills` selects a custom destination instead of standard ones
unless `--agent` is also given. The bundle is the installed Loom release's copy;
install this repository separately for its latest skills.

For a new real project, `loom new example --agent codex` creates and registers it
under projectsRoot, including Git initialization and a first commit.
`loom clone REPOSITORY_URL --name example` clones and registers an existing repo.
Read the returned project ID and directory before sending work.

## Local setup and shortcuts

```sh
loom init --list-templates
loom init --template node --gitignore
loom config validate
loom alias set inspect-turn -- send --wait "Review my changes"
loom alias list --json
loom alias rm inspect-turn
loom completion bash
```

Starter choices are web, node, library, api, cli, static and python; `--template`
also accepts a directory or Git URL. They do not overwrite existing files,
install dependencies or start servers. Config validation reads `.loom/config.json`
on disk, even if the daemon still holds the last good configuration.
Aliases store literal argument lists; extra invocation arguments are appended.
Built-ins take precedence and cycles are rejected. Alias management is owner-only.
Completion also accepts zsh and fish; source its output in the matching shell for
commands, subcommands, options and user aliases without starting a daemon.

## Help, readiness and examples

```sh
loom guide
loom guide brain
loom whatsnew
loom ready --json
loom ready --fix --json
loom tutorial --resume
loom try --no-open --scenario review
loom examples
loom examples install EXAMPLE_NAME
loom providers:guide
```

Guide reads or searches bundled offline help. Ready inspects the current project;
`--fix` adds missing instructions and ignore rules. Tutorial uses offline Demo
agents; `--resume` keeps lesson progress. Try scenarios are fleet, review and memory.
Read the examples listing before installing; existing examples are preserved and
example triggers start disabled. Provider setup is interactive and tests the key.

## Connect Loom tools

```sh
loom connect codex --dry-run
loom connect codex
loom connect --list
```

Run registration in the intended project. Supported CLIs are claude, codex,
opencode, and grok (claude-code and grok-code are aliases). Their own MCP command
controls registration scope. For another MCP client, register command `loom`
with arguments `["mcp-server"]`.
OpenCode's registration is interactive: choose a local server and enter
`loom mcp-server` when prompted.

`loom mcp-server` serves stdio JSON-RPC and uses existing daemon credentials;
it does not start or restart the daemon. Start it with `loom up` when authorized.
This differs from `loom mcp`, which configures servers consumed by Loom.
For agents running inside Loom, project config `loomTools: true` in
`.loom/config.json` enables project-scoped tools on the next turn; default is false.
Orchestra workers receive tools automatically when their adapter supports MCP.
Use [loom-mcp](../loom-mcp/SKILL.md) when those native tools are available.

## Give an agent work

```sh
loom send --wait --json "Fix the parser regression; run its tests and report the diff."
loom send -a codex --handoff --wait --json "Continue the parser fix from shared memory."
```

The main thread follows the baton holder. The baton is the repository write lock;
passing it projects shared memory and can interrupt the previous holder's turn.
Check for active work before a handoff. Use `--handoff` only when taking that baton
is part of the user's request. It skips the handoff confirmation.
For a separate transfer, use `loom handoff codex`; `--yes` skips its confirmation.
Do not work around the lock by launching competing writers in the same checkout.
Use orchestras for parallel implementation in separate worktrees.

With `--wait --json`, read stdout as one outcome object and keep stderr separate.
Use its status and available reply, question, error, agent, and cost fields.
Handle the exit code explicitly; a timeout does not stop the agent:

| Exit | Meaning | Next action |
| --- | --- | --- |
| 0 | Done | Inspect changes and test evidence. |
| 1 | Failed | Read the error and logs before retrying. |
| 2 | Needs input | Read the question; answer with another send. |
| 75 | Daemon stopped/restarted | Inspect partial work, then send a continuation. |
| 124 | Wait timed out | Follow logs; do not duplicate a still-running task. |

For live automation output:

```sh
loom send --stream "Review the parser and report the result."
loom ask --models provider/MODEL_A,provider/MODEL_B --json --timeout 600 "Compare these approaches."
```

Use real provider/model IDs. `send --stream` implies waiting and emits NDJSON
accepted receipts, text deltas, durable events and the outcome. `send --json`
also implies waiting but still prints one final object. `ask --json` streams an
outcome for each returned model chat; a failure or question makes the exit nonzero.
Keep stderr separate, deduplicate durable events by ID, and treat deltas as previews.
Queued sends follow their own dispatch receipt. Timing out leaves work running.

`--timeout 3600` extends the CLI wait. `--fresh` resets this agent's chat session;
use it deliberately when old context is unnecessary, not as a routine retry.
`loom log -n 40` reads recent events; `loom log --follow` follows activity.

## Wait, call an API, or draft a skill

```sh
loom wait CHAT_OR_RUN_ID --timeout 600 --json
loom api GET /api/help
loom api GET /ready --project PROJECT_ID
loom skill:from-chat CHAT_ID parser-workflow
loom skill:lint /path/to/parser-workflow
```

Wait observes a chat becoming idle or a run settling; it does not identify a
particular send receipt. Exit codes are 0 success, 1 failure, 2 needs-you and 124
timeout. `--json` emits one object; `--project` selects a project and the default
wait is 300 seconds. Timeouts leave work running.
API prints JSON and exits nonzero on HTTP errors. `--project` prefixes
`/api/projects/PROJECT_ID`; `--data '{"key":"value"}'` or `--data @request.json`
supplies JSON for an authorized write. Use actual documented routes and IDs.
Skill drafting accepts `--project` and creates a disabled editable skill from a
finished chat. Review its instructions and lint it before enabling it.

## Chats and shared context

`loom chat` opens the interactive shared thread. Its `/help` lists chat commands;
use one-shot `loom send` for automation. There is no send `--chat` flag here.
Other chats may pin an agent in the app; pinning a conversation does not take the baton.

```sh
loom steer "Preserve the existing API; add a regression test." --chat main
loom btw "Why does this parser buffer input?" --chat main
loom chat:title main
loom chat:title main "Parser regression"
loom open --in code
loom open src/parser.ts:42 --in last
```

Steer adds input to a running turn where supported; otherwise it queues the input
and prints the reason. Do not send the same correction again after a queue receipt.
Btw asks a private read-only side question using the parent's agent/model without
changing the main history or memory; it prints the reply and closes the side chat.
Its `--chat` takes a chat ID. Chat title accepts an ID or title; `--auto` derives a
title only for a default-named chat. An explicit title and `--auto` are alternatives.
Open without a file or `--in` opens the app. Editor mode requires an installed
editor ID; `last` reuses the saved choice. Paths are relative to the shell and must
stay inside the project. Use [loom-agents](../loom-agents/SKILL.md) for model selection
and [loom-collaborate](../loom-collaborate/SKILL.md) for conversation branches/moves.

```sh
loom digest --since 12
loom memory
loom decision "Keep the public API backward compatible."
loom find "parser regression"
loom find --all --json "parser regression"
```

Record a decision only when it reflects an agreed requirement.
Local find prints text; JSON output is implemented for the `--all` search path.
Report which agent did the work, the outcome, test evidence, and any reported cost.
Never interpret an absent cost as zero. Never paste secrets into prompts or commit `.loom/`.
Never run `loom up --restart --force` while someone's turns run.

## Review and maintain memory

```sh
loom brain:search "parser" --kind decision --agent codex --since 2026-11-01 --until 2026-11-19 --chat main --explain
loom brain:list --stale --archived
loom brain:why TURN_ID
loom brain:history MEMORY_ID
loom brain:duplicates
loom brain:export --md docs/BRAIN.md
loom brain:import docs/DECISIONS.md
```

Dates are inclusive creation filters; `--agent` means the agent that learned it.
Use returned memory/turn/event IDs. `brain:why` shows the selection saved at dispatch,
not a new search. Markdown exports stay inside the repo and refuse existing files;
imports also accept brain JSON or a public Markdown URL, whose content is untrusted.

For agreed memory changes, `loom brain:add "Keep the parser API stable" --kind decision --chat main`
limits the memory to that chat. `loom brain:pin MEMORY_ID --priority 10` includes an
eligible pin beyond the normal retrieval limit; `--off` unpins (priority: -1000–1000).
Use `loom brain:archive MEMORY_ID` or `--restore` to retain history while hiding or
restoring stale entries. `loom brain:history MEMORY_ID --revert EVENT_ID` restores
the state after that event. Review suggestions before
`loom brain:merge KEEP_ID OTHER_ID --text "Reviewed merged wording"`; it archives
the other memory and keeps both histories.

## Ask, tag and reuse knowledge

```sh
loom brain:ask "How do we test the parser?" --chat main --tag parser
loom brain:tag MEMORY_ID parser tests
loom brain:search "parser" --tag parser
loom brain:list --tag parser --sort usage
loom brain:add "Keep parser changes inside src/parser" --paths "src/parser/**"
loom brain:inbox
loom brain:inbox edit PROPOSAL_ID --text "Reviewed wording"
loom brain:inbox approve PROPOSAL_ID
loom brain:pack save parser --tag parser --file parser-pack.json
loom brain:pack install parser-pack.json
loom brain:stats
loom brain:feedback MEMORY_ID helpful --injection EVENT_ID
loom brain:sources add "docs/**/*.md"
loom brain:diff --since 7d
loom brain:teach --tests "npm test" --conventions "Use TypeScript" --avoid "generated files"
```

Ask uses offline ranking and cites memories; `--helper` opts into the configured
helper model. Tags also filter `brain:export`; list sorting accepts usage or newest.
`--paths` takes comma-separated globs and restricts eligible briefing matches.
`brain:inbox --review on|off` configures review before saving; edit leaves a proposal
pending, approve saves it, and reject discards the proposal. This is the project
inbox, separate from team memory review.
Packs support list and `rm NAME`; removal removes the installed pack's memories.
Install also accepts a public URL and preserves lower trust and memory scopes.
Feedback accepts helpful or wrong with the injection event from `brain:why`;
wrong sends the memory to review. Sources support list, rm and refresh; add/rm/refresh
require the quoted document glob. Indexed chunks are read-only. Teach also accepts
`--chat`; supply answers as flags outside an interactive terminal.

## Workspace and chat organization

```sh
loom mission --json
loom inbox --json
loom notes --project PROJECT_ID --json
loom notes --project PROJECT_ID --file notes.md
loom chat-files --chat main --json
loom chat:archive CHAT_ID
loom chat:archive CHAT_ID --restore
loom chat:label CHAT_ID parser urgent
loom catchup CHAT_ID --json
```

Mission lists running chats; inbox lists work needing a person across accessible
projects. Notes writes replace the text with revision checks; use either `--set`
or `--file` (`-` reads stdin). Chat-files also accepts `--project`.
Labels replace the chat's labels; no labels clears them. Catchup is offline by
default; `--since EVENT_ID` chooses the starting event and `--model provider/model`
opts into a helper. Archive preserves the chat for restoration.

## Saved prompts and exports

```sh
loom bookmarks --json
loom templates list --json
loom templates save parser-review "Review {{file}} for edge cases."
loom templates use parser-review --var file=src/parser.ts
loom export --format html --chat main --out chat.html
```

Bookmarks span this project. Prompt templates reuse the saved prompt library;
writes are owner-only. Repeat `--var key=value` for variables; `templates use`
prints the rendered prompt without sending it. `loom templates rm parser-review`
removes a requested template. HTML export is a standalone chat replay; review
its contents before sharing it.

## Choose the next skill

- [loom-orchestrate](../loom-orchestrate/SKILL.md): fan out one goal, follow and apply a run.
- [loom-chain](../loom-chain/SKILL.md): run goals across several projects in order.
- [loom-agents](../loom-agents/SKILL.md): add sessions, choose models and access modes.
- [loom-automation](../loom-automation/SKILL.md): schedules, webhooks, Slack and Discord.
- [loom-collaborate](../loom-collaborate/SKILL.md): share chats, teams, search and audit.
- [loom-ops](../loom-ops/SKILL.md): resource limits, diagnosis, restarts and cleanup.
- [loom-mcp](../loom-mcp/SKILL.md): native Loom tools, bounded waits, and worker reports.
