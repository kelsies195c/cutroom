// Cutroom's tools: the Query and Mutation functions generated screens call. They run in the browser against an
// EditorPort (the real one wraps EditorCore; tests use a fake). Every edit.* tool updates one layer of the preview
// and re-shows the composed plan on the real timeline, so several edits on one screen stack (cleanup + chapters).

import {
	assembleStoryboard,
	type Aspect,
	chaptersText,
	complementOf,
	composePlan,
	detectSilences,
	findFillers,
	fmtSecs,
	fmtTime,
	type Gap,
	type Layers,
	mapSegments,
	type Moment,
	momentsFromIds,
	type Plan,
	pickTeaserShots,
	type Range,
	round2,
	searchSegments,
	type Seg,
	type Sequence,
	seqDuration,
	type Shot,
	shotsFromIds,
	spanToSource,
	suggestChapters,
	toSource,
	type TakeGroup,
	findTakes,
	toTimeline,
	type Trim,
} from "./model";

export type BaseState = { seq: Sequence; primary: string | null };
export type AssetInfo = { id: string; name: string; type: string; durationSec: number; transcribed: boolean };

export interface EditorPort {
	/** The committed main sequence (while previewing: the sequence from before the preview). */
	base(): BaseState;
	transcript(assetId: string): Promise<Seg[] | null>;
	audio(assetId: string): Promise<{ samples: Float32Array; sampleRate: number } | null>;
	/** The selected clips' extent on the timeline, in seconds. */
	selection(): { from: number; to: number } | null;
	/** Show a plan on the real timeline (null = show the base). Starts a preview session if none is open. */
	preview(plan: Plan | null): void;
	apply(): boolean;
	discard(): boolean;
	isPreviewing(): boolean;
	tracks(): { name: string; type: string; count: number }[];
	assets(): AssetInfo[];
}

/** A segment on the base timeline: stable id, source times, timeline times and its media file. */
export type BaseSeg = Seg & { assetId: string; tStart: number; tEnd: number };

type Args = Record<string, unknown>;
const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && !Number.isNaN(+v) ? +v : d);
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === "string" || typeof x === "number").map(String) : []);
const nums = (v: unknown) => (Array.isArray(v) ? v.map((x) => num(x, Number.NaN)).filter((x) => Number.isFinite(x)) : []);

export function createTools(port: EditorPort, opts: { landDelayMs?: number } = {}) {
	let layers: Layers = {};
	let showingBefore = false;
	const silenceCache = new Map<string, Gap[]>();
	const momentCache = new Map<string, Moment & { assetId: string }>();
	let takeGroups: (TakeGroup & { assetId: string })[] = [];
	let chapterSuggestion: { boundaries: number[]; titles: string[] } | null = null;
	let searching: Promise<unknown> | null = null;
	const titleAt = new Map<number, string>();
	let landing: ReturnType<typeof setTimeout> | null = null;
	const landDelay = opts.landDelayMs ?? 380;
	const listeners = new Set<() => void>();

	const plan = () => composePlan(port.base().seq, layers);
	const show = () => {
		if (!showingBefore) port.preview(plan());
		listeners.forEach((fn) => fn());
	};
	const reset = () => {
		layers = {};
		showingBefore = false;
		if (landing) clearTimeout(landing);
		listeners.forEach((fn) => fn());
	};

	async function baseSegs(): Promise<BaseSeg[]> {
		const { seq } = port.base();
		const ids = [...new Set(seq.map((r) => r.assetId))];
		const out: BaseSeg[] = [];
		for (const id of ids) {
			const segs = await port.transcript(id);
			if (segs) for (const s of mapSegments(seq, segs, id)) out.push({ ...s, assetId: id });
		}
		return out.sort((a, b) => a.tStart - b.tStart).map((s, i) => ({ ...s, id: i }));
	}

	/** Base segments re-placed on the timeline as currently edited (cuts and storyboard applied). */
	async function currentSegs(): Promise<BaseSeg[]> {
		const segs = await baseSegs();
		const main = plan().main;
		const out: BaseSeg[] = [];
		for (const s of segs) {
			const placed = mapSegments(main, [s], s.assetId)[0];
			if (placed) out.push({ ...s, tStart: placed.tStart, tEnd: placed.tEnd });
		}
		return out.sort((a, b) => a.tStart - b.tStart);
	}

	async function resolveRange(range: unknown): Promise<{ from: number; to: number }> {
		const dur = seqDuration(port.base().seq);
		if (range && typeof range === "object") {
			const r = range as { from?: unknown; to?: unknown; first?: unknown; last?: unknown };
			if (r.last !== undefined) return { from: Math.max(0, dur - num(r.last, dur)), to: dur };
			if (r.first !== undefined) return { from: 0, to: Math.min(dur, num(r.first, dur)) };
			const from = Math.max(0, Math.min(dur, num(r.from, 0)));
			return { from, to: Math.max(from, Math.min(dur, num(r.to, dur))) };
		}
		if (range === "selection") return port.selection() ?? { from: 0, to: dur };
		if (range === "intro") {
			const segs = await baseSegs();
			// ponytail: intro = first ~30% (10–30 s), ending where the next line starts; chapters would be smarter
			const target = Math.min(30, Math.max(10, dur * 0.3));
			const next = segs.find((s) => s.tStart >= target);
			return { from: 0, to: round2(Math.min(dur, next ? next.tStart : target)) };
		}
		return { from: 0, to: dur };
	}

	async function gapsOnBase(minGap: number, threshold?: number) {
		const { seq } = port.base();
		const out: (Gap & { assetId: string; tStart: number; tEnd: number })[] = [];
		for (const id of [...new Set(seq.map((r) => r.assetId))]) {
			const key = `${id}|${minGap}|${threshold ?? ""}`;
			let gaps = silenceCache.get(key);
			if (!gaps) {
				const audio = await port.audio(id);
				gaps = audio ? detectSilences(audio.samples, audio.sampleRate, { minGap, thresholdDb: threshold }) : [];
				silenceCache.set(key, gaps);
			}
			for (const g of gaps) {
				const a = toTimeline(seq, id, g.start);
				const b = toTimeline(seq, id, g.end);
				if (a !== null && b !== null && b - a > 0.05) out.push({ ...g, assetId: id, tStart: round2(a), tEnd: round2(b) });
			}
		}
		return out.sort((x, y) => x.tStart - y.tStart).map((g, i) => ({ ...g, id: `c${i + 1}` }));
	}

	const toClip = (r: { start: number; end: number; assetId?: string }, primary: string | null): Range => ({
		assetId: r.assetId ?? primary ?? "",
		start: r.start,
		end: r.end,
	});

	async function search(query: unknown, pick: unknown, limit: unknown) {
		const segs = await baseSegs();
		const ids = nums(pick);
		const found = ids.length ? momentsFromIds(segs, ids) : searchSegments(segs, String(query ?? ""), { limit: num(limit, 6) });
		momentCache.clear();
		const moments = found.map((m) => {
			// Moments are in source time of the file their first segment belongs to.
			const seg = segs.find((s) => s.id === m.segIds[0])!;
			const at = toTimeline(port.base().seq, seg.assetId, m.start) ?? seg.tStart;
			const full = { ...m, assetId: seg.assetId, timeLabel: fmtTime(at), durationLabel: fmtSecs(m.end - m.start) };
			momentCache.set(m.id, full);
			return full;
		});
		const q = String(query ?? "").trim();
		return {
			moments,
			ids: moments.map((m) => m.id),
			count: moments.length,
			summary: moments.length ? `${moments.length} moment${moments.length > 1 ? "s" : ""} about “${q}”` : `Nothing about “${q}” in the transcript`,
		};
	}

	const tools: Record<string, (args: Args) => Promise<unknown>> = {
		"transcript.segments": async ({ range }) => {
			const r = await resolveRange(range);
			const segs = (await currentSegs()).filter((s) => s.tEnd > r.from && s.tStart < r.to);
			return {
				segments: segs.map((s) => ({ id: s.id, start: s.start, end: s.end, tStart: s.tStart, tEnd: s.tEnd, text: s.text, assetId: s.assetId, timeLabel: fmtTime(s.tStart) })),
				count: segs.length,
				durationSec: round2(seqDuration(plan().main)),
				summary: segs.length ? `${segs.length} lines · ${fmtTime(seqDuration(plan().main))}` : "No transcript yet",
			};
		},

		"transcript.search": ({ query, pick, limit }) => {
			// edit.clips on the same screen may ask for "all" before this has finished: it waits for it
			searching = search(query, pick, limit);
			return searching;
		},

		"audio.silences": async ({ minGap, threshold, range }) => {
			const r = await resolveRange(range);
			const gaps = (await gapsOnBase(num(minGap, 0.5), typeof threshold === "number" ? threshold : undefined)).filter((g) => g.tStart >= r.from - 0.05 && g.tEnd <= r.to + 0.05);
			const totalSec = round2(gaps.reduce((t, g) => t + g.dur, 0));
			return {
				gaps: gaps.map((g) => ({ id: g.id, start: g.start, end: g.end, dur: g.dur, label: `${fmtTime(g.tStart)} · ${fmtSecs(g.dur)}` })),
				count: gaps.length,
				totalSec,
				summary: `${gaps.length} pauses, ${fmtSecs(totalSec)} in total`,
			};
		},

		"takes.find": async ({ phrase }) => {
			const segs = await baseSegs();
			// Takes are found per file, in source time.
			takeGroups = [];
			for (const id of [...new Set(segs.map((s) => s.assetId))]) {
				const own = segs.filter((s) => s.assetId === id).map((s) => ({ id: s.id, start: s.start, end: s.end, text: s.text, words: s.words }));
				for (const g of findTakes(own, { phrase: typeof phrase === "string" ? phrase : undefined })) takeGroups.push({ ...g, assetId: id });
			}
			const g = takeGroups[0];
			if (!g) return { takes: [], bestId: "", line: "", count: 0, summary: "No repeated takes found in this video" };
			const best = g.takes.find((t) => t.best)!;
			return {
				takes: g.takes.map((t) => ({ ...t, assetId: g.assetId })),
				bestId: g.bestId,
				line: g.line,
				count: g.takes.length,
				summary: `${g.takes.length} takes of “${g.line.length > 48 ? `${g.line.slice(0, 46)}…` : g.line}” · ${best.label} is the cleanest`,
			};
		},

		"chapters.suggest": async ({ count, pick, internal }) => {
			// chapters are made on the input timeline; markers are anchored to the source so later cuts carry them
			const segs = await baseSegs();
			const dur = seqDuration(port.base().seq);
			let res: { boundaries: number[]; titles: string[] };
			const picks = Array.isArray(pick) ? (pick as { id?: unknown; at?: unknown; title?: unknown }[]).filter((p) => p && typeof p === "object") : [];
			// id = segment id; at = timeline seconds, snapped to the nearest segment start
			const startOf = (p: { id?: unknown; at?: unknown }) => {
				if (p.id !== undefined) return segs.find((s) => s.id === num(p.id, -1))?.tStart;
				const at = num(p.at, Number.NaN);
				if (!Number.isFinite(at) || !segs.length) return undefined;
				return segs.reduce((b, s) => (Math.abs(s.tStart - at) < Math.abs(b.tStart - at) ? s : b)).tStart;
			};
			if (picks.length >= 2) {
				const rows = picks
					.map((p) => ({ t: startOf(p), title: String(p.title ?? "").trim() }))
					.filter((p): p is { t: number; title: string } => typeof p.t === "number")
					.sort((a, b) => a.t - b.t);
				// a first pick within the opening seconds is the start; an "Intro" chapter that short is useless
				if (rows.length && rows[0].t > 5) rows.unshift({ t: 0, title: "Intro" });
				if (rows.length) rows[0].t = 0;
				res = { boundaries: rows.map((r) => round2(r.t)), titles: rows.map((r) => r.title) };
			} else res = suggestChapters(segs, dur, typeof count === "number" ? count : undefined);
			if (!internal) {
				chapterSuggestion = res;
				res.boundaries.forEach((b, i) => titleAt.set(round2(b), res.titles[i] ?? ""));
			}
			return {
				...res,
				segments: segs.map((s) => ({ id: s.id, tStart: s.tStart, tEnd: s.tEnd, text: s.text })),
				durationSec: round2(dur),
				summary: `${res.boundaries.length} chapters across ${fmtTime(dur)}`,
			};
		},

		"teaser.shots": async ({ seconds, pick }) => {
			const segs = await baseSegs();
			const target = num(seconds, 30);
			const ids = nums(pick);
			const src = segs.map((s) => ({ id: s.id, start: s.start, end: s.end, text: s.text }));
			const shots: Shot[] = (ids.length ? shotsFromIds(src, ids) : pickTeaserShots(src, target)).map((s) => {
				const seg = segs.find((x) => Math.abs(x.start - s.start) < 0.01) ?? segs[0];
				return { ...s, assetId: seg?.assetId };
			});
			const totalSec = round2(shots.reduce((t, s) => t + s.durationSec, 0));
			return { shots, ids: shots.map((s) => s.id), totalSec, summary: `${shots.length} shots · ${fmtSecs(totalSec)} picked for a ${target}s teaser` };
		},

		"timeline.state": async () => {
			const dur = seqDuration(port.base().seq);
			const sel = port.selection();
			return {
				durationSec: round2(dur),
				durationLabel: fmtTime(dur),
				tracks: port.tracks(),
				selection: sel,
				previewing: port.isPreviewing(),
				summary: `${fmtTime(dur)} · ${port.tracks().length} tracks${sel ? ` · selection ${fmtTime(sel.from)}–${fmtTime(sel.to)}` : ""}`,
			};
		},

		"media.assets": async () => {
			const assets = port.assets();
			return { assets: assets.map((a) => ({ ...a, durationLabel: fmtTime(a.durationSec) })), count: assets.length };
		},

		"edit.tighten": async ({ minGap, keep, range, threshold }) => {
			const r = await resolveRange(range);
			const gaps = (await gapsOnBase(num(minGap, 0.6), typeof threshold === "number" ? threshold : undefined)).filter((g) => g.tStart >= r.from - 0.05 && g.tEnd <= r.to + 0.05);
			const kept = new Set(strs(keep));
			const cuts = gaps.map((g) => ({ id: g.id, label: `${fmtTime(g.tStart)} · ${fmtSecs(g.dur)}`, start: g.start, end: g.end, tStart: g.tStart, dur: g.dur, restored: kept.has(g.id), assetId: g.assetId }));
			layers = { ...layers, cuts: { ...layers.cuts, tighten: cuts.filter((c) => !c.restored).map((c) => ({ assetId: c.assetId, start: c.start, end: c.end })) } };
			show();
			const savedSec = round2(cuts.filter((c) => !c.restored).reduce((t, c) => t + c.dur, 0));
			const beforeSec = round2(r.to - r.from);
			const { seq, primary } = port.base();
			const srcFrom = toSourceSafe(seq, r.from);
			const srcTo = toSourceSafe(seq, r.to);
			return {
				cuts,
				count: cuts.filter((c) => !c.restored).length,
				savedSec,
				beforeSec,
				afterSec: round2(beforeSec - savedSec),
				range: r,
				clip: { start: srcFrom?.t ?? 0, end: srcTo?.t ?? r.to, assetId: srcFrom?.assetId ?? primary, cuts: cuts.filter((c) => !c.restored).map((c) => ({ start: c.start, end: c.end })) },
				summary: cuts.length
					? `Cut ${cuts.length - kept.size} of ${cuts.length} pauses in ${fmtTime(r.from)}–${fmtTime(r.to)} · ${fmtSecs(savedSec)} saved`
					: `No pauses over ${fmtSecs(num(minGap, 0.6))} in ${fmtTime(r.from)}–${fmtTime(r.to)}`,
			};
		},

		"edit.remove": async ({ ids, ranges, range, fillers, invert, keep }) => {
			const { seq, primary } = port.base();
			const segs = await baseSegs();
			const dur = seqDuration(seq);
			// what the request names, as source ranges: transcript lines, timeline spans, or a range ({first: 10})
			const named: { src: Range[]; text: string }[] = [];
			for (const id of nums(ids)) {
				const sg = segs.find((x) => x.id === id);
				if (sg) named.push({ src: [{ assetId: sg.assetId, start: sg.start, end: sg.end }], text: sg.text });
			}
			const spans = Array.isArray(ranges) ? (ranges as { from?: unknown; to?: unknown }[]) : [];
			if (range !== undefined && range !== "all") spans.push(await resolveRange(range));
			for (const sp of spans) {
				const from = Math.max(0, num(sp?.from, Number.NaN));
				const to = Math.min(dur, num(sp?.to, Number.NaN));
				if (Number.isFinite(from) && Number.isFinite(to) && to > from) named.push({ src: spanToSource(seq, from, to), text: "" });
			}
			type Part = { src: Range; text: string; kind: string };
			let parts: Part[] = [];
			if (invert) {
				// keep only what was named; everything else goes
				const kept = named.flatMap((n) => n.src);
				parts = kept.length ? complementOf(seq, kept).map((src) => ({ src, text: "", kind: "part" })) : [];
			} else parts = named.flatMap((n) => n.src.map((src) => ({ src, text: n.text, kind: "part" })));
			if (fillers) {
				for (const id of [...new Set(segs.map((x) => x.assetId))]) {
					const own = segs.filter((x) => x.assetId === id);
					for (const f of findFillers(own)) parts.push({ src: { assetId: id, start: f.start, end: f.end }, text: f.word ? `“${f.word}”` : "hesitation", kind: f.kind });
				}
			}
			const restored = new Set(strs(keep));
			const cuts = parts
				.map((p) => ({ ...p, t: toTimeline(seq, p.src.assetId, p.src.start) ?? 0 }))
				.sort((a, b2) => a.t - b2.t)
				.map((p, i) => {
					const d = round2(p.src.end - p.src.start);
					const quote = p.text.length > 34 ? `${p.text.slice(0, 32)}…` : p.text;
					return {
						id: `r${i + 1}`,
						label: `${fmtTime(p.t)} · ${quote ? `${quote} · ` : ""}${fmtSecs(d)}`,
						text: p.text,
						kind: p.kind,
						start: p.src.start,
						end: p.src.end,
						assetId: p.src.assetId,
						tStart: round2(p.t),
						dur: d,
						timeLabel: fmtTime(p.t),
						durationLabel: fmtSecs(d),
						restored: restored.has(`r${i + 1}`),
					};
				});
			const active = cuts.filter((c) => !c.restored);
			layers = { ...layers, cuts: { ...layers.cuts, remove: active.map((c) => ({ assetId: c.assetId, start: c.start, end: c.end })) } };
			show();
			const savedSec = round2(active.reduce((t, c) => t + c.dur, 0));
			const first = seq[0];
			const nFill = active.filter((c) => c.kind === "filler").length;
			const nHes = active.filter((c) => c.kind === "hesitation").length;
			const what = fillers && !named.length ? `${nFill} filler word${nFill === 1 ? "" : "s"} and ${nHes} hesitation${nHes === 1 ? "" : "s"}` : `${active.length} part${active.length === 1 ? "" : "s"}`;
			return {
				cuts,
				count: active.length,
				savedSec,
				beforeSec: round2(dur),
				afterSec: round2(dur - savedSec),
				clip: first ? { start: first.start, end: seq.filter((r) => r.assetId === first.assetId).reduce((m, r) => Math.max(m, r.end), first.end), assetId: first.assetId ?? primary, cuts: active.filter((c) => c.assetId === first.assetId).map((c) => ({ start: c.start, end: c.end })) } : null,
				summary: cuts.length
					? `Removed ${what} · ${fmtSecs(savedSec)} · ${fmtTime(dur - savedSec)} left`
					: fillers
						? "No filler words or hesitations found in the transcript"
						: "Nothing matched: name the lines or the seconds to remove",
			};
		},

		"edit.useTake": async ({ takeId, phrase }) => {
			if (!takeGroups.length) await tools["takes.find"]({ phrase });
			const id = typeof takeId === "string" && takeId ? takeId : (takeGroups[0]?.bestId ?? "");
			const g = takeGroups.find((grp) => grp.takes.some((t) => t.id === id));
			if (!g) return { takeId: "", label: "", removedSec: 0, summary: "No takes to choose from" };
			const chosen = g.takes.find((t) => t.id === id)!;
			const first = g.takes[0];
			const last = g.takes[g.takes.length - 1];
			const cuts: Range[] = [];
			if (chosen.start - 0.15 > first.start) cuts.push({ assetId: g.assetId, start: first.start, end: round2(chosen.start - 0.15) });
			if (last.end > chosen.end + 0.15) cuts.push({ assetId: g.assetId, start: round2(chosen.end + 0.15), end: last.end });
			layers = { ...layers, cuts: { ...layers.cuts, useTake: cuts } };
			show();
			const removedSec = round2(cuts.reduce((t, c) => t + c.end - c.start, 0));
			return { takeId: id, label: chosen.label, removedSec, summary: `Using ${chosen.label} · ${fmtSecs(removedSec)} of other takes cut` };
		},

		"edit.clips": async ({ ids, ranges }) => {
			const { primary } = port.base();
			const chosen: { range: Range; name: string }[] = [];
			// "all" = every moment the last search found (the screen starts with all of them as clips)
			if (searching) await searching.catch(() => {});
			const wanted = strs(ids).includes("all") ? [...momentCache.keys()] : strs(ids);
			for (const id of wanted) {
				const m = momentCache.get(id);
				if (m) chosen.push({ range: toClip(m, primary), name: m.quote.slice(0, 40) });
			}
			if (Array.isArray(ranges))
				for (const r of ranges as { start?: unknown; end?: unknown; label?: unknown; assetId?: string }[]) {
					const start = num(r?.start, Number.NaN);
					const end = num(r?.end, Number.NaN);
					if (Number.isFinite(start) && end > start) chosen.push({ range: toClip({ start, end, assetId: r.assetId }, primary), name: String(r.label ?? "Clip") });
				}
			layers = { ...layers, clips: chosen };
			show();
			const totalSec = round2(chosen.reduce((t, c) => t + c.range.end - c.range.start, 0));
			return {
				count: chosen.length,
				totalSec,
				clips: chosen.map((c, i) => ({ id: `clip${i + 1}`, start: c.range.start, end: c.range.end, label: c.name })),
				summary: chosen.length ? `${chosen.length} clip${chosen.length > 1 ? "s" : ""} on a Clips track · ${fmtSecs(totalSec)}` : "Pick moments to make clips",
			};
		},

		"edit.chapters": async ({ boundaries, titles }) => {
			let b = nums(boundaries);
			let t = strs(titles);
			if (!b.length) {
				const auto = chapterSuggestion ?? ((await tools["chapters.suggest"]({ internal: true })) as { boundaries: number[]; titles: string[] });
				b = auto.boundaries;
				if (!t.length) t = auto.titles;
			}
			// titles not edited yet: take the suggested title at that boundary
			const rows = b.map((x, i) => ({ t: x, title: t[i] || titleAt.get(round2(x)) || chapterSuggestion?.titles[i] || `Chapter ${i + 1}` })).sort((x, y) => x.t - y.t);
			// a first pick within the opening seconds is the start; an "Intro" chapter that short is useless
				if (rows.length && rows[0].t > 5) rows.unshift({ t: 0, title: "Intro" });
			if (rows.length) rows[0].t = 0;
			const base = port.base().seq;
			layers = { ...layers, markers: rows.map((r) => ({ time: r.t, note: r.title, ...(() => { const s = toSource(base, r.t); return s ? { assetId: s.assetId, src: s.t } : {}; })() })) };
			show();
			// times in the output are on the edited timeline (after any cuts in this preview)
			const placed = plan().markers ?? [];
			rows.forEach((r, i) => (r.t = round2(placed[i]?.time ?? r.t)));
			const dur = seqDuration(plan().main);
			const short = rows.find((r, i) => (rows[i + 1]?.t ?? dur) - r.t < 10);
			const problem = rows.length < 3 ? "YouTube needs at least 3 chapters" : short ? `“${short.title}” is shorter than 10 s` : "";
			return {
				text: chaptersText(rows.map((r) => r.t), rows.map((r) => r.title)),
				count: rows.length,
				timeLabels: rows.map((r) => fmtTime(r.t)),
				valid: !problem,
				problem,
				summary: problem ? `${rows.length} chapters · ${problem}` : `${rows.length} chapters · ready to paste into YouTube`,
			};
		},

		"edit.storyboard": async ({ shots, order, trims, aspect, target }) => {
			const { primary } = port.base();
			const list = (Array.isArray(shots) ? shots : []) as (Shot & { assetId?: string })[];
			const valid = list.filter((s) => s && typeof s.start === "number" && typeof s.end === "number" && s.end > s.start).map((s, i) => ({ ...s, id: String(s.id ?? `s${i + 1}`) }));
			const res = assembleStoryboard(valid, strs(order), (trims && typeof trims === "object" ? trims : {}) as Record<string, Trim>, num(target, 30));
			const asp: Aspect = aspect === "16:9" || aspect === "1:1" ? aspect : "9:16";
			const ranges = res.shots.map((s) => toClip(s, primary));
			// No shots (yet, or a broken binding): leave the timeline alone instead of previewing an empty one.
			if (!ranges.length) return { ...res, aspect: asp, summary: "No shots yet" };
			const firstTime = !layers.storyboard;
			if (landing) clearTimeout(landing);
			if (firstTime && landDelay > 0 && ranges.length > 1) {
				// The first pass lands shot by shot, in step with the cards appearing.
				let k = 0;
				const step = () => {
					k++;
					layers = { ...layers, storyboard: { ranges: ranges.slice(0, k), aspect: asp } };
					show();
					if (k < ranges.length) landing = setTimeout(step, landDelay);
				};
				step();
			} else {
				layers = { ...layers, storyboard: { ranges, aspect: asp } };
				show();
			}
			return {
				...res,
				aspect: asp,
				summary: `${res.shots.length} shots · ${fmtSecs(res.totalSec)} of ${res.targetSec}s · ${asp}${res.fits ? "" : ` · ${fmtSecs(res.overBy)} over`}`,
			};
		},

		"edit.apply": async () => {
			if (landing) clearTimeout(landing);
			if (!port.isPreviewing()) return { applied: false };
			if (showingBefore) port.preview(plan());
			const applied = port.apply();
			reset();
			return { applied };
		},

		"edit.discard": async () => {
			const discarded = port.discard();
			reset();
			return { discarded };
		},
	};

	return {
		tools,
		/** BeforeAfter: show the original timeline or the edit. */
		setBefore(before: boolean) {
			showingBefore = before;
			if (!port.isPreviewing() && !Object.keys(layers).length) return;
			port.preview(before ? null : plan());
			listeners.forEach((fn) => fn());
		},
		isBefore: () => showingBefore,
		hasEdits: () => Object.keys(layers).length > 0,
		plan,
		baseSegs,
		apply: () => tools["edit.apply"]({}),
		discard: () => tools["edit.discard"]({}),
		subscribe(fn: () => void) {
			listeners.add(fn);
			return () => listeners.delete(fn);
		},
	};
}

export type CutroomTools = ReturnType<typeof createTools>;

function toSourceSafe(seq: Sequence, tl: number) {
	let acc = 0;
	for (const r of seq) {
		const d = r.end - r.start;
		if (tl <= acc + d + 0.02) return { assetId: r.assetId, t: round2(r.start + Math.max(0, Math.min(d, tl - acc))) };
		acc += d;
	}
	const last = seq[seq.length - 1];
	return last ? { assetId: last.assetId, t: last.end } : null;
}
