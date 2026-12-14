#!/usr/bin/env bash
# Builds Cutroom's second sample, a raw tape with true retakes: White House Communications Agency tape 298, the
# weekly address recorded on 9 April 2009 (US government work, public domain; courtesy Barack Obama Presidential
# Library). https://commons.wikimedia.org/wiki/File:Weekly_Address_4-9-2009_WHTV_Tape_298_(FOIA-24-42532-F).webm
#
# 2:13 of the tape (167.0–300.1 s): "These are challenges that no single nation, no matter how powerful, can confront
# alone" said four times: a false start ("…start over"), one broken off, one clean, one restarted mid-line after
# "let's start over", plus crew lines ("Ready?").
#
# Then the transcript (whisper-small, word times, sentence segments) and one hand edit: the [BLANK_AUDIO] line whisper
# writes for the silent stretch at 0:15 is dropped.
#   node --experimental-strip-types apps/web/scripts/precompute-transcript.ts \
#     apps/web/public/sample-takes/takes.mp4 apps/web/public/sample-takes/transcript.json --gap 0.6 --words --sentences
#
# Usage (from the repo root): bash apps/web/scripts/make-takes-sample.sh
set -euo pipefail
SRC="https://upload.wikimedia.org/wikipedia/commons/8/88/Weekly_Address_4-9-2009_WHTV_Tape_298_%28FOIA-24-42532-F%29.webm"
ffmpeg -v error -y -ss 167 -to 300.1 -i "$SRC" -vf "scale=1280:720,fps=30" -c:v libx264 -crf 27 -preset slow \
	-pix_fmt yuv420p -c:a aac -b:a 96k -ac 1 -movflags +faststart apps/web/public/sample-takes/takes.mp4
