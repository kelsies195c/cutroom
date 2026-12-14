# Cutroom

> **OpenCut gives the timeline; Cutroom adds Ask, 32 parts, tools.** The editor shell (timeline, preview, export) is
> [OpenCut classic](https://github.com/OpenCut-app/opencut-classic) (MIT). The Ask panel, the 32 generic OpenUI components, the
> browser-side tools, timeline preview sessions, saved tools and in-browser transcripts are Cutroom's.

**Every request becomes its own editing tool.**

**Demo video (1:13):** https://youtu.be/13XPOOVY3jc · **Live:** https://main.dwwyop1fzt7ok.amplifyapp.com

Cutroom is a video editor in the browser. Ask for an edit in plain words ("tighten the intro", "pick the best take",
"cut the part about the weather", "make YouTube chapters"). The edit shows up on the real timeline first. Then the
model writes, in OpenUI Lang, a tool for that one job and docks it under the preview, over the timeline: synced
players, a dial, cut chips, a transcript strip with draggable chapter markers, a storyboard you can drag and trim.
Every control changes the timeline live, with no model call. Apply, Discard and Ctrl+Z work like any edit. **Save as
tool** pins the screen to the Tools tab so it runs on your next video, again with no model call. The Ask sidebar
keeps only the question box, suggestions and this session's tools.

| Tighten | Best take (raw tape) | Chapters | Highlight reel |
|---|---|---|---|
| ![](docs/shots/dock-tighten.jpg) | ![](docs/shots/dock-takes-raw.jpg) | ![](docs/shots/dock-chapters.jpg) | ![](docs/shots/dock-highlight.jpg) |

## Try it

**https://main.dwwyop1fzt7ok.amplifyapp.com**

A sample project opens on the first visit, so every surface works at once: a 3 min 48 s NASA interview with Jason
Dworkin (OSIRIS-REx project scientist) with a precomputed transcript. It has real pauses between answers and two
versions of the same point, a short and a long one ("Bennu preserves / has recorded the history of the solar
system…"), for the best-take screen. `docs/demo/second-video.mp4` (Tim Haltigin, 2 min 28 s) is the "next video" to
run a saved tool on. Click a suggestion, or upload your own video: it is transcribed in your
browser with Whisper.

For best take on true retakes, open **Raw takes sample** (projects page, or the card under the suggestions): 2 min 13 s
of an unedited 2009 White House recording where the same line ("These are challenges that no single nation, no matter
how powerful, can confront alone") is said four times: a false start, one broken off, one clean, one restarted after
"let's start over". Takes detection marks the clean one as best (`src/cutroom/__tests__/takes-sample.test.ts`).

## Eval

Two scripts in the repo, both run against a local `next start` (the eval with the real model); results are committed as written.

- **20 edit requests beyond the suggestions** (`apps/web/scripts/eval-requests.mjs` → [`docs/evals/RESULTS.md`](docs/evals/RESULTS.md),
  one screenshot per request): **20/20 pass** (13/20 before this round's fixes, kept in `docs/evals/before-fixes.json`).
  A pass means the screen renders without errors, uses a tool that can do the job, changes the timeline for edits,
  has a control to steer it and no empty list; unsupported requests (captions, color) must get a Note and no edit.
- **Uploads** (`apps/web/scripts/upload-check.mjs` → [`docs/evals/UPLOADS.md`](docs/evals/UPLOADS.md)): three vertical
  3–5 min clips with room noise dropped into a new project. Whisper time went from 65.0 / 49.3 / 61.7 s to
  57.9 / 30.3 / 44.5 s (4–5x to 5–7x real time on this CPU), and the progress bar is now real, per 30 s window, with
  a time-left estimate.

Rerun: `BASE=http://localhost:3000 node apps/web/scripts/eval-requests.mjs` and
`BASE=http://localhost:3000 node apps/web/scripts/upload-check.mjs clip1.mp4 clip2.mp4 clip3.mp4` (needs a Chrome).

## What OpenUI does here

The model never draws a fixed panel. For each request it composes a screen in OpenUI Lang from 32 generic components
and binds them to browser-side tools through `Query` and `$state`. The same parts make five very different screens:

1. **"Tighten it and cut the long pauses"**: `edit.tighten` as a Query bound to a `Dial` ($minGap) and a
   `ChipList` of cuts ($restored). Turn the dial or tap a chip: the tool re-runs and the timeline changes in place.
   `BeforeAfter` flips the timeline between the original and the edit; `Stat`s show seconds saved.
2. **"Pick the best take of …"**: `takes.find` returns the takes with stumble tags; `@Each` makes one `Pick` card per
   take, each with a `Player` in one sync group (they play together, hover unmutes one). Clicking a card sets
   `$take`; `edit.useTake` re-cuts the timeline to keep that take.
3. **"Make YouTube chapters"**: `chapters.suggest` (with the model's own picks from the transcript) feeds a
   `TranscriptStrip` with draggable boundaries and a `TextList` of editable titles; `edit.chapters` puts markers on
   the timeline and returns the description text for `@Copy`.
4. **"Find every time he talks about the origin of life and make clips"**: `transcript.search` (the model passes the segment ids it
   judged relevant) fills a `CardGrid` of `Pick` cards with a hover `Player` and the quote. Picked moments become clips
   on a Clips track; "Make all clips" is `@Set($picked, m.ids)`.
5. **"Make a 30-second vertical teaser"**: `teaser.shots` + `edit.storyboard`. Shots land on the timeline one by one
   while their cards animate in; a `SortableList` reorders them, `TrimStrip`s trim each one, a `Progress` shows total
   vs target and a `Segmented` aspect switch changes the canvas to 9:16, 1:1 or 16:9.

Follow-ups ("make it 20 seconds", "be more aggressive") are patches merged into the current screen with
`mergeStatements`. Off-topic requests get a `Note`. Every reply goes through a guard (the lang-core parser plus a
check of tool names and the root); if parts were dropped, the model is asked once more with the parser's messages.

## Components

All generic; none of them knows about a specific task.

| Group | Components |
|---|---|
| Layout | `Surface` (root), `Stack`, `Row`, `Card`, `Section`, `Tabs`, `Tab`, `CardGrid` |
| Text | `Title`, `Text`, `Tag`, `Stat`, `Note`, `Empty`, `Progress` |
| Controls | `Button`, `Dial`, `Slider`, `Toggle`, `Segmented`, `TextField`, `TextList`, `Select`, `BeforeAfter` |
| Choice | `Pick` (single or multi select around any blocks), `ChipList` (toggle chips), `SortableList` (drag or keys) |
| Media | `Player` (sync groups, hover unmute, clip loop), `Thumb`, `Waveform` (cuts shaded), `TrimStrip`, `TranscriptStrip` |
| Actions / functions | `@Copy(text)`, `@Seek(time)`, `@Time(s)`, `@Secs(s)` |

## Tools

Run in the browser against the open project (`apps/web/src/cutroom/tools.ts`). `edit.*` tools are previews: each
updates one layer of a preview plan shown on the real timeline, so edits on one screen stack.

| Tool | What it does |
|---|---|
| `transcript.segments` | Transcript lines on the current timeline |
| `transcript.search` | Moments about a topic (IDF + synonyms, or the model's segment picks) |
| `audio.silences` | Pauses from the audio (20 ms RMS, adaptive threshold) |
| `takes.find` | Repeated takes of a line, with stumbles (fillers, repeats, restarts) and the best one |
| `chapters.suggest` | Chapter starts at topic pauses, with titles; or the model's picks |
| `teaser.shots` | Strong lines spread over the video, trimmed to a target length |
| `timeline.state`, `media.assets` | What is on the timeline and in the project |
| `edit.tighten` | Cut pauses longer than N s in a range; keep any cut the user restores |
| `edit.remove` | Remove transcript lines, timeline spans, filler words and mid-sentence hesitations, or keep only some lines; each removed part can be put back |
| `edit.useTake` | Keep one take, remove the others |
| `edit.clips` | Put chosen moments on a Clips track, aligned with where they happen |
| `edit.chapters` | Chapter markers on the timeline + YouTube description text |
| `edit.storyboard` | Rebuild the main track from ordered, trimmed shots; set the aspect |
| `edit.apply`, `edit.discard` | Commit the preview as one undoable step, or restore the timeline |

## Architecture

```
 Browser                                                            Server (Next.js route)
 ┌──────────────────────────────────────────────────────────────┐   ┌─────────────────────────────┐
 │ OpenCut editor (timeline, preview, export)                    │   │ POST /api/ask               │
 │   ▲ updateTracks / setScenes / command.push (undo)            │   │  system prompt = library    │
 │   │                                                           │   │   .prompt() + examples      │
 │ EditorPort ── snapshot before, preview, apply, discard        │   │  + transcript context       │
 │   ▲                                                           │   │  rate limit per IP + global │
 │ Tools (Query / Mutation) ── transcripts (IndexedDB),          │   │  streams the reply          │
 │   ▲      silences, takes, search, chapters, storyboard        │   └──────────────▲──────────────┘
 │   │                                                           │                  │ OpenAI-compatible
 │ OpenUI Renderer ◄── streamed OpenUI Lang ◄── generate.ts ─────┼──────────────────┘ chat completions
 │   generic components, $state, @Copy/@Seek    guard + 1 retry, │
 │                                              mergeStatements  │
 │ Saved tools (IndexedDB) ── run the same program, no model     │
 │ Whisper (transformers.js worker) for uploads                  │
 └──────────────────────────────────────────────────────────────┘
```

The model is called once per request (twice if the guard asks for a fix). Everything after that, every dial turn,
take pick, drag and trim, is a tool run in the browser.

## Local development

Needs bun 1.2 and Node 22.

```bash
bun install
cp apps/web/.env.example apps/web/.env.local   # fill in OPENUI_LLM_API_BASE / _KEY / _MODEL
cd apps/web
bun run dev          # http://localhost:3000
bun run test         # vitest: model, tools on a fake editor, guard/self-heal, saved tools (no network)
bun run typecheck
bun run build        # works without the model env; /api/ask then returns 503
```

To replace the sample, put a video, `transcript.json` and `meta.json` in `apps/web/public/sample/`
(`apps/web/scripts/make-sample.sh` and `scripts/precompute-transcript.ts` show how this one was made).

## Deploy

`amplify.yml` builds the app on AWS Amplify Hosting (SSR, Node 22). Set the monorepo root to `apps/web` and add the
`OPENUI_LLM_*` variables in the console; the build copies them into `.env.production` so the API route can read them.

## Credits

Built on OpenCut classic (MIT): the editor is theirs; Cutroom adds the Ask panel, the OpenUI component library and
tools, the timeline preview sessions, saved tools, the sample project and in-browser transcripts for uploads.
OpenCut's license is in `LICENSE`. Upstream files Cutroom changed are listed in `NOTES.md`.

Sample footage: NASA/Goddard Space Flight Center, OSIRIS-REx interview clips with Jason Dworkin and Tim Haltigin
(public domain, https://svs.gsfc.nasa.gov/12347), trimmed, with the title slate and question cards covered by a freeze
frame (`apps/web/scripts/make-sample.sh`). NASA does not endorse Cutroom.

Raw takes sample: White House Communications Agency tape 298, weekly address recorded 9 April 2009, courtesy Barack
Obama Presidential Library (US government work, public domain,
[Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Weekly_Address_4-9-2009_WHTV_Tape_298_(FOIA-24-42532-F).webm)),
2 min 13 s cut from it (`apps/web/scripts/make-takes-sample.sh`). Chosen only because it has true retakes; no
endorsement implied.

Upload check clips (not shipped, used by `apps/web/scripts/upload-check.mjs`, see `docs/evals/UPLOADS.md`):
"Joanne Bland, Selma" by Living Legacy Project (CC BY), a Q&A by Stewart Copeland (CC BY), "Ross Greer Brexit" by
Kaihsu Tai (CC0), all from Wikimedia Commons / YouTube CC BY.

## Limits

- The preview renderer needs WebGPU. Without it (some Linux browsers) Cutroom shows a plain video of the main track
  instead, so cuts and teasers are still watchable, but overlays and effects are not drawn.
- Uploads are transcribed with whisper-tiny in the browser: 5–7x real time on a desktop CPU
  (`docs/evals/UPLOADS.md`), English only, and rough on names. Takes detection and search are only as good as that transcript.
- Search is keyword based (with synonyms) unless the model picks segments from the transcript it was given; the
  context is capped at 7,000 characters, so on long videos the model sees only part of it.
- The teaser shots land on the timeline one by one when the screen is ready; the shots themselves are chosen by a
  tool, not streamed from the model.
- Projects, transcripts and saved tools live in this browser's storage (IndexedDB/OPFS). Nothing is uploaded except
  the request text and the transcript context sent to the model.
