"use client";

// Media parts: real players of source ranges, stills, waveforms, trim handles, a transcript strip with draggable
// boundaries and the before/after switch. All read media straight from the project's files.

import { useStateField } from "@openuidev/react-lang";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/utils/ui";
import { useDock } from "./dock-context";
import { asClip, type ClipLike, useHost } from "./host";
import { fmtSecs, fmtTime } from "./model";

type R = { props: Record<string, any>; renderNode: (v: unknown) => ReactNode };

// ---------- players and sync groups ----------

type Member = { video: HTMLVideoElement; clip: ClipLike; setPlaying: (p: boolean) => void };
const groups = new Map<string, Set<Member>>();

function groupOf(name: string) {
	let g = groups.get(name);
	if (!g) groups.set(name, (g = new Set()));
	return g;
}

function playMember(m: Member) {
	m.video.currentTime = m.clip.start;
	void m.video.play().catch(() => {});
	m.setPlaying(true);
}
function stopMember(m: Member) {
	m.video.pause();
	m.video.currentTime = m.clip.start;
	m.setPlaying(false);
}

export function PlayerView({ props }: R) {
	const host = useHost();
	const clip = asClip(props.clip);
	const url = host.mediaUrl(clip?.assetId ?? host.primary());
	const ref = useRef<HTMLVideoElement>(null);
	const [playing, setPlaying] = useState(false);
	const [t, setT] = useState(0);
	const memberRef = useRef<Member | null>(null);
	const group = typeof props.group === "string" && props.group ? props.group : null;
	const hoverMode = props.mode === "hover";
	const docked = !!useDock();

	useEffect(() => {
		const v = ref.current;
		if (!v || !clip) return;
		const m: Member = { video: v, clip, setPlaying };
		memberRef.current = m;
		const g = group ? groupOf(group) : null;
		g?.add(m);
		const onTime = () => {
			setT(v.currentTime - clip.start);
			if (v.currentTime >= clip.end - 0.03) {
				v.currentTime = clip.start;
				if (hoverMode && v.muted) return;
			}
		};
		v.addEventListener("timeupdate", onTime);
		return () => {
			v.removeEventListener("timeupdate", onTime);
			g?.delete(m);
		};
	}, [clip?.start, clip?.end, url, group, hoverMode]); // eslint-disable-line react-hooks/exhaustive-deps

	if (!clip || !url) return <div className="bg-accent aspect-video w-full animate-pulse rounded-sm" />;

	const members = () => (group ? [...groupOf(group)] : memberRef.current ? [memberRef.current] : []);
	const toggle = (e: React.MouseEvent) => {
		e.stopPropagation();
		const all = members();
		if (playing) all.forEach(stopMember);
		else all.forEach(playMember);
	};
	const dur = clip.end - clip.start;
	return (
		<div
			// in the dock a player is a 16:9 thumbnail-sized monitor, so a whole card fits the dock's height
			className={cn("group/player relative overflow-hidden rounded-sm bg-black", docked && "mx-auto w-full max-w-[232px]")}
			onMouseEnter={() => {
				const v = ref.current;
				if (!v) return;
				for (const m of members()) m.video.muted = m.video !== v;
				v.muted = false;
				if (hoverMode && !playing && memberRef.current) playMember(memberRef.current);
			}}
			onMouseLeave={() => {
				const v = ref.current;
				if (!v) return;
				v.muted = true;
				if (hoverMode && memberRef.current) stopMember(memberRef.current);
			}}
		>
			<video ref={ref} src={`${url}#t=${(clip.start + Math.min(0.6, (clip.end - clip.start) / 3)).toFixed(2)}`} muted playsInline preload="metadata" className={cn("aspect-video w-full object-contain", !docked && "max-h-64")} />
			<button
				type="button"
				onClick={toggle}
				aria-label={playing ? "Stop" : group ? "Play all in sync" : "Play"}
				className="absolute inset-x-0 bottom-0 flex items-center gap-2 bg-gradient-to-t from-black/80 to-transparent px-2 pt-6 pb-1.5 text-left text-[11px] text-white"
			>
				<span className="grid size-5 place-items-center rounded-full bg-white/20" aria-hidden>
					{playing ? "■" : "▶"}
				</span>
				<span className="min-w-0 flex-1 truncate font-medium">{typeof props.label === "string" ? props.label : clip.label ?? fmtTime(clip.start)}</span>
				<span className="shrink-0 tabular-nums opacity-80">
					{playing ? `${Math.max(0, t).toFixed(1)}s` : fmtSecs(dur)}
				</span>
			</button>
			{playing && <div className="bg-primary absolute bottom-0 left-0 h-0.5" style={{ width: `${Math.min(100, (Math.max(0, t) / dur) * 100)}%` }} />}
			{group && <span className="absolute top-1.5 left-1.5 rounded-sm bg-black/60 px-1 text-[10px] text-white/80 opacity-0 transition-opacity group-hover/player:opacity-100">🔊 hover to listen</span>}
		</div>
	);
}

export function ThumbView({ props }: R) {
	const host = useHost();
	const clip = asClip(props.at);
	const at = typeof props.at === "number" ? props.at : (clip?.start ?? 0);
	const url = host.mediaUrl(clip?.assetId ?? host.primary());
	if (!url) return <div className="bg-accent aspect-video w-full rounded-sm" />;
	return (
		<div className="relative overflow-hidden rounded-sm bg-black">
			<video src={`${url}#t=${(at + 0.05).toFixed(2)}`} muted playsInline preload="metadata" className="pointer-events-none aspect-video w-full object-cover" />
			{props.label != null && <span className="absolute right-1 bottom-1 rounded-sm bg-black/70 px-1 font-mono text-[10px] text-white">{String(props.label)}</span>}
		</div>
	);
}

// ---------- waveform drawing ----------

function usePeaks(assetId: string | null, from: number, to: number, buckets: number) {
	const host = useHost();
	const [peaks, setPeaks] = useState<Float32Array | null>(null);
	useEffect(() => {
		let live = true;
		if (!assetId || !(to > from)) return;
		host.audio(assetId).then((a) => {
			if (!live || !a) return;
			const out = new Float32Array(buckets);
			const s0 = Math.floor(from * a.sampleRate);
			const per = Math.max(1, Math.floor(((to - from) * a.sampleRate) / buckets));
			for (let b = 0; b < buckets; b++) {
				let m = 0;
				const base = s0 + b * per;
				for (let i = 0; i < per; i += 4) m = Math.max(m, Math.abs(a.samples[base + i] ?? 0));
				out[b] = m;
			}
			const max = Math.max(0.01, ...out);
			for (let b = 0; b < buckets; b++) out[b] /= max;
			setPeaks(out);
		});
		return () => {
			live = false;
		};
	}, [assetId, from, to, buckets, host]);
	return peaks;
}

function Bars({ peaks, className }: { peaks: Float32Array | null; className?: string }) {
	if (!peaks) return <div className={cn("bg-accent/60 absolute inset-0 animate-pulse", className)} />;
	const w = 100 / peaks.length;
	return (
		<svg className={cn("absolute inset-0 h-full w-full", className)} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
			{Array.from(peaks, (p, i) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: positional bars
				<rect key={i} x={i * w} y={50 - Math.max(1, p * 46)} width={w * 0.7} height={Math.max(2, p * 92)} className="fill-muted-foreground/60" />
			))}
		</svg>
	);
}

export function WaveformView({ props }: R) {
	const host = useHost();
	const clip = asClip(props.clip);
	const asset = clip?.assetId ?? host.primary();
	const peaks = usePeaks(asset, clip?.start ?? 0, clip?.end ?? 0, 160);
	if (!clip) return <div className="bg-accent h-14 w-full animate-pulse rounded-sm" />;
	const len = clip.end - clip.start;
	return (
		<div className="flex flex-col gap-1">
			<div className="bg-accent/30 relative h-14 overflow-hidden rounded-sm border">
				<Bars peaks={peaks} />
				{(clip.cuts ?? []).map((c) => (
					<div
						key={`${c.start}-${c.end}`}
						className="bg-destructive/25 border-destructive/60 absolute inset-y-0 border-x"
						style={{ left: `${((c.start - clip.start) / len) * 100}%`, width: `${((c.end - c.start) / len) * 100}%` }}
						title={`Cut ${fmtSecs(c.end - c.start)}`}
					/>
				))}
			</div>
			<div className="text-muted-foreground flex justify-between font-mono text-[10px]">
				<span>{fmtTime(clip.start)}</span>
				<span>{(clip.cuts ?? []).length ? `${clip.cuts!.length} cuts shaded` : ""}</span>
				<span>{fmtTime(clip.end)}</span>
			</div>
		</div>
	);
}

// ---------- trim handles ----------

type Trims = Record<string, { start: number; end: number }>;

export function TrimStripView({ props }: R) {
	const host = useHost();
	const field = useStateField<Trims>("trims", props.trims);
	const clip = asClip(props.clip);
	const ctx = Number(props.context ?? 2);
	const id = clip?.id ?? (clip ? `${clip.start}` : "");
	const winFrom = clip ? Math.max(0, clip.start - ctx) : 0;
	const winTo = clip ? clip.end + ctx : 1;
	const peaks = usePeaks(clip?.assetId ?? host.primary(), winFrom, winTo, 90);
	const saved = (field.value && typeof field.value === "object" ? (field.value as Trims)[id] : undefined) ?? null;
	const [local, setLocal] = useState<{ start: number; end: number } | null>(null);
	const box = useRef<HTMLDivElement>(null);
	const drag = useRef<"start" | "end" | null>(null);
	if (!clip) return null;
	const cur = local ?? saved ?? { start: clip.start, end: clip.end };
	const span = winTo - winFrom;
	const pct = (t: number) => `${((t - winFrom) / span) * 100}%`;
	const at = (clientX: number) => {
		const r = box.current!.getBoundingClientRect();
		return Math.round((winFrom + ((clientX - r.left) / r.width) * span) * 10) / 10;
	};
	const onMove = (e: React.PointerEvent) => {
		if (!drag.current) return;
		const t = at(e.clientX);
		setLocal(drag.current === "start" ? { start: Math.max(winFrom, Math.min(t, cur.end - 0.5)), end: cur.end } : { start: cur.start, end: Math.min(winTo, Math.max(t, cur.start + 0.5)) });
	};
	const onUp = () => {
		if (drag.current && local) field.setValue({ ...((field.value as Trims) ?? {}), [id]: local });
		drag.current = null;
		setLocal(null);
	};
	return (
		// biome-ignore lint/a11y/useKeyWithClickEvents: only stops a click on the trim strip from toggling an enclosing Pick
		// eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
		<div className="flex flex-col gap-1" onClick={(e) => e.stopPropagation()}>
			<div ref={box} className="bg-accent/30 relative h-9 touch-none overflow-hidden rounded-sm border select-none" onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={onUp}>
				<Bars peaks={peaks} />
				<div className="bg-background/70 absolute inset-y-0 left-0" style={{ width: pct(cur.start) }} />
				<div className="bg-background/70 absolute inset-y-0 right-0" style={{ left: pct(cur.end) }} />
				<div className="border-primary absolute inset-y-0 border-y-2" style={{ left: pct(cur.start), right: `calc(100% - ${pct(cur.end)})` }} />
				{(["start", "end"] as const).map((h) => (
					<div
						key={h}
						role="slider"
						tabIndex={0}
						aria-label={`Trim ${h}`}
						aria-valuenow={cur[h]}
						onPointerDown={(e) => {
							e.stopPropagation();
							(e.currentTarget.parentElement as HTMLElement).setPointerCapture(e.pointerId);
							drag.current = h;
						}}
						onKeyDown={(e) => {
							const d = e.key === "ArrowLeft" ? -0.1 : e.key === "ArrowRight" ? 0.1 : 0;
							if (!d) return;
							const next = { ...cur, [h]: Math.round((cur[h] + d) * 10) / 10 };
							if (next.end - next.start >= 0.5) field.setValue({ ...((field.value as Trims) ?? {}), [id]: next });
						}}
						className="bg-primary absolute inset-y-0 w-2 -translate-x-1/2 cursor-ew-resize rounded-sm"
						style={{ left: pct(cur[h]) }}
					/>
				))}
			</div>
			<div className="text-muted-foreground flex justify-between font-mono text-[10px]">
				<span>in {fmtTime(cur.start)}</span>
				<span className="text-foreground">{fmtSecs(cur.end - cur.start)}</span>
				<span>out {fmtTime(cur.end)}</span>
			</div>
		</div>
	);
}

// ---------- transcript strip ----------

type StripSeg = { id: number; tStart: number; tEnd: number; text: string };

export function TranscriptStripView({ props }: R) {
	const host = useHost();
	const field = useStateField<number[]>("bounds", props.bounds);
	const segs: StripSeg[] = (Array.isArray(props.segments) ? props.segments : []).filter((s: any) => s && Number.isFinite(s.tStart));
	const initial: number[] = Array.isArray(props.initial) ? props.initial.filter((x: unknown) => Number.isFinite(x)) : [];
	const bounds = Array.isArray(field.value) && field.value.length ? field.value : initial;
	useEffect(() => {
		if ((!Array.isArray(field.value) || !field.value.length) && initial.length) field.setValue(initial);
	}, [initial.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps
	const total = useMemo(() => Math.max(1, ...segs.map((s) => s.tEnd)), [segs]);
	const box = useRef<HTMLDivElement>(null);
	const [drag, setDrag] = useState<{ i: number; t: number; off: boolean } | null>(null);
	const snap = (t: number) => {
		const near = segs.reduce<{ d: number; t: number }>((b, s) => (Math.abs(s.tStart - t) < b.d ? { d: Math.abs(s.tStart - t), t: s.tStart } : b), { d: 0.8, t });
		return Math.round(near.t * 100) / 100;
	};
	const tAt = (x: number) => {
		const r = box.current!.getBoundingClientRect();
		return Math.max(0, Math.min(total, ((x - r.left) / r.width) * total));
	};
	const shown = drag ? bounds.map((b, i) => (i === drag.i ? drag.t : b)) : bounds;
	if (!segs.length) return <div className="bg-accent h-20 animate-pulse rounded-md" />;
	return (
		<div className="flex flex-col gap-1.5">
			<div
				ref={box}
				className="bg-accent/30 relative h-20 touch-none rounded-md border select-none"
				onPointerMove={(e) => {
					if (!drag) return;
					const r = box.current!.getBoundingClientRect();
					setDrag({ ...drag, t: snap(tAt(e.clientX)), off: e.clientY < r.top - 30 || e.clientY > r.bottom + 30 });
				}}
				onPointerUp={() => {
					if (!drag) return;
					const next = drag.off && drag.i !== 0 ? bounds.filter((_, i) => i !== drag.i) : bounds.map((b, i) => (i === drag.i ? (i === 0 ? 0 : drag.t) : b));
					field.setValue([...new Set(next)].sort((a, b) => a - b));
					setDrag(null);
				}}
				onDoubleClick={(e) => {
					const t = snap(tAt(e.clientX));
					if (bounds.every((b) => Math.abs(b - t) > 2)) field.setValue([...bounds, t].sort((a, b) => a - b));
				}}
			>
				{segs.map((s) => (
					<button
						key={s.id}
						type="button"
						title={`${fmtTime(s.tStart)} ${s.text}`}
						onClick={() => host.seek(s.tStart)}
						className="bg-background hover:bg-primary/10 absolute top-2 bottom-2 overflow-hidden rounded-sm border px-1 pt-0.5 text-left text-[10px] leading-snug"
						style={{ left: `${(s.tStart / total) * 100}%`, width: `calc(${((s.tEnd - s.tStart) / total) * 100}% - 1px)` }}
					>
						{(s.tEnd - s.tStart) / total > 0.08 && <span className="line-clamp-4 break-words">{s.text}</span>}
					</button>
				))}
				{shown.map((b, i) => (
					<div
						// biome-ignore lint/suspicious/noArrayIndexKey: boundaries are positional
						key={i}
						role="slider"
						tabIndex={0}
						aria-label={`Chapter ${i + 1} start`}
						aria-valuenow={b}
						onPointerDown={(e) => {
							if (i === 0) return;
							box.current?.setPointerCapture(e.pointerId);
							setDrag({ i, t: b, off: false });
						}}
						className={cn("absolute -top-1 -bottom-1 z-10 w-3 -translate-x-1/2", i === 0 ? "cursor-default" : "cursor-ew-resize", drag?.i === i && drag.off && "opacity-30")}
						style={{ left: `${(b / total) * 100}%` }}
					>
						<div className="bg-caution mx-auto h-full w-0.5" />
						<span className="bg-caution text-caution-foreground absolute -top-2 left-1/2 -translate-x-1/2 rounded-sm px-1 text-[9px] font-bold">{i + 1}</span>
					</div>
				))}
			</div>
			<p className="text-muted-foreground text-[11px]">Drag a marker to move a chapter, double-click to add one, drag a marker off the strip to remove it.</p>
		</div>
	);
}

// ---------- before / after ----------

export function BeforeAfterView({ props }: R) {
	const host = useHost();
	const field = useStateField<string>("mode", props.mode);
	const mode = field.value === "before" ? "before" : "after";
	return (
		<div className="flex flex-col gap-1">
			<span className="text-muted-foreground text-[11px]">Timeline shows</span>
			<div className="bg-accent flex w-fit gap-0.5 rounded-md p-0.5" role="radiogroup" aria-label="Before or after">
				{(["before", "after"] as const).map((m) => (
					<button
						key={m}
						type="button"
						role="radio"
						aria-checked={mode === m}
						onClick={() => {
							field.setValue(m);
							host.setBefore(m === "before");
						}}
						className={cn("rounded-sm px-3 py-1 text-xs font-medium capitalize", mode === m ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground")}
					>
						{m}
					</button>
				))}
			</div>
		</div>
	);
}
