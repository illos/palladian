# Palladian

A fast notes app that people and agents share. Notes open from the device before the network answers, edits are live between everyone in a note, and agents work through MCP with their own identity and access.

| Path                  | What it is                                                             |
| --------------------- | ---------------------------------------------------------------------- |
| `apps/notes`          | Web app: React, ProseMirror editor, IndexedDB cache, sync client       |
| `apps/notes-backend`  | Convex backend: notes, step log, permissions, accounts                 |
| `apps/notes-edge`     | Cloudflare Worker: static app, MCP server, OAuth, files, account email |
| `packages/notes-core` | Document format, Markdown, agent edits                                 |

The app-hosting platform that used to share this repo was removed in December 2026. The tag `archive/palladian-wip-2026-09-26` keeps it.

## Develop

Node 24.18 or later and pnpm 11.5.3.

```sh
pnpm install --frozen-lockfile
pnpm --filter @palladian/notes dev
```

Open `http://localhost:5178/?fixture=seed&session=stall` for a copy with made-up notes and no backend. See [apps/notes](apps/notes/README.md) and [apps/notes-edge](apps/notes-edge/README.md) for the rest.

CI runs these on every pull request:

```sh
pnpm format:check
pnpm check:auth-patches
pnpm typecheck
pnpm test
pnpm build
pnpm test:browser
```

Use `pnpm --filter @palladian/notes test` and the like for one package.

Direction, plan, status, design and history live in the project wiki, not in this repo.
