#!/usr/bin/env bash
# Builds Cutroom's sample footage from NASA/Goddard's OSIRIS-REx interview clips (public domain,
# https://svs.gsfc.nasa.gov/12347). ffmpeg reads only the needed range over HTTP.
#
#   apps/web/public/sample/sample.mp4  Jason Dworkin, 0:02–3:50 (after the title slate): it has two versions of the same point, short and long
#                                      ("Bennu preserves/has recorded the history of the solar system…"), the best-take demo.
#   docs/demo/second-video.mp4         Tim Haltigin, 0:02–2:30: the "other video" for running a saved tool.
#
# The question cards between answers stay in (tighten removes them with the pauses).
# Then the transcript (sentence-level segments, word timestamps), and a hand pass over proper nouns that
# whisper-small mishears (Bennu, OSIRIS-REx, molecular cloud, …); see NOTES.md.
#   node --experimental-strip-types apps/web/scripts/precompute-transcript.ts \
#     apps/web/public/sample/sample.mp4 apps/web/public/sample/transcript.json --gap 0.6 --words --sentences
#
# Usage (from the repo root): bash apps/web/scripts/make-sample.sh
set -euo pipefail
SVS=https://svs.gsfc.nasa.gov/vis/a010000/a012300/a012347
enc() { ffmpeg -v error -y -ss 2 -to "$2" -i "$1" -vf "scale=1280:720,fps=30" -c:v libx264 -crf 27 -preset slow \
	-pix_fmt yuv420p -c:a aac -b:a 96k -ac 1 -movflags +faststart "$3"; }
enc "$SVS/OSIRIS-REx_Interview_Jason_Dworkin.mp4" 230 apps/web/public/sample/sample.mp4
mkdir -p docs/demo
enc "$SVS/OSIRIS-REx_Interview_Tim_Haltigin.mp4" 150 docs/demo/second-video.mp4
