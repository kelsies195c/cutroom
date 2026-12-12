# Demo video (≈66 s)

A cut exists: `demo-out/cutroom-demo.mp4` (1920×1080, 65.8 s, silent, captions burned in; not in git). It was
recorded in Chrome with real WebGPU against the dev server and the real model, on the NASA sample. Next to it:
`demo-out/voiceover.md` (lines with time windows) and `demo-out/captions.srt`.

| Time | Screen | Caption |
|---|---|---|
| 0:00–0:02 | Title card: "Cutroom · Every request becomes its own editing tool · Built with OpenUI". | |
| 0:02–0:18 | The sample plays. "Tighten it and cut the long pauses" is typed; the screen streams in (skeleton), the cut lands on the timeline. The dial goes up to 2 s (timeline merges back to one clip), then down (six cuts again); one cut chip restores a pause. | Ask for an edit · The model writes a screen in OpenUI Lang · The cut lands on the real timeline first · Its controls re-run the edit live. No model call. · Tap a cut to put it back |
| 0:18–0:28 | "Pick the best take of 'Bennu preserves the history…'". Two players; hover; click take 2, the timeline re-cuts; Apply, toast "Undo with Ctrl+Z". | Pick the best take · Both takes, side by side · Hover to listen · Click to choose · Apply. It is one undo step. |
| 0:28–0:39 | "Make YouTube chapters for this video". Markers land on the timeline; chapter 2 is dragged from mid-answer to the start of the answer; a title renamed; Copy for YouTube, toast "Copied 5 lines". | YouTube chapters · Chapter markers land on the timeline · Drag a boundary to fix it · Rename a title · Copy for YouTube |
| 0:39–0:53 | "Make a 30-second vertical teaser". Canvas turns 9:16, seven shots land; follow-up "make it 20 seconds" → 4 shots, 20.0 s; Save as tool → "Vertical teaser". | A 30-second vertical teaser · Shots land on the timeline one by one · Follow-up · 20 seconds, 4 shots · Save the screen as a tool |
| 0:53–1:02 | Second project (Tim Haltigin interview). Tools → Run on this project: the same screen on new footage, header "Saved tool · no model call" (0 requests to /api/ask). | Another video, another project · Tools → Run on this project · Same tool, new footage. No model call. |
| 1:02–1:06 | End card: Cutroom · the Cutroom site · Built with OpenUI · Built on OpenCut (MIT) · Sample: NASA/Goddard (public domain). | |

Voiceover (optional): read `demo-out/voiceover.md` over the video at about 140 words a minute; each line has its
window. The captions carry the story without it.

Notes for a re-take:
- Record in a Chrome with WebGPU (Linux: `--enable-unsafe-webgpu --enable-features=Vulkan`).
- Pre-make the second project and let Whisper finish before recording.
- Put "Footage: NASA/Goddard Space Flight Center (public domain). NASA does not endorse Cutroom." in the video
  description.
