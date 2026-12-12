# NOTES

Upstream files changed (OpenCut classic) and why. Everything Cutroom adds lives in `apps/web/src/cutroom/` unless listed here.

## Stripped (no backend services)
- Removed auth (better-auth), Postgres/drizzle, Upstash, Marble blog, Freesound sound search, feedback popover,
  changelog popups, BotID, Databuddy analytics and the marketing pages (landing, blog, roadmap, sponsors, brand,
  contributors, privacy, terms, rss, sitemap). Cloudflare/OpenNext/Docker deploy files removed (we target Amplify).
- `apps/web/src/env/web.ts`: schema reduced to `NODE_ENV` and `NEXT_PUBLIC_SITE_URL` (both defaulted).
- `apps/web/next.config.ts`: dropped the content-collections and BotID wrappers, `output: "standalone"` and browser
  source maps (bundle size).
- `apps/web/src/app/layout.tsx`: dropped BotID, react-scan, Databuddy and the changelog notification; dark theme default.
- `apps/web/src/app/page.tsx`: `/` redirects to `/projects`.
- `apps/web/src/app/robots.ts`, `site/brand.ts`, `app/metadata.ts`: rebranded to Cutroom.
- `components/editor/editor-header.tsx`: removed the feedback popover.
- `components/editor/panels/assets/*`: removed the Sounds (Freesound) tab. `sounds/types.ts` stays because the storage
  service still reads saved-sound records.
- `package.json` (root and web): removed the backend dependencies and db/deploy scripts; added `typecheck`.

## Upstream type errors fixed
The archived upstream did not typecheck (13 errors from a half-finished refactor). Fixed with the smallest change:
- `actions/keybinding.ts`: added the missing `isShortcutKey` guard.
- `actions/definitions.ts`: added the missing `isActionWithOptionalArgs` guard.
- `services/storage/migrations/runner.ts`, `v1-to-v2.ts`: `IndexedDBAdapter` takes an options object now.
- `stickers/providers/index.ts`: registry `register` takes an options object.
- Two upstream bun tests compared `MediaTime` with plain numbers.
