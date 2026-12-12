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

## Editor changes for Cutroom
- `app/editor/[project_id]/page.tsx`: the right panel is Cutroom's `RightPanel` (Ask | Properties tabs; upstream's
  Properties panel unchanged inside it) and may grow to 55%; removed the "OpenCut Beta" onboarding modal; the
  degraded-renderer banner text says Cutroom.
- `app/editor/[project_id]/page.tsx` + `panels/layout.ts`: the Ask/Properties panel runs the full height on the right (34%);
  assets (30%) and preview (70%) share the left column above the timeline (60/40). `editor/panel-store.ts` persists under a
  new key, `cutroom-panel-sizes`, since the percentages mean something else now.
- `core/managers/save-manager.ts`: no save at all while paused (a preview is on the timeline), including `flush()` from
  `prepareExit`; `resume()` saves what is pending.
- `components/editor/panels/assets/assets-panel-store.tsx`, `index.tsx`: a "Tools" tab (saved tools).
- `components/editor/editor-header.tsx`: Cutroom mark instead of the OpenCut logo, "Cutroom · built on OpenCut
  (MIT)" credit, the Discord link replaced by the OpenCut repo link.
- `app/projects/page.tsx`: first visit with no projects creates and opens the sample project; "Open the sample"
  button; "Cutroom" breadcrumb; footer credit "Built on OpenCut (MIT)".
- `preview/components/index.tsx`: mounts `cutroom/fallback-preview.tsx` inside the canvas box. When the browser has
  no WebGPU adapter, upstream's compositor draws nothing (and `renderer.isDegraded` stays false), so the fallback
  plays the main-track clip under the playhead in a `<video>`.
- `timeline/components/index.tsx`: when media first lands on an empty timeline, zoom so the whole timeline fits (once).
- `timeline/bookmarks/components/bookmarks.tsx`: the ruler row was a `<button>` containing the bookmark `<button>`s
  (invalid HTML, React logged it every render once chapter markers existed); it is a `<div role="group">` now.

## How previews work
`previewElements` can only patch existing elements, and an edit like tighten adds and removes elements. So a preview
session snapshots the scenes and project settings, pauses autosave and writes the preview plan with
`timeline.updateTracks` (plus `setActiveProject` for the canvas size of a vertical teaser and scene bookmarks for
chapters). Apply pushes one `CutroomEditCommand(before, after)` through `command.push`, so Ctrl+Z restores the
snapshot; Discard restores it directly. This is the same idea as upstream's `TracksSnapshotCommand`.

## Lint
Cutroom's own files pass `eslint`. For `src/cutroom/**` three upstream style rules are off
(`opencut/prefer-object-params`, `@typescript-eslint/no-unsafe-type-assertion`, `no-explicit-any`): the renderers
take untyped props written by the model, and the pure helpers use positional params like the OpenUI APIs.
Upstream has about 100 pre-existing lint errors in files Cutroom does not touch; they were left alone.

## Blocked / not done
- Deploy (Amplify app, DNS) is not done here by design: no AWS commands were run.
- Root `docker-compose.yml` (Postgres) and `wrangler.jsonc` (Cloudflare) were removed with the backend.

## Compositor texture cache (upstream bug fix)
- `services/renderer/compositor/wasm-compositor.ts`: external textures were skipped when the source object was the
  same as last time. Video frames come from mediabunny's `CanvasSink` pool, which redraws the same canvases, so after
  a seek the preview (and snapshots) kept a stale frame. Canvas sources are now always re-uploaded; images and
  bitmaps stay cached. Found once the preview was checked with real WebGPU (Chrome with Vulkan enabled on Linux).

## NASA sample (replaces the generated voiceover)
- Footage: NASA/Goddard SVS 12347 (public domain). `apps/web/scripts/make-sample.sh` cuts it over HTTP, starts after
  the 2 s title slate and covers each 2 s question card with a freeze of the speaker's previous frame (otherwise a
  tightened cut flashes 0.1 s of card at every join).
- Transcript: `precompute-transcript.ts --gap 0.6 --words --sentences` (new `--sentences` flag: split at every sentence
  end, since the speaker barely pauses between sentences). whisper-small looped once (one segment repeated the previous
  40 s of text with collapsed word times); that segment was rebuilt from its last, correctly timed words. Proper nouns
  were corrected by hand: Bennu, OSIRIS-REx, molecular cloud, protosolar nebula, planetesimals, Haltigin.
- `model.ts` `findTakes`: sentences without a real pause (< 0.9 s) form one block, so a take is a whole answer; blocks
  also match when their first 12 words share a run of 5 (a short and a long version of one answer). Checked against
  four NASA interview transcripts: no false groups.
- `detectSilences`: noise floor from the 5th percentile instead of the 10th.
- `chapters.suggest`: no extra "Intro" chapter when the first pick starts within 5 s.
- `SAMPLE_FLAG` is `cutroom.sample.v2`, so the new sample is created on a first visit; an old v1 sample project
  stays as a normal project.
