#!/usr/bin/env python3
"""Cuts the Cutroom captures into per-card clips for the Remotion composition.

    python3 -I video/prep.py CAPTURE_DIR PUBLIC_DIR

Adapted from openui-excel's video/prep.py. CAPTURE_DIR has one folder per beat written by
video/capture/beats.mjs: CDP screencast frames (3840x2160 for the 1920x1080 CSS viewport),
frames.txt (frame number, screencast timestamp) and events.jsonl (glides, presses, marks).

For every beat in src/timeline.json the segments [raw from, raw to, rate] are applied: the
frames become a 30 fps stream, each segment is trimmed and sped up by its rate, and each card's
region is cropped and scaled to about the size the film shows it. Nothing is drawn onto the
footage. Beat start times in the film follow the sequence (with a short overlap for the
cross-blur), and the voice-over cues become absolute times. Everything lands in
PUBLIC_DIR/props.json; mix.py reads the cues from there.
"""
import json
import os
import subprocess
import sys

cap, public = sys.argv[1:3]
here = os.path.dirname(os.path.abspath(__file__))
TL = json.load(open(os.path.join(here, "src", "timeline.json")))
foot = os.path.join(public, "footage")
os.makedirs(foot, exist_ok=True)
DPR = TL["dpr"]
LIMIT = ["nice", "-n", "10"]
if subprocess.run(["systemd-run", "--user", "--scope", "-q", "true"], capture_output=True).returncode == 0:
    LIMIT = ["systemd-run", "--user", "--scope", "-q", "-p", "CPUQuota=200%", "-p", "MemoryMax=3G", "nice", "-n", "10"]


def even(v):
    return int(round(v / 2.0)) * 2


def frames(beat):
    d = os.path.join(cap, beat)
    rows = [line.split() for line in open(os.path.join(d, "frames.txt"))]
    ts = [float(r[1]) for r in rows]
    events = [json.loads(line) for line in open(os.path.join(d, "events.jsonl"))]
    stop = next(e["t"] for e in events if e["type"] == "stop")
    lst = os.path.join(d, "list.txt")
    with open(lst, "w") as f:
        for i, (n, t) in enumerate(zip([r[0] for r in rows], ts)):
            nxt = ts[i + 1] if i + 1 < len(ts) else max(stop, t + 0.04)
            f.write(f"file 'f{int(n):06d}.jpg'\nduration {max(nxt - t, 0.001):.6f}\n")
        f.write(f"file 'f{int(rows[-1][0]):06d}.jpg'\n")
    return lst, ts[0], events


def mapper(segs):
    def m(t):
        acc = 0.0
        for a, b, r in segs:
            if t < a:
                return acc
            if t <= b:
                return acc + (t - a) / r
            acc += (b - a) / r
        return acc
    return m


only = set(sys.argv[3].split(",")) if len(sys.argv) > 3 else None
old = json.load(open(os.path.join(public, "props.json"))) if only and os.path.exists(os.path.join(public, "props.json")) else {}
props, at, prev_end = {"beats": {}, "order": []}, 0.0, 0.0
for item in TL["seq"]:
    bid = item["id"]
    if "card" in item:
        start = max(0.0, prev_end - TL["overlap"]) if props["order"] else 0.0
        props["beats"][bid] = {"at": round(start, 3), "dur": item["card"], "card": True}
        props["order"].append(bid)
        prev_end = start + item["card"]
        continue
    segs = item["segs"]
    dur = sum((b - a) / r for a, b, r in segs)
    start = prev_end if item.get("join") else max(0.0, prev_end - TL["overlap"])
    lst, t0, events = frames(bid)
    m = mapper(segs)
    clips = {}
    for card, (rect, show) in item["cards"].items():
        out = os.path.join(foot, f"{bid}-{card}.mp4")
        x, y, w, h = [v * DPR for v in rect]
        k = show * 1.08 / w
        ow, oh = even(w * k), even(h * k)
        if only is None or bid in only or not os.path.exists(out):
            parts = "".join(f"[s{i}]trim=start={a}:end={b},setpts=(PTS-STARTPTS)/{r}[t{i}];" for i, (a, b, r) in enumerate(segs))
            graph = (f"[0:v]fps=30,crop={w}:{h}:{x}:{y},scale={ow}:{oh}:flags=lanczos,split={len(segs)}" + "".join(f"[s{i}]" for i in range(len(segs))) + ";"
                     + parts + "".join(f"[t{i}]" for i in range(len(segs))) + f"concat=n={len(segs)}:v=1:a=0,fps=30[o]")
            subprocess.run(LIMIT + ["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", lst,
                                    "-filter_complex", graph, "-map", "[o]", "-an", "-c:v", "libx264", "-preset", "medium",
                                    "-crf", "14", "-g", "15", "-pix_fmt", "yuv420p", out], check=True)
        got = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out],
                                   capture_output=True, text=True, check=True).stdout)
        clips[card] = {"src": f"footage/{bid}-{card}.mp4", "w": ow, "h": oh, "dur": got, "rect": rect}
        print(f"{bid}-{card}: {ow}x{oh}, {got:.2f} s (planned {dur:.2f} s)")
    ev = []
    for e in events:
        if e["type"] in ("start", "stop"):
            continue
        t = e["t"] - t0
        o = {"t": round(m(t), 3), "type": e["type"], "raw": round(t, 3)}
        if e["type"] == "glide":
            o.update({"dur": e["dur"], "from": e["from"], "to": e["to"], "label": e.get("label", "")})
            # glides in the log list the planned duration; the real one ends at the next press/glide
            o["end"] = round(m(t + e["dur"]), 3)
        elif e["type"] in ("press", "release"):
            o.update({"x": e["x"], "y": e["y"], "label": e.get("label", "")})
        elif e["type"] == "mark":
            o.update({"id": e["id"]})
        ev.append(o)
    # a glide really lasts until the next event that moved the pointer (CDP steps run slow)
    for i, o in enumerate(ev):
        if o["type"] == "glide":
            nxt = next((p for p in ev[i + 1:] if p["type"] in ("press", "glide", "release")), None)
            if nxt and nxt["t"] > o["t"]:
                o["end"] = nxt["t"] if nxt["type"] != "glide" else min(o["end"], nxt["t"])
    first = json.loads(open(os.path.join(cap, bid, "events.jsonl")).readline())
    props["beats"][bid] = {"at": round(start, 3), "dur": round(dur, 3), "segs": segs, "clips": clips, "events": ev, "mouse": first.get("mouse")}
    props["order"].append(bid)
    prev_end = start + dur

props["duration"] = round(prev_end, 3)
props["vo"] = {k: round(props["beats"][b]["at"] + off, 3) for k, (b, off) in TL["vo"].items()}
json.dump(props, open(os.path.join(public, "props.json"), "w"), indent=1)
print("film", props["duration"], "s;", " ".join(f"{b}@{props['beats'][b]['at']:.2f}" for b in props["order"]))
