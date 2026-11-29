---
order: 1
summary: Try a demo, send a request and inspect the result.
keywords: demo, examples, first run, setup
---
# Getting started

Loom coordinates coding agents on your computer. Start without an account or provider key:

1. [Open the demo project](loom:demo), or run `loom try --no-open`.
2. Ask a Demo agent to “Add dark mode”. Its edits are real; token costs and test output are simulated.
3. Inspect the diff. Run `npm test` in the demo folder to verify it yourself.
4. Try a feature tour in Help. In a terminal, `loom tutorial` teaches sending, steering, fleets and memory; `loom tutorial --resume` continues saved progress.

For your own work, [create a project](loom:new-project) or run `loom init` inside its folder. [Open Setup](loom:settings:setup) to connect an agent. Send a small request with a clear way to check the result.

Help's Examples section offers a plan–implement–verify recipe, an offline fleet, a disabled daily review trigger and a saved prompt. `loom examples` lists them; `loom examples install small-change` installs the recipe. Installing preserves existing examples and does not start work. Use the Open link to inspect an installed example.

Read these guides offline with `loom guide getting-started`. Use `loom whatsnew` for release highlights.
