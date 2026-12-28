# Palladian: agent rules

The lab's global rules apply. This file holds only what is specific to this project.

**Start with `wiki/Home.md`**, then `wiki/Status.md` and `wiki/Plan.md`. Decisions are in `wiki/Decisions.md`, newest first in force. Anything under `wiki/archive/` is history and never an instruction.

## What this is

A notes app in production at `notes.parabolic.studio`, holding real notes. Convex Cloud is the backend, Cloudflare serves the app, files and MCP. The look and feel to match is Deltos, the owner's earlier notes app.

Work only in `apps/notes`, `apps/notes-backend`, `apps/notes-edge` and `packages/notes-core`. The other folders are a shelved platform waiting to be removed.

## Always

- Cached notes show before sign-in or the network finishes.
- A network failure never signs anyone out and never loses typing.
- The server checks access on every call. People and agents go through the same functions.
- Page code written by an agent runs only in the locked frame described in `wiki/Spec-HTML-Apps.md`, never in the app itself.
- Never print or commit credentials, session tokens, signed file addresses or note text from production.
- Use generated Convex types and supported library APIs. No sign-in bypasses, no broad `any`, no weakened tests.

## Production

- Convex production and Worker deploys are authorized as needed. DNS changes, purchases and imports of real data each need the owner's yes.
- `npx convex deploy` always goes to production. For development use `npx convex dev --once`.
- Read `wiki/Ops-Deploy.md` before a deploy.
- An installed app can stay on an old build for weeks. Ship support for a new block type one release before anyone can create it.

## Reviews

- Independent review for sign-in, permissions, sync and the app frame. Nothing else needs one.
- Three rounds at most. Then change the feature or ask the owner.
- A finding says what a person does in normal use and what they lose. Close the rest without a fix.
- Say which checks used fakes, real services, a browser or a real phone. A check nobody ran is pending.

## Stack notes

- pnpm, TypeScript 7 and Prettier here, not the lab's Bun and Biome defaults.
- `patches/` holds local fixes to three auth libraries. Upgrading one means redoing its patch.
- One worker at a time in `cache.ts`, `live.ts`, `channel.ts` and `session.ts` under `apps/notes/src`.

Last verified: 2026-12-27
