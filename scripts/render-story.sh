#!/usr/bin/env bash
# The Cutroom story video in one command: demo-out/cutroom-story.mp4 (about 73 s, 1920x1080,
# 30 fps, H.264 + AAC, voice-over and music), a CRF 16 master next to it, and review frames.
# Adapted from openui-excel's scripts/render-story.sh.
#
#   ./scripts/render-story.sh                          # every step after the capture
#   STEPS="render mix frames" ./scripts/render-story.sh
#
# The footage is captured first, from the running app (dev server + a Chrome with WebGPU and
# --remote-debugging-port=9334), with video/capture/ (daemon.mjs, then beats.mjs <beat> for
# tighten, takes, pick, chapters, chapdrag, teaser, follow, save, tool). Frames land in
# $WORK/capture/<beat>/. Live model, so not run from here.
#
# Steps (scratch in WORK, default /tmp/cutroom-story; node_modules stays in video/, gitignored):
#   prep     video/prep.py: per-card clips cut from the screencast frames into video/public/
#   install  npm install in video/ (Remotion, Inter and JetBrains Mono from @fontsource)
#   vo       only if a line in video/vo/ is missing: Kokoro-82M (local TTS) speaks video/vo/lines.json
#   music    "Chill lofi inspired" by omfgdude (CC0, OpenGameArt; video/MUSIC.md), sha256 checked
#   render   Remotion renders video/src (headless Chromium, --muted)
#   mix      video/mix.py: voice -22 LUFS per line, bed -28 LUFS ducked, -16 LUFS integrated
#   frames   one review frame every 2 s and a contact sheet
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/.." && pwd)"
cd "$root"
WORK="${WORK:-/tmp/cutroom-story}"
STEPS="${STEPS:-prep install vo music render mix frames}"
OUT="$root/demo-out/cutroom-story.mp4"
MASTER="$root/demo-out/cutroom-story-master.mp4"
mkdir -p "$WORK" "$root/demo-out"
LIMIT=(nice -n 10)
if systemd-run --user --scope -q true 2>/dev/null; then
  LIMIT=(systemd-run --user --scope -q -p CPUQuota=200% -p MemoryMax=3G nice -n 10)
fi
step() { [[ " $STEPS " == *" $1 "* ]]; }

if step prep; then
  echo "== prep"
  python3 -I video/prep.py "$WORK/capture" video/public
fi

if step install; then
  echo "== install"
  [ -d video/node_modules/remotion ] || (cd video && nice -n 10 npm install --no-audit --no-fund)
  mkdir -p video/public/fonts
  cp video/node_modules/@fontsource/inter/files/inter-latin-{400,500,600,700}-normal.woff2 \
     video/node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-{400,500}-normal.woff2 video/public/fonts/
fi

if step vo; then
  missing=$(python3 -I -c 'import json,os,sys; d=sys.argv[1]; print(" ".join(k for k in json.load(open(d+"/lines.json")) if not os.path.exists(f"{d}/{k}.flac")))' video/vo)
  if [ -n "$missing" ]; then
    echo "== vo ($missing)"
    [ -x "$WORK/venv/bin/python" ] || { python3 -m venv "$WORK/venv" && "$WORK/venv/bin/pip" install -q kokoro-onnx soundfile; }
    mkdir -p "$WORK/kokoro"
    base=https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0
    for f in kokoro-v1.0.onnx voices-v1.0.bin; do
      [ -s "$WORK/kokoro/$f" ] || curl -fsSL -o "$WORK/kokoro/$f" "$base/$f"
    done
    "${LIMIT[@]}" "$WORK/venv/bin/python" video/vo/make_vo.py "$WORK/kokoro" af_heart
  fi
fi

MUSIC="$WORK/music/ChillLofiR_0.mp3"
if step music; then
  echo "== music"
  mkdir -p "$WORK/music"
  [ -s "$MUSIC" ] || curl -fsSL -o "$MUSIC" https://opengameart.org/sites/default/files/ChillLofiR_0.mp3
  echo "1796a480e3db0c02d5e58059b2ae7cfbeab344f95e0443496790da022cbe91b5  $MUSIC" | sha256sum -c --quiet
fi

if step render; then
  echo "== render"
  (cd video && "${LIMIT[@]}" npx remotion render src/index.ts story "$WORK/story-silent.mp4" \
    --props public/props.json --codec h264 --crf 16 --x264-preset slow --pixel-format yuv420p --muted \
    --concurrency "${CONCURRENCY:-1}" --offthreadvideo-cache-size-in-bytes 300000000 \
    --offthreadvideo-video-threads 2 --timeout 120000 ${FRAMES:+--frames "$FRAMES"} --log error)
fi

if step mix; then
  echo "== mix"
  "${LIMIT[@]}" python3 -I video/mix.py "$WORK/story-silent.mp4" "$MUSIC" "$MASTER" "$WORK/mix"
  # ponytail: the CRF 16 master is for uploading; the CRF 21 copy is the one to share.
  "${LIMIT[@]}" ffmpeg -nostdin -v error -y -i "$MASTER" -map 0 -c:v libx264 -preset slow -crf 21 \
    -pix_fmt yuv420p -c:a copy -movflags +faststart "$OUT"
fi

if step frames; then
  echo "== frames"
  frames="$root/demo-out/story-frames"
  rm -rf "$frames" && mkdir -p "$frames"
  "${LIMIT[@]}" ffmpeg -nostdin -v error -i "$OUT" -vf "fps=1/2,scale=480:-1" -q:v 3 -start_number 0 "$frames/t%02d.jpg"
  "${LIMIT[@]}" ffmpeg -nostdin -v error -y -pattern_type glob -i "$frames/t*.jpg" -vf "tile=6x7:padding=6:color=black" -frames:v 1 "$frames/contact.jpg"
  ls "$frames" | wc -l | xargs echo "review frames:"
fi
d=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$OUT" 2>/dev/null || echo "?")
echo "==> $OUT ($d s)"
