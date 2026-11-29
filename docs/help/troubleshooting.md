---
order: 9
summary: Find the cause and resume with a smaller, checkable task.
keywords: restart, failure, error, doctor, log, signed out
---
# When a turn fails

Read the failed turn's message before trying again. Check whether it needs an approval, a provider key, a budget increase or a missing tool. Retry a smaller request after fixing the cause.

Run `loom doctor` for environment and project checks. [Open Settings → Diagnostics](loom:settings:diagnostics) for connection problems. The daemon log in Loom's data folder, named daemon.log, can explain a startup failure; remove secrets before sharing any excerpt. `loom log` shows project events, not that daemon log.

If an agent is signed out, sign in through its own tool on the computer, then re-check [Setup](loom:settings:setup). For a model agent, test the saved provider key again.

Use `loom up --restart` when the daemon needs a restart and current turns have finished. If Loom Desktop runs it, quit and reopen Loom Desktop. Check the last response and diff before resuming interrupted work.
