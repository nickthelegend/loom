---
order: 11
summary: Create a new project from bundled files, a folder or Git.
keywords: starter, scaffold, templates, new project
---
# Project starters

[New project](loom:new-project) offers bundled project starters. Choose a Starter that matches what you want to build.

Use `loom init --list-starters` to list them. In an empty destination directory, run `loom init --starter api`. A folder path or Git URL can also supply a starter. The older `--template` and `--list-templates` flags remain supported.

External starters are copied without Git history, Loom state, dependencies or environment files. Existing files are never overwritten. Inspect the files before installing dependencies or running them. Git authentication uses your existing setup.

For prompt templates: `loom templates`. Prompt templates are reusable messages, not project files.
