# Notes app

The Palladian web app: React, a ProseMirror editor, an IndexedDB cache and the sync client. Its current state and known faults are in `wiki/Status.md`.

The supported surfaces follow Deltos's layout, typography, and theme tokens with Palladian branding. Settings → Appearance offers four palettes, four type families, and light/dark/system mode. Appearance is restored before first paint without an authentication request; opening Settings preserves the current draft editor.

From the repository root, install with the pinned host Node/pnpm baseline, then:

```sh
pnpm install --frozen-lockfile
pnpm --filter @palladian/notes dev
```

Open `http://localhost:5178/?fixture=seed&session=stall` to seed disposable notes and hold authentication pending. Reload with `?fixture=1&session=stall` to use the existing cache without reseeding. Other development fixture states are `transient`, `expired`, `ready`, and `revoked`. The fixture harness is absent from production builds.

For real sign-in, give the app the two public addresses of a development deployment of `apps/notes-backend`. The ones the test scripts accept are listed in `scripts/dev-target.mjs`.

```sh
VITE_NOTES_AUTH_SITE_URL=https://<deployment>.convex.site \
VITE_NOTES_CONVEX_URL=https://<deployment>.convex.cloud \
pnpm --filter @palladian/notes dev
```

A build without those addresses retains cached viewing and local drafts but cannot connect an account. Do not point a proof at production or real data.

Attachments (plan 08 B3) load and upload through the Worker's `/files` routes. The dev server proxies `/files` to `NOTES_FILES_ORIGIN` (default `http://localhost:8787`), where `wrangler dev` runs as the [Worker README](../notes-edge/README.md) describes. `scripts/attachments-e2e.mjs` starts its own Worker on that origin; see its header for the environment it needs.

The app icon is a serliana (Palladian window) whose arched centre light is a note. Its sources are `icons/app-icon.svg`, `icons/app-icon-maskable.svg` and the favicon `public/icon.svg`. After editing one, run `node apps/notes/scripts/icons.mjs` to re-render the committed PNGs and `favicon.ico` in `public/`. The service worker does not precache icons.

Checks:

```sh
pnpm --filter @palladian/notes typecheck
pnpm --filter @palladian/notes test
pnpm --filter @palladian/notes test:browser
pnpm --filter @palladian/notes test:offline
```

The offline test builds production assets and uses a real service worker, browser IndexedDB and fully disabled networking. Its synthetic cache sizes are one and 2,000 small notes. The browser tests run in Chromium and in WebKit on Linux. Neither is a physical iPhone.

Earlier implementation reports and reviews are in `wiki/archive/palladian/reviews/`.
