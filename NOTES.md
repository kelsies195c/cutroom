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

## Application round 2 (14 Dec, branch `app-v2`)
- **Tool dock.** `cutroom/ask-panel.tsx` now holds the Ask state in an `AskProvider` around the editor layout; the
  generated screen renders in `cutroom/tool-dock.tsx`, a resizable panel under the preview and over the timeline
  (`app/editor/[project_id]/page.tsx`, `autoSaveId="cutroom-left-column"`, sizes saved per layout with and without
  the dock). The right sidebar keeps the question box, suggestions, this session's history and Properties.
  `panels/layout.ts`: the sidebar defaults to 24% (was 34%); `editor/panel-store.ts` v3 resets older saved sizes.
- **Docked layout is generic.** `cutroom/dock-context.ts` sorts a Surface's blocks by what they contain: controls
  (stats, dials, switches, notes, buttons) stack in a 240–300 px column on the left; players, cards, lists and strips
  take the rest; strips, grids, sortable lists and tabs span the full width. The Surface's title and summary are
  portalled into the dock bar next to Apply / Discard / Save as tool. A SortableList runs left to right in the dock
  (a storyboard), players are 232 px monitors, a CardGrid fills the width. Nothing here knows about a task.
- **Decision:** closing the dock discards the preview (same as Discard), so a closed dock never leaves a hidden
  preview on the timeline.
- `components/editor/mobile-gate.tsx` (upstream): the small-screen notice names Cutroom and links the demo video; the
  "Roadmap" link went to a page removed earlier.
- `timeline/components/index.tsx`: the fit-to-view zoom also runs when the timeline length jumps by more than 1.8x
  (teaser preview, then discard); small edits keep the user's zoom.
- **edit.remove** (new tool, `tools.ts` + `model.ts` `spanToSource`, `complementOf`, `findFillers`): removal requests
  were answered with `edit.tighten`, which only cuts silences. Fillers: whisper usually drops "um" from the text but
  leaves the gap in the word timings, so a gap of 0.45 s or more between two words of one sentence counts as a
  hesitation (80 ms of room tone kept each side). On the sample there are 0 filler words and 5 hesitations.
- **Clips start made.** A find → clips screen starts with `$picked = ["all"]` (every moment is a clip, the app's
  "edit first" rule); `Pick` treats `["all"]` as all selected and turns it into the full list minus one on the first
  click; `edit.clips` waits for the search Query on the same screen (they run in parallel).
- **Guard:** `wiringProblems` flags a block that is defined but never shown and a Query listed in root (seen in the
  eval: a supercut screen that showed one line of text). Two prose replies in a row become a Note screen with the
  model's own words (`proseScreen`) instead of an error.
- Eval and upload scripts drive an installed Chrome over the DevTools protocol (no new dependencies). The bundled
  Playwright headless shell can't start its sandbox on this distro; an installed Chrome can, so the scripts use it.
- **Second sample, raw tape with retakes.** Searched Commons, NASA, Internet Archive and YouTube CC BY for a raw
  recording where one line is said several times under CC0 / public domain / CC BY. The best find is White House tape
  298 (weekly address, 9 April 2009; US government work, public domain). **Decision:** it is a second sample
  ("Raw takes sample", `public/sample-takes/`, `SAMPLES` in `cutroom/sample.ts`), not a replacement: the NASA
  interview stays the first-visit sample because every other surface (teaser, chapters, clips) is tuned on it and a
  political figure is a poor default face for a product. The welcome card on the NASA sample links to it.
- `findTakes` on a raw tape: blocks of continuous speech ran from one attempt into the next, so once any block holds
  a restart cue ("let's start over", "start over", "from the top") the takes are single lines; a short false start
  ("These are chain, start over.") joins the line it starts. A line broken off with a trailing dash is
  "incomplete", a line restarted mid-way ("These challenges -- these are…") counts a restart. On the tape: 4 takes,
  the clean third one is marked best (`__tests__/takes-sample.test.ts`). The NASA short/long pair is unchanged.
- **Uploads (Whisper in the browser).** Upstream handed the whole file to the transformers.js pipeline (30 s windows
  with a 5 s stride on each side, about 1.5x the audio decoded) and posted no progress, so the bar was an estimate
  that sat at 95% on long files. `services/transcription/worker.ts` now cuts the audio into windows of up to 30 s
  ending at the quietest 20 ms near the end (`quietWindows` in `transcription/audio.ts`), runs one pass per window
  and posts real progress; `cutroom/transcripts.ts` shows it with a time-left estimate. Numbers:
  `docs/evals/UPLOADS.md` (`apps/web/scripts/upload-check.mjs`). Gap: no license-clear ~5 min vertical phone clip
  with street noise was found; the three clips are vertical, 3–5 min, with room noise.
- `transcripts.ts` sets `window.__cutroomTranscribe` / `__cutroomTranscribed` so the upload check reads progress
  without scraping the UI.
- Eval (`apps/web/scripts/eval-requests.mjs`, `docs/evals/RESULTS.md`): 13/20 before the fixes (dev server; kept in
  `docs/evals/before-fixes.json`), 19/20 on `next start`; the fail (#12, "show me where the long pauses
  are, but don't cut anything yet") fed `$minGap` to the tool with no Slider for it. The guard now flags a tool
  input that no control changes, and the final run on `next start` is 20/20 (4 screens fixed by the one retry).
- Upload numbers (`docs/evals/UPLOADS.md`): Whisper 65.0 / 49.3 / 61.7 s before, 57.9 / 30.3 / 44.5 s after on the
  three clips; "longest stall" before is measured on the old estimated bar, after on real per-window progress (the
  12 s on the first clip is the first window while the model warms up). The check opens a fresh Chrome per clip:
  one tab holding three decoded uploads went over the 3 GB cap.
- Seen in the final screenshots, not fixed: the chapters transcript strip draws thumbnails for only some cells at
  1440 (`docs/shots/dock-chapters.jpg`); the teaser screen at 1280 shows "No shots yet" for a few seconds while the
  shots land.
