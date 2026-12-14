# Status — Cutroom
Hackathon: Burn The Chat (OpenUI by Thesys) · Track: Application · Deadline: 21 Dec 2026 10:59 TR
Idea: a browser video editor where each request previews the edit on the real timeline and gets its own generated tool.
Working tree: branch `app-v2` (round 2, 14 Dec), local only, not pushed or deployed · Last commit: see `git log`

## Works (verified 2026-12-12)
- Live on AWS Amplify: https://main.dwwyop1fzt7ok.amplifyapp.com; sample opens, "tighten" with the real model in 2.0 s, WebGPU preview, Discard restores
- Demo video on YouTube: https://youtu.be/13XPOOVY3jc (73 s, English captions)
- Sample is a real NASA interview (public domain); all 5 surfaces, the follow-up, Apply/undo and save-as-tool on a
  second NASA video re-verified with the real model on the WebGPU preview (see "NASA sample check")
- Real WebGPU preview (Chrome + Vulkan); stale-frame bug fixed
- typecheck 0 errors, vitest 27/27, `next build` without backend env
## Round 2 on `app-v2` (2026-12-14, not deployed)
- The generated tool docks under the preview, over the timeline; the Ask sidebar keeps the question box and history
- Second sample "Raw takes sample": a public-domain raw tape with the same line said four times; takes detection
  marks the clean take best (unit test on the shipped transcript)
- New tool `edit.remove` (named lines, spans, fillers and hesitations, keep-only); guard retries for unshown blocks
  and tool inputs no control changes; prose answers become a Note screen
- Eval of 20 requests beyond the suggestions: 20/20 on `next start` (13/20 before the fixes), `docs/evals/RESULTS.md`
- Uploads: Whisper window by window with real progress; 3 vertical clips 65.0/49.3/61.7 s → 57.9/30.3/44.5 s
  (`docs/evals/UPLOADS.md`); typecheck clean, vitest 39/39
## Not working / mocked / missing
- The first-visit sample's best take is still a short/long pair; true retakes are in the second sample
- No license-clear ~5 min vertical phone clip with street noise found for the upload check (room noise only)
- No demo video, X post or form yet
## Phase
Submitted
## Next 3
1. Demo approved and on YouTube (done)
2. Submission form sent (done); X post tagging @openuidev is mandatory, confirm it is up
3. Merge `app-v2` into main and push (that deploys); decide whether the raw tape becomes the first sample

## Credits
No paid cloud used. Model: about 45 calls during checks.
## Log
- 2026-12-14: round 2 on `app-v2`: tool dock, raw-takes sample, edit.remove, eval 20 requests, upload check
- 2026-12-12: deployed to Amplify (eu-central-1), live check passed
- 2026-12-12: built, all surfaces verified; polish pass; WebGPU check + compositor fix
- 2026-12-12: TTS sample replaced with NASA OSIRIS-REx interviews; surfaces re-verified

---

## Verification details

Checked on 2026-12-12 in a real Chrome (Chrome 158, Linux, no WebGPU adapter) against the dev server, with the real
model (`qwen3-next-80b-instruct`) through `/api/ask`. Timeline state was read back from `EditorCore` after every step.
About 30 model calls in total. Screenshots are in `docs/shots/`.

## Surfaces

| # | Surface | Prompt | Model time | Verified | Shots |
|---|---|---|---|---|---|
| 1 | Tighten | "Tighten the intro and cut the long pauses" | 1.9 to 3.7 s, no retry | ✅ | `s1.png`, `s1-restore.png`, `s1-applied.png` |
| 2 | Best take | "Pick the best take of "Your plan says bench press" and remove the others" | 1.6 to 2.5 s | ✅ | `s2.png`, `s2-hover.png` |
| 3 | YouTube chapters | "Make YouTube chapters for this video" | 1.9 to 2.2 s | ✅ | `s3-edit.png` |
| 4 | Moments to clips | "Find where I talk about the rest timer and make clips" / "Find every app feature I show and make clips" | 1.7 to 2.0 s | ✅ | `s4-all.png` |
| 5 | 30 s vertical teaser | "Make a 30-second vertical teaser", then "make it 20 seconds" | 1.9 to 2.6 s; follow-up 2.4 s | ✅ | `s5.png`, `s5-land-1.png`, `s5-20.png` |
| – | Off-topic | "What's the weather in Istanbul tomorrow?" | 2.1 s, self-healed | ✅ Note screen | `offtopic.png` |
| – | Free-form | "Only cut pauses in the last 30 seconds, as a simple list I can toggle" | 1.3 to 1.7 s | ✅ | `freeform.png` |

What was checked, with the timeline read back:

1. **Tighten**: intro range 0:00–0:20, 5 cuts, 5.7 s saved. Dial up 0.6 s → 5 elements on the main track; dial
   down 0.9 s → 9; restoring one chip → 8 and the chip shows ↺; Before → 1 element / 65.85 s, After → 8 / 60.0 s;
   Apply → toast, "Applied" state; Ctrl+Z → 1 element / 65.85 s; Ctrl+Shift+Z → back to 60.0 s.
2. **Best take**: 4 takes found, take 3 picked as cleanest (take 1 tagged "clean, slow"). Hovering one player: all
   four play in sync, only the hovered one is unmuted. Clicking take 1's card re-cut the timeline to keep take 1
   (first element source 0.2 s) with no model call.
3. **Chapters**: model picked 5 chapters from the transcript (segment ids); 5 markers on the timeline. Dragging
   marker 2 moved it from 14.89 s to 22.83 s; renaming chapter 1 updated the marker note; "Copy for YouTube" put
   `0:00 …` lines on the clipboard (read back with `navigator.clipboard.readText`).
4. **Clips**: "rest timer" → exactly 1 moment (synonym-only matches are dropped). "Every app feature" → the model
   passed 5 segment ids → 5 cards. One click → a Clips track with 1 clip at its place on the timeline; "Make all clips" → 5 clips.
5. **Teaser**: canvas switched to 720×1280, 6 shots, 30.0 s; frames 0.45 s apart show 1 → 3 → 5 → 6 elements landing
   while the cards animate in. 1:1 → 1280×1280, back to 9:16. Reorder by keyboard (Up/Down on the shot handle) and
   by drag events → main track order changed. Trimming a shot end → 29.6 s. "make it 20 seconds" → patch merged with
   `mergeStatements`: 4 shots, 20.0 s, 9:16 kept.

**Do different requests give different screens?** Yes. Seven requests gave seven screens with different components
and tools (Dial + ChipList + Waveform; Pick cards with synced Players; TranscriptStrip + TextList + Copy; CardGrid of
Pick cards + Make all; SortableList with TrimStrips + Progress + Segmented; a Note; a bare ChipList). The model
follows the worked examples closely for the five demo requests (the prompt has one example per kind of job);
the free-form request and the follow-up were composed beyond them.

## Day-one check (surfaces 1 and 2 first)

The model composed working surfaces from generic parts on the first try. Problems found and fixed on the way:
- The model sometimes leaves out the `edit.clips` Query (picked cards then do nothing): added a worked example for
  find → clips.
- It used `pick: [{at: 14}]` meaning seconds for chapters: `chapters.suggest` now takes `{id}` (segment id) or
  `{at}` (seconds, snapped to a line start).
- Off-topic questions get a prose reply first; the guard catches "no statements" and the retry returns a Note.

## Save as tool on a second project

✅ Saved "Tighten the intro" from the sample. New project → uploaded `spotter-v1-vo.mp4` (64 s, 1080p): it landed on
the timeline and was transcribed in the browser by whisper-tiny in 12 to 18 s with progress shown (`whisper.png`).
Tools → "Run on this project": 2 cuts, 6.3 s saved, **0 requests to /api/ask** (`tool-run.png`). The built-in
"Podcast cleanup" (tighten + chapters in Tabs) also ran with 0 model calls: 5 cuts, 19 s saved, chapter markers
mapped onto the cut timeline (`podcast.png`).

## Build and checks

| Check | Result |
|---|---|
| `bun run typecheck` (apps/web) | ✅ 0 errors |
| `bun run test` (vitest) | ✅ 26 tests in 4 files: model (sequence math, silences, takes, search, chapters, storyboard), tools on a fake EditorCore port, guard + self-heal + follow-up merge, saved tools save/load |
| `next build` with no backend env | ✅ passes; `/projects` 200, `/` → 307 `/projects`, `/api/ask` 503 "not configured" |
| `eslint` | Cutroom files clean. Upstream has 96 errors in files Cutroom never touched, plus 3 pre-existing lines in `bookmarks.tsx` and a few in `projects/page.tsx` (upstream lines). Upstream style rules (`prefer-object-params`, `no-unsafe-type-assertion`, `no-explicit-any`) are switched off for `src/cutroom` only, see `eslint.config.mjs` |

## Known issues

- The first checks ran in a Chrome without WebGPU (Cutroom's fallback video). The real WebGPU compositor was checked
  afterwards, see "WebGPU check" below.
- The best-take sample's four takes are the same TTS line, so stumble tags are mostly "clean"; a real recording
  shows fillers/repeats (covered by a unit test).

## Polish pass (12 Dec)

A judge-eyed pass over every surface (shots `docs/shots/polish-*.png`, before vs after):

- **Layout:** the Ask panel now runs the full height on the right; the generated surface had ~200px between
  the footer and the timeline before (`polish-before-*` vs `polish-after-*`).
- **Data safety:** a reload or tab close during a preview no longer saves the previewed timeline (the exit
  thumbnail `flush()` ignored the save pause). Checked: teaser preview 29.6s → reload → 65.8s original.
- **Model slip:** `$x = Query(...)` (seen live) made the teaser empty and previewed an empty timeline; it is
  renamed to `x = Query(...)` before use (test added), and an empty storyboard leaves the timeline alone.
- **Generic views:** tags and buttons keep their size inside a Row (were full-width bars); `primary` buttons and
  Apply use the brand blue (were grey); players show a frame just after the fade-in (Take 1 was black), cap
  their height and keep the label while playing; the transcript strip prints text only where it fits;
  `lead` text is a 3-line pull quote; chapter title inputs fill the row.
- **States:** a skeleton and a busy bar while the model writes (`polish-streaming.png`); the welcome screen
  shows the Ask → Preview → Steer → Apply steps (`polish-welcome.png`).
- **Prompt:** the teaser example uses a compact storyboard card (player beside quote + trim), so cards are
  about half as tall (`polish-after-teaser-live.png`, real model, 8 shots, 28.1s).

Left: the fallback preview shows the sample's black fade-in frame at 0:00 (only without WebGPU); on the
fresh sample, which still has its four takes, chapter picks from the old transcript bunch up (data, not UI).

## To do (you)

1. Provide two videos of your own if you want a different sample and demo (a talking-head with retakes works best),
   then run `scripts/precompute-transcript.ts` for the sample.
2. Create the Amplify app (monorepo root `apps/web`, Node 22), add `OPENUI_LLM_API_BASE`, `OPENUI_LLM_API_KEY`,
   `OPENUI_LLM_MODEL`, and point the DNS for the site name at it.
3. Record the demo (`VIDEO.md`), post on X and fill in the submission form.

## WebGPU check

The default test Chrome had Vulkan off, so `navigator.gpu.requestAdapter()` returned nothing. A second Chrome with
`--enable-unsafe-webgpu --enable-features=Vulkan` (AMD Radeon 780M, RDNA 3) gave a real adapter and the upstream
compositor took over the preview.

- Found and fixed an upstream bug: after a seek while paused, the preview kept the previous frame (black on the
  sample, whose first frame is a fade-in). mediabunny's `CanvasSink` reuses a pool of canvases, and the compositor's
  texture cache compared the canvas object, so a new frame in a reused canvas was never uploaded. Canvas sources
  are now always re-uploaded (`wasm-compositor.ts`). Seek, playback and snapshot/export frames are correct now.
- With WebGPU: tighten (2.0 s, 5 elements) and the 30 s vertical teaser (2.1 s, 720×1280, 7 shots) both preview on
  the real compositor; Discard restores 1280×720 and 1 element (`webgpu-s1.png`, `webgpu-s5.png`, `webgpu-play.png`).
- The sample no longer starts a Whisper pass on open (it ships its transcript); a stored transcript always wins over
  a late Whisper result.

## NASA sample check (2026-12-12)

The sample is now Jason Dworkin's OSIRIS-REx interview (NASA/Goddard, public domain), 0:02–3:50 of the source:
228 s, 21 sentence-level transcript segments, the 2 s question cards between answers covered by a freeze frame.
The second video is Tim Haltigin's interview, 0:02–2:30 (`docs/demo/second-video.mp4`). Checked in the WebGPU
Chrome with the real model; every preview was discarded or undone afterwards.

| # | Prompt | Model time | Result | Shot |
|---|---|---|---|---|
| 1 | "Tighten it and cut the long pauses" | 1.6–2.0 s | 6 cuts, 228 → 217.4 s. Dial to 2.0 s → 0 cuts, back to 0.8 → 6; restoring chip 2 → 5 elements, 219.2 s; Apply, Ctrl+Z → 228 s, redo, undo | `nasa-tighten.jpg` |
| 2 | "Pick the best take of "Bennu preserves the history of the solar system"…" | 1.9 s | 2 takes (11.1 s, 1 hesitation / 44.6 s, 2 hesitations), take 1 picked, 46.7 s cut. Clicking take 2 keeps it and cuts take 1 (13.2 s); hover plays both, hovered one unmuted | `nasa-takes.jpg` |
| 3 | "Make YouTube chapters for this video" | 2.0 s | 4 chapters from the model's segment picks, markers on the timeline; drag moved marker 2 (41.4 → 72.4 s); rename and Copy for YouTube worked | `nasa-chapters.jpg` |
| 4 | "Find every time he talks about the origin of life and make clips" | 1.7 s | 3 moment cards; one click → 1 clip at 56.5 s; Make all → 3 clips on the Clips track | `nasa-clips.jpg` |
| 5 | "Make a 30-second vertical teaser", then "make it 20 seconds" | 2.7 s / 1.5 s | 720×1280, 7 shots, 30.0 s; follow-up → 4 shots, 20.0 s, still 9:16 | `nasa-teaser.jpg`, `nasa-teaser-20.jpg` |

Save as tool: the 20 s teaser was saved as "Vertical teaser". New project, uploaded `second-video.mp4`: Whisper in
the browser took 42 s with progress (`nasa-whisper.jpg`). "Run on this project": 4 shots, 20.0 s, 9:16, **0 requests
to /api/ask** (`nasa-tool-run.jpg`). Podcast cleanup on it: 5 cuts, 148 → 137.3 s, 4 chapter markers, 0 requests
(`nasa-podcast.jpg`).

Found and fixed on the way: takes are matched as whole answers and by a shared opening (a short and a long version
start alike); a complete shorter take is no longer tagged "incomplete"; the silence threshold works when under 10% of
the audio is silence; a first chapter pick in the opening seconds no longer adds a 2 s "Intro" chapter.
- 2026-12-13: demo on YouTube, submission form sent from kelsie's account
