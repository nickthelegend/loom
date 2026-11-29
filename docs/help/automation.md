---
order: 8
summary: Start routine work from a schedule or an event.
keywords: trigger, schedule, webhook, automation, quiet hours, pause
---
# Automation and triggers

[Open Triggers](loom:triggers) in a project. Give each trigger a clear prompt and an agent, then inspect its first chat and run history.

Triggers can respond to a schedule, webhook, file change, project event, branch change or watched URL. Choose the event that matches the work; narrow file patterns and event conditions to avoid repeated unnecessary turns.

`loom examples install daily-review` installs a disabled daily schedule. Review the prompt and agent before enabling it. Use Run now to check its behaviour.

Set quiet hours to keep scheduled work out of your rest time. Use `loom triggers:pause` to pause all automation and `loom triggers:resume` when you are ready. Pausing keeps the trigger settings and history.

Keep webhook secrets with trusted callers. Never paste them into shared chats. Disable a trigger when it is no longer useful.
