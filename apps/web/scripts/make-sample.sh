#!/usr/bin/env bash
# Builds the bundled sample footage for Cutroom: apps/web/public/sample/sample.mp4
#
# Layout of the result (~65 s, 1280x720, 30 fps, H.264 + AAC 48 kHz stereo):
#   Part A "intro takes" (~15 s): three takes of the a1 voice line over a ping-pong
#     loop of the first seconds of the screen recording:
#       take 1: a1 slowed (atempo 0.93) with an extra ~0.6 s pause after "bench press."
#       take 2: a1 as recorded
#       take 3: a1 slightly faster (atempo 1.05)
#     Takes are separated by TAKE_GAP seconds of silence.
#   Part B: the full spotter-v2 voiceover video (picture + audio).
# Part A audio is gain-matched to part B (integrated loudness, EBU R128) so the cut is not jarring.
#
# Usage: bash apps/web/scripts/make-sample.sh            (idempotent; overwrites the output)
# Heavy work runs under nice and, when available, a 4 GB memory-capped systemd scope.
set -euo pipefail

# ---- inputs (edit these) -------------------------------------------------------------
SRC_VIDEO="${SRC_VIDEO:?set SRC_VIDEO to the screen recording (video)}"
SRC_TAKE="${SRC_TAKE:?set SRC_TAKE to the extra intro take (wav)}"

# ---- settings -------------------------------------------------------------------------
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="${OUT_DIR:-$SCRIPT_DIR/../public/sample}"
OUT="$OUT_DIR/sample.mp4"
W=1280; H=720; FPS=30
CRF="${CRF:-29}"
LEAD_IN=0.3        # silence before take 1
TAKE1_PAUSE=0.6    # extra pause inserted after "bench press." in take 1
TAKE_GAP=1.6       # silence between takes
TAIL=1.0           # silence after take 3 (part B starts with ~0.35 s of silence on top)
LOOP_FROM=1.0      # picture for part A: ping-pong loop of SRC_VIDEO[LOOP_FROM, LOOP_TO]
LOOP_TO=4.0

run() {
  if command -v systemd-run >/dev/null 2>&1; then
    systemd-run --user --scope -q -p MemoryMax=4G nice -n 10 "$@"
  else
    nice -n 10 "$@"
  fi
}

for f in "$SRC_VIDEO" "$SRC_TAKE"; do
  [[ -f "$f" ]] || { echo "missing input: $f" >&2; exit 1; }
done
mkdir -p "$OUT_DIR"

# ---- analyse the take: sentence gap and end of speech ----------------------------------
take_dur=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$SRC_TAKE")
mapfile -t sil < <(ffmpeg -hide_banner -nostats -i "$SRC_TAKE" -af silencedetect=n=-35dB:d=0.15 -f null - 2>&1 \
  | grep -oE 'silence_(start|end): [0-9.]+' | awk '{print $2}')
# sil = start1 end1 start2 end2 ...; first internal gap = sentence gap, a trailing start w/o
# end (or end == file end) = end of speech.
gap_start=${sil[0]:?no silence found in take}
gap_end=${sil[1]:?}
speech_end=$take_dur
if (( ${#sil[@]} >= 3 )); then speech_end=${sil[2]}; fi
# Keep 0.1 s of the natural gap on each side of the split for take 1.
p1_end=$(awk -v a="$gap_start" 'BEGIN{printf "%.3f", a+0.1}')
p2_start=$(awk -v b="$gap_end" 'BEGIN{printf "%.3f", b-0.1}')
speech_end=$(awk -v e="$speech_end" 'BEGIN{printf "%.3f", e+0.05}')

# ---- loudness: match part A to part B --------------------------------------------------
measure_i() {
  ffmpeg -hide_banner -nostats -i "$1" -vn -af loudnorm=print_format=json -f null - 2>&1 \
    | grep -oE '"input_i" : "[-0-9.]+"' | grep -oE '[-0-9.]+'
}
i_take=$(measure_i "$SRC_TAKE")
i_video=$(measure_i "$SRC_VIDEO")
gain_db=$(awk -v a="$i_video" -v b="$i_take" 'BEGIN{printf "%.2f", a-b}')

# ---- part A duration ---------------------------------------------------------------------
a_dur=$(awk -v l="$LEAD_IN" -v p1="$p1_end" -v p2s="$p2_start" -v se="$speech_end" \
  -v tp="$TAKE1_PAUSE" -v g="$TAKE_GAP" -v t="$TAIL" 'BEGIN{
    take=se; t1=p1/0.93 + tp + (se-p2s)/0.93; t3=take/1.05;
    printf "%.3f", l + t1 + g + take + g + t3 + t }')

echo "take: gap ${gap_start}-${gap_end}, speech end ${speech_end}; loudness take ${i_take} LUFS, video ${i_video} LUFS -> gain ${gain_db} dB"
echo "part A duration: ${a_dur}s"

AFMT="aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=mono"
silence() { echo "anullsrc=r=48000:cl=mono,atrim=duration=$1,$AFMT"; }

FILTER="
[0:a]$AFMT,volume=${gain_db}dB,asplit=4[ta][tb][tc][td];
[ta]atrim=0:${p1_end},asetpts=N/SR/TB,atempo=0.93[t1a];
[tb]atrim=${p2_start}:${speech_end},asetpts=N/SR/TB,atempo=0.93[t1b];
[tc]atrim=0:${speech_end},asetpts=N/SR/TB[t2];
[td]atrim=0:${speech_end},asetpts=N/SR/TB,atempo=1.05[t3];
$(silence "$LEAD_IN")[s0]; $(silence "$TAKE1_PAUSE")[s1]; $(silence "$TAKE_GAP")[s2];
$(silence "$TAKE_GAP")[s3]; $(silence "$TAIL")[s4];
[s0][t1a][s1][t1b][s2][t2][s3][t3][s4]concat=n=9:v=0:a=1,atrim=duration=${a_dur},
  aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[aA];
[1:v]setpts=PTS-STARTPTS,scale=${W}:${H}:flags=lanczos,fps=${FPS},format=yuv420p,split=2[fw][bw0];
[bw0]reverse[bw];
[fw][bw]concat=n=2:v=1:a=0,loop=loop=-1:size=32767,trim=duration=${a_dur},setpts=PTS-STARTPTS,
  fade=t=in:st=0:d=0.4,setsar=1[vA];
[2:v]scale=${W}:${H}:flags=lanczos,fps=${FPS},format=yuv420p,setsar=1[vB];
[2:a]aresample=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[aB];
[vA][aA][vB][aB]concat=n=2:v=1:a=1[v][a]
"

tmp="$OUT.tmp.mp4"
rm -f "$tmp"
run ffmpeg -hide_banner -loglevel error -nostats -y \
  -i "$SRC_TAKE" \
  -ss "$LOOP_FROM" -to "$LOOP_TO" -i "$SRC_VIDEO" \
  -i "$SRC_VIDEO" \
  -filter_complex "$FILTER" -map "[v]" -map "[a]" \
  -c:v libx264 -preset slow -crf "$CRF" -pix_fmt yuv420p -profile:v high -g 60 \
  -c:a aac -b:a 128k -ar 48000 -ac 2 \
  -movflags +faststart "$tmp"
mv -f "$tmp" "$OUT"

ffprobe -v error -show_entries format=duration,size -of default=nw=1 "$OUT"
echo "wrote $OUT"
