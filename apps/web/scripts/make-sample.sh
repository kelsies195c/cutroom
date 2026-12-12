#!/usr/bin/env bash
# Builds Cutroom's sample footage from NASA/Goddard's OSIRIS-REx interview clips (public domain,
# https://svs.gsfc.nasa.gov/12347). ffmpeg reads only the needed range over HTTP.
#
#   apps/web/public/sample/sample.mp4  Jason Dworkin, 0:02–3:50 (after the title slate): it has two versions of the same point, short and long
#                                      ("Bennu preserves/has recorded the history of the solar system…"), the best-take demo.
#   docs/demo/second-video.mp4         Tim Haltigin, 0:02–2:30: the "other video" for running a saved tool.
#
# Each answer is preceded by a 2 s question card (white text on black). They are replaced with a freeze of the
# speaker's last frame, so the pauses look like a raw interview and a tightened cut has no card flashes.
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
# freeze <in> <out>: cover every black title card with the frame just before it
freeze() {
	local tmp; tmp=$(mktemp -d); local inputs=() chain="" last="[0:v]" k=0
	while read -r a b; do
		ffmpeg -v error -y -ss "$(echo "$a - 0.05" | bc)" -i "$1" -frames:v 1 "$tmp/$k.png"
		inputs+=(-loop 1 -i "$tmp/$k.png"); k=$((k + 1))
		chain+="${last}[$k:v]overlay=enable='between(t,$a,$(echo "$b + 0.02" | bc))':shortest=1[v$k];"; last="[v$k]"
	done < <(ffmpeg -v info -i "$1" -vf "blackdetect=d=0.2:pic_th=0.85:pix_th=0.12" -an -f null - 2>&1 |
		grep -o "black_start:[0-9.]* black_end:[0-9.]*" | sed 's/black_start://; s/black_end://')
	ffmpeg -v error -y -i "$1" "${inputs[@]}" -filter_complex "${chain%;}" -map "$last" -map 0:a -c:v libx264 -crf 26 \
		-preset slow -pix_fmt yuv420p -c:a copy -movflags +faststart "$2"
	rm -rf "$tmp"
}
tmp=$(mktemp -d)
enc "$SVS/OSIRIS-REx_Interview_Jason_Dworkin.mp4" 230 "$tmp/a.mp4" && freeze "$tmp/a.mp4" apps/web/public/sample/sample.mp4
mkdir -p docs/demo
enc "$SVS/OSIRIS-REx_Interview_Tim_Haltigin.mp4" 150 "$tmp/b.mp4" && freeze "$tmp/b.mp4" docs/demo/second-video.mp4
rm -rf "$tmp"
