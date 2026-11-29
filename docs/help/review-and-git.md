---
order: 7
summary: Find waiting changes, inspect hunks and verify the result.
keywords: review, git, inbox, hunk, verify, split
---
# Review and Git

Home’s Review inbox collects changes waiting for review. `loom inbox` lists work needing your attention across projects. Follow each row's action. Its footer points to `loom review:inbox` for changes and `loom brain:inbox` for memory proposals.

[Open Source Control](loom:review) to inspect changed files and individual hunks. Use Keep hunk to stage a change, or Discard hunk to remove it; Undo last discard is available. In Review changes, choose Propose split commits to separate unrelated files. Inspect the proposed groups before applying them.

Choose Review to ask independent agents to inspect a diff, file or text without editing it. Compare their evidence, accept useful findings as shared decisions or reject them with a reason. Set Verify before commit to your test command and choose Run verification after fixing the findings.

Try `loom try --scenario review --no-open` for an offline review of a deliberately unsafe empty-list example. The finding is scripted, not an audit of your project. No source files are changed by that review.
