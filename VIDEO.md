# Demo video (73 s)

`demo-out/cutroom-story.mp4` (1920×1080, 30 fps, 73.2 s, CRF 21, 11.7 MB) and `demo-out/cutroom-story-master.mp4`
(CRF 16, 19 MB). Not in git. Real app, real model, real WebGPU Chrome on the NASA sample.
The UI is never shown whole: cropped regions float as rounded cards with a slow push-in. A cross-blur joins the
shots, and there are no captions. The only label is the corner tag "Live model · sped up" ("Saved tool · no model
call" in the tool shot). Waits run about 2–2.4× and typing 1.35×. Landings and streams play at 1×.
Voice: Kokoro-82M `af_heart`. Music: CC0 lofi bed ducked under the voice (see `video/MUSIC.md`). Mix: −16 LUFS.

| Time | Shot | Voiceover |
|---|---|---|
| 0:00–0:03 | Sentence card blurs in: "What if every edit came with its own *tool?*" | What if every edit came with its own tool? |
| 0:03–0:16 | Prompt "Tighten it and cut the long pauses" → the cut lands on the timeline (6 cuts, 228 → 217 s); the dial goes up (cuts merge to 0) and down again; one cut chip restores a pause. | Ask Cutroom for an edit. The cut lands on your real timeline first. / Then it builds the controls for that one job. Turn the dial. No model call. |
| 0:16–0:27 | "Pick the best take…" → two players; hover, click Take 2; the timeline re-cuts. | Two takes of the same answer? Hover to listen. Click to keep one. |
| 0:27–0:40 | "Make YouTube chapters" → 5 markers; marker 2 is dragged 0:41 → 0:13; Copy for YouTube, "Copied 5 lines". | Chapters come from the transcript. Drag one where it belongs, then copy them to YouTube. |
| 0:40–0:48 | "Make a 30-second vertical teaser" → 7 shots land; the 9:16 preview steps in beside it. | Or ask for a vertical teaser. It lands on the timeline, shot by shot. |
| 0:48–0:54 | Follow-up "make it 20 seconds" → 4 shots, 20.0 s. | Too long? Just say, make it twenty seconds. |
| 0:54–1:02 | Sentence card "Like the screen? Save it as a *tool.*" → Save as tool, "Vertical teaser". | Like the screen? Save it as a tool. |
| 1:02–1:08 | Second project (Haltigin interview): Tools → Run on this project → same screen, new footage. | It runs on your next video, with no model call at all. |
| 1:08–1:13 | End card: Cutroom · Every request becomes its own editing tool · the Cutroom site · Built with OpenUI · Built on OpenCut (MIT) · Sample: NASA/Goddard (public domain). | Cutroom. Every request becomes its own editing tool. |

## Re-render

Sources live in `video/` (Remotion). Footage, props, fonts and node_modules are not in git.

1. Capture (needs the dev server on :3417 and a WebGPU Chrome with CDP on :9334):
   `node video/capture/daemon.mjs &`, then `node video/capture/beats.mjs <beat>` for each beat in
   `video/src/timeline.json`. Raw frames go to `/tmp/cutroom-story/capture/<beat>`.
2. `./scripts/render-story.sh` runs prep → install → vo → music → render → mix → frames.
   To run part of it: `STEPS="render mix frames" ./scripts/render-story.sh`.
   Card crops, speeds and VO cues are in `video/src/timeline.json`. Layout is in `video/src/Story.tsx`.
3. Review: `demo-out/story-frames/contact.jpg` (one frame every 2 s).

Put "Footage: NASA/Goddard Space Flight Center (public domain). NASA does not endorse Cutroom." in the video
description.
