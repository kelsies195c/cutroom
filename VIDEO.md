# Demo video (60 s)

Screen recording of http://localhost:3000 at 1440p, dark theme, the sample project. Voiceover in English,
short lines. Keep the timeline in view the whole time: the point is that the edit happens there first.

| Time | Screen | Voiceover |
|---|---|---|
| 0:00–0:05 | Cutroom opens straight into the sample: editor, timeline, Ask panel with suggestions. | "This is Cutroom. You ask for an edit, and the AI builds the tool for it." |
| 0:05–0:15 | Click "Tighten it and cut the long pauses". The timeline splits at every pause between answers; the screen streams in: stats, a dial, cut chips. Turn the dial; tap one chip to put a pause back. | "The cut is already on the timeline. The controls were written for this one job. The dial and chips re-run the edit live. No model call." |
| 0:15–0:24 | "Pick the best take of 'Bennu preserves the history…'". Two players appear, the short and the long version; hover them (they play in sync, the hovered one talks). Click take 2: the timeline changes. Apply. | "He said it twice, short and long. Hover to listen, click to choose. Apply, and it's one undo step." |
| 0:24–0:33 | "Make YouTube chapters". Drag a chapter marker on the transcript strip, rename a title, Copy for YouTube; markers on the timeline. | "Chapters from the transcript. Drag a boundary, fix a title, copy it to YouTube." |
| 0:33–0:42 | "Make a 30-second vertical teaser". Canvas turns 9:16; shots land on the timeline one by one as cards slide in. Drag a card up; trim one. Type "make it 20 seconds". | "A vertical teaser lands shot by shot. Reorder, trim, or just say make it twenty seconds." |
| 0:42–0:52 | Click "Save as tool", name it. Open a second project with `docs/demo/second-video.mp4` (already transcribed), Tools tab → Run. Same screen, new video, "no model call". | "Save any screen as a tool. It runs on your next video with no AI call at all." |
| 0:52–1:00 | Pull back to the full editor; end card: "Cutroom — every request becomes its own editing tool. Built with OpenUI. Built on OpenCut (MIT)." | "Cutroom. Every request becomes its own editing tool." |

Notes for the recording:
- The sample is a NASA interview (public domain); put "Footage: NASA/Goddard" in the video description.
- Do surface requests once before recording so the Whisper model and video files are cached.
- Pre-make the second project (upload + transcription takes ~15 s) to keep the save-as-tool beat short.
- Mute the app's audio except during the take hover.
