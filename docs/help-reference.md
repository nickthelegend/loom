# Help integration reference

The user guides in `docs/help/` describe tasks. Integration and access details belong here.

- `GET /api/init-templates` lists project starters. `GET /api/templates` lists prompt templates; they are separate libraries.
- An owner is the computer's admin token or an unscoped paired device. A project-scoped device can use only its allowed projects. Share-live guests are limited to their shared chats.
- Recipes, fleets, saved prompts and provider configuration are machine-wide. Example installation requires an owner, including installation of the project-local trigger example; the project scope alone does not permit installation.
- `GET /api/help/examples` adds an `installed` boolean to each example. With `?project=<id>`, the trigger's state comes from that project only when it is visible to the caller. Other examples come from their existing stores.
- Release highlights come from `docs/whatsnew/<version>.json`, independent of CHANGELOG headings. Ship the JSON files in the package. Missing or invalid files return a release-notes link, never changelog bullets.
- Each release file contains four to six entries with `title`, a plain one-sentence `body`, `show.web`, `show.cli` and `guide`. The response retains `text` and `topic` for older clients; new clients use the feature action in `show` and offer `guide` separately.
