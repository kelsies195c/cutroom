// Pure editing logic for Cutroom: no editor, no DOM. Everything here is unit-tested.
// Times are seconds. "Source" time is a position inside a media file; "timeline" time is a position
// in the edited sequence (source ranges laid back to back).

export type Word = { w: string; s: number; e: number };
export type Seg = { id: number; start: number; end: number; text: string; words?: Word[] };
/** A piece of a media file, in source seconds. */
export type Range = { assetId: string; start: number; end: number };
/** The main track: source ranges played back to back from 0. */
export type Sequence = Range[];

const EPS = 0.02;
export const round2 = (n: number) => Math.round(n * 100) / 100;

export function fmtTime(sec: number): string {
	const s = Math.max(0, Math.floor(sec + 1e-6));
	const h = Math.floor(s / 3600);
	const m = Math.floor((s % 3600) / 60);
	const ss = String(s % 60).padStart(2, "0");
	return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

export const fmtSecs = (sec: number) => `${round2(sec).toFixed(1)}s`;

export function seqDuration(seq: Sequence): number {
	return seq.reduce((t, r) => t + (r.end - r.start), 0);
}

/** Timeline time of a source instant, or null when that instant was cut. */
export function toTimeline(seq: Sequence, assetId: string, t: number): number | null {
	let acc = 0;
	for (const r of seq) {
		if (r.assetId === assetId && t >= r.start - EPS && t <= r.end + EPS) {
			return acc + Math.min(Math.max(t, r.start), r.end) - r.start;
		}
		acc += r.end - r.start;
	}
	return null;
}

/** Source position of a timeline instant. */
/** Like toTimeline, but a source time inside a cut maps to where the next kept piece starts. */
export function toTimelineNear(seq: Sequence, assetId: string, t: number): number | null {
	const hit = toTimeline(seq, assetId, t);
	if (hit !== null) return hit;
	let acc = 0;
	for (const r of seq) {
		if (r.assetId === assetId && r.start >= t) return acc;
		acc += r.end - r.start;
	}
	return null;
}

export function toSource(seq: Sequence, tl: number): { assetId: string; t: number } | null {
	let acc = 0;
	for (const r of seq) {
		const d = r.end - r.start;
		if (tl <= acc + d + EPS) return { assetId: r.assetId, t: r.start + Math.max(0, Math.min(d, tl - acc)) };
		acc += d;
	}
	return null;
}

/** Remove source intervals from a sequence. Pieces shorter than 50 ms are dropped. */
export function removeRanges(seq: Sequence, cuts: Range[]): Sequence {
	let out = seq.map((r) => ({ ...r }));
	for (const c of cuts) {
		const next: Sequence = [];
		for (const r of out) {
			if (r.assetId !== c.assetId || c.end <= r.start || c.start >= r.end) {
				next.push(r);
				continue;
			}
			if (c.start > r.start) next.push({ ...r, end: c.start });
			if (c.end < r.end) next.push({ ...r, start: c.end });
		}
		out = next;
	}
	return out.filter((r) => r.end - r.start >= 0.05);
}

/** Timeline ranges [from, to] of a sequence piece list, used to show where cuts were. */
export function timelineRanges(seq: Sequence): { from: number; to: number; range: Range }[] {
	let acc = 0;
	return seq.map((range) => {
		const from = acc;
		acc += range.end - range.start;
		return { from, to: acc, range };
	});
}

/** Transcript segments placed on the timeline. Segments that were cut entirely are left out. */
export function mapSegments(seq: Sequence, segs: Seg[], assetId: string): (Seg & { tStart: number; tEnd: number })[] {
	const out: (Seg & { tStart: number; tEnd: number })[] = [];
	for (const s of segs) {
		let a: number | null = null;
		let b: number | null = null;
		let acc = 0;
		for (const r of seq) {
			if (r.assetId === assetId && s.end > r.start && s.start < r.end) {
				const lo = acc + Math.max(s.start, r.start) - r.start;
				const hi = acc + Math.min(s.end, r.end) - r.start;
				if (a === null) a = lo;
				b = hi;
			}
			acc += r.end - r.start;
		}
		if (a !== null && b !== null && b - a > 0.05) out.push({ ...s, tStart: round2(a), tEnd: round2(b) });
	}
	return out;
}

// ---------- silences ----------

export type Gap = { id: string; start: number; end: number; dur: number };

/**
 * Pauses in a mono signal. A pause is a run of 20 ms windows quieter than the threshold that lasts at least
 * minGap seconds. The returned cut keeps `pad` seconds of room tone on both sides so cuts don't clip words.
 * With no thresholdDb, the threshold sits a quarter of the way from the noise floor to the speech level.
 */
export function detectSilences(
	samples: Float32Array,
	sampleRate: number,
	{ minGap = 0.5, thresholdDb, pad = 0.1 }: { minGap?: number; thresholdDb?: number; pad?: number } = {},
): Gap[] {
	const win = Math.max(1, Math.round(sampleRate * 0.02));
	const n = Math.floor(samples.length / win);
	if (!n) return [];
	const db = new Float32Array(n);
	for (let i = 0; i < n; i++) {
		let sum = 0;
		for (let j = i * win; j < (i + 1) * win; j++) sum += samples[j] * samples[j];
		db[i] = 10 * Math.log10(sum / win + 1e-10);
	}
	const sorted = Array.from(db).sort((x, y) => x - y);
	// 5th percentile: an interview can be under 10% silence, and a higher percentile would land on speech
	const floor = sorted[Math.floor(n * 0.05)];
	const speech = sorted[Math.floor(n * 0.9)];
	const thr = thresholdDb ?? (speech - floor < 10 ? floor + 3 : floor + (speech - floor) * 0.25);
	const gaps: Gap[] = [];
	let runStart = -1;
	const flush = (endIdx: number) => {
		const start = (runStart * win) / sampleRate;
		const end = (endIdx * win) / sampleRate;
		if (end - start >= minGap) {
			const s = runStart === 0 ? 0 : start + pad;
			const e = endIdx === n ? end : end - pad;
			if (e - s >= 0.1) gaps.push({ id: `g${gaps.length + 1}`, start: round2(s), end: round2(e), dur: round2(e - s) });
		}
	};
	for (let i = 0; i < n; i++) {
		if (db[i] < thr) {
			if (runStart < 0) runStart = i;
		} else if (runStart >= 0) {
			flush(i);
			runStart = -1;
		}
	}
	if (runStart >= 0) flush(n);
	return gaps.map((g, i) => ({ ...g, id: `g${i + 1}` }));
}

// ---------- removing parts ----------

/** The source pieces under a timeline span [from, to]. */
export function spanToSource(seq: Sequence, from: number, to: number): Range[] {
	const out: Range[] = [];
	for (const { from: a, to: b, range } of timelineRanges(seq)) {
		const lo = Math.max(a, from);
		const hi = Math.min(b, to);
		if (hi - lo > 0.01) out.push({ assetId: range.assetId, start: round2(range.start + lo - a), end: round2(range.start + hi - a) });
	}
	return out;
}

/** What is left of a sequence after keeping only the given source ranges: the parts to cut, in timeline order. */
export function complementOf(seq: Sequence, keep: Range[]): Range[] {
	const out: Range[] = [];
	for (const r of seq) {
		const mine = keep.filter((k) => k.assetId === r.assetId && k.end > r.start && k.start < r.end).sort((a, b) => a.start - b.start);
		let at = r.start;
		for (const k of mine) {
			if (k.start > at + 0.05) out.push({ assetId: r.assetId, start: round2(at), end: round2(k.start) });
			at = Math.max(at, k.end);
		}
		if (r.end > at + 0.05) out.push({ assetId: r.assetId, start: round2(at), end: round2(r.end) });
	}
	return out;
}

export type Filler = { start: number; end: number; kind: "filler" | "hesitation"; word?: string };

/**
 * Filler words ("um", "uh"…) from word timings, and hesitations: a gap of at least `hesitation` seconds between two
 * words of one sentence. Whisper often drops the "um" itself and leaves exactly that gap. Hesitations keep 80 ms of
 * room tone on each side so the cut doesn't clip the words around it.
 */
export function findFillers(segs: Seg[], { hesitation = 0.45 }: { hesitation?: number } = {}): Filler[] {
	const out: Filler[] = [];
	for (const s of segs) {
		const words = s.words ?? [];
		for (let k = 0; k < words.length; k++) {
			const w = words[k];
			const bare = w.w.toLowerCase().replace(/[^a-z]/g, "");
			if (FILLERS.has(bare)) {
				out.push({ start: round2(Math.max(s.start, w.s - 0.03)), end: round2(Math.min(s.end, w.e + 0.03)), kind: "filler", word: bare });
				continue;
			}
			const prev = words[k - 1];
			// not after the end of a sentence: that pause is the speaker's, and tighten handles pauses
			if (prev && w.s - prev.e >= hesitation && !/[.!?]["”]?$/.test(prev.w)) out.push({ start: round2(prev.e + 0.08), end: round2(w.s - 0.08), kind: "hesitation" });
		}
	}
	return out.filter((f) => f.end - f.start >= 0.1).sort((a, b) => a.start - b.start);
}

// ---------- text helpers ----------

const FILLERS = new Set(["um", "uh", "er", "erm", "ah", "hmm", "mm", "uhh", "umm"]);
const RESTARTS = /\b(sorry|wait|let me (start|try) (again|over)|(let's )?start (again|over)|from the top|one more time|take two|oops)\b/i;
const STOP = new Set(
	"a an the and or but so to of in on at for with is are was were be been it its this that these those i you we they he she my your our their me us them just very really then than there here as by from up out about into over can will would could should do does did have has had not no yes".split(
		" ",
	),
);

export function tokens(text: string): string[] {
	return text
		.toLowerCase()
		.replace(/[’']/g, "")
		.replace(/[^a-z0-9$ ]+/g, " ")
		.split(/\s+/)
		.filter(Boolean);
}

export const stem = (w: string) => w.replace(/(ing|ed|es|s)$/, "").replace(/(.)\1$/, "$1");

/** Dice similarity of two word lists (multiset). */
export function similarity(a: string[], b: string[]): number {
	if (!a.length || !b.length) return 0;
	const counts = new Map<string, number>();
	for (const w of a) counts.set(w, (counts.get(w) ?? 0) + 1);
	let common = 0;
	for (const w of b) {
		const c = counts.get(w) ?? 0;
		if (c > 0) {
			common++;
			counts.set(w, c - 1);
		}
	}
	return (2 * common) / (a.length + b.length);
}

// ---------- takes ----------

export type Take = {
	id: string;
	label: string;
	start: number;
	end: number;
	durationSec: number;
	durationLabel: string;
	text: string;
	stumbles: number;
	stumbleLabel: string;
	tone: "good" | "warn" | "bad";
	best: boolean;
	notes: string[];
};
export type TakeGroup = { id: string; line: string; takes: Take[]; bestId: string };

function isPrefixTake(short: string[], full: string[]) {
	return short.length >= 2 && short.length < full.length && short.every((w, i) => w === full[i]);
}

/** Longest run of identical words shared by the openings: a short and a long take of one answer start alike. */
function openingRun(a: string[], b: string[], head = 12) {
	const x = a.slice(0, head);
	const y = b.slice(0, head);
	let best = 0;
	for (let i = 0; i < x.length; i++)
		for (let j = 0; j < y.length; j++) {
			let k = 0;
			while (i + k < x.length && j + k < y.length && x[i + k] === y[j + k]) k++;
			best = Math.max(best, k);
		}
	return best;
}

/** Sentences spoken without a real pause between them form one block: a take is a whole answer, not one sentence. */
function speechBlocks(segs: Seg[], joinGap = 0.9): Seg[] {
	const out: Seg[] = [];
	for (const s of segs) {
		const prev = out[out.length - 1];
		if (prev && s.start - prev.end < joinGap)
			out[out.length - 1] = { ...prev, end: s.end, text: `${prev.text.trim()} ${s.text.trim()}`, words: prev.words && s.words ? [...prev.words, ...s.words] : undefined };
		else out.push(s);
	}
	return out;
}

/** Repeated takes of the same line: blocks with near-identical text, or the same opening, close in time. */
export function findTakes(segs: Seg[], { phrase, maxSpread = 120 }: { phrase?: string; maxSpread?: number } = {}): TakeGroup[] {
	const groupUnits = (units: Seg[]) => {
		const groups: Seg[][] = [];
		for (const s of units) {
			const t = tokens(s.text);
			if (t.length < 2) continue;
			const g = groups.find((grp) => {
				const rep = grp.reduce((x, y) => (tokens(y.text).length > tokens(x.text).length ? y : x));
				const rt = tokens(rep.text);
				if (s.start - grp[grp.length - 1].end >= maxSpread) return false;
				// a short false start ("These are chain, start over.") belongs to the line it starts
				const short = (x: Seg) => RESTARTS.test(x.text) && tokens(x.text).length <= 8;
				const falseStart = (short(s) || (grp.length === 1 && short(grp[0]))) && openingRun(t, rt) >= 2;
				return falseStart || similarity(t, rt) >= 0.6 || isPrefixTake(t, rt) || isPrefixTake(rt, t) || openingRun(t, rt) >= 5;
			});
			if (g) g.push(s);
			else groups.push([s]);
		}
		return groups.filter((g) => g.length >= 2);
	};
	// Takes are whole answers (an interview's short and long version of a point). But on a raw tape with retakes
	// ("let's start over") a block runs from one attempt into the next, so there the takes are single lines.
	let repeated = groupUnits(speechBlocks(segs));
	if (repeated.some((g) => g.some((b) => RESTARTS.test(b.text)))) repeated = groupUnits(segs);
	const out = repeated.map((g, gi) => scoreTakes(g, `t${gi + 1}`));
	if (!phrase?.trim()) return out;
	const p = tokens(phrase).filter((w) => !STOP.has(w));
	const intro = /\b(intro|opening|first|start|beginning|hook)\b/i.test(phrase);
	const scored = out.map((g) => ({ g, s: similarity(p.map(stem), tokens(g.line).map(stem)) }));
	const best = scored.sort((a, b) => b.s - a.s)[0];
	if (best && best.s > 0.15) return [best.g, ...out.filter((g) => g !== best.g)];
	if (intro) return [...out].sort((a, b) => a.takes[0].start - b.takes[0].start);
	return out;
}

function scoreTakes(group: Seg[], gid: string): TakeGroup {
	const full = group.reduce((x, y) => (tokens(y.text).length > tokens(x.text).length ? y : x));
	const fullLen = tokens(full.text).length;
	const durs = group.map((s) => s.end - s.start).sort((a, b) => a - b);
	const median = durs[Math.floor(durs.length / 2)];
	const rows = group.map((s, i) => {
		const t = tokens(s.text);
		const notes: string[] = [];
		let stumbles = 0;
		const fill = t.filter((w) => FILLERS.has(w)).length;
		if (fill) {
			stumbles += fill;
			notes.push(`${fill} filler${fill > 1 ? "s" : ""}`);
		}
		for (let k = 1; k < t.length; k++)
			if (t[k] === t[k - 1] && !FILLERS.has(t[k])) {
				stumbles++;
				notes.push(`repeats “${t[k]}”`);
			}
		// a restart cue, or a line broken off mid-way and begun again ("These challenges -- these are…")
		if (RESTARTS.test(s.text) || /\s(--|—)\s*\S/.test(s.text.trim())) {
			stumbles++;
			notes.push("restart");
		}
		// a cut-off take, not a complete shorter version of the answer; a trailing dash is always cut off
		const brokenOff = /(--|—|…)\s*$/.test(s.text.trim());
		if (brokenOff || (t.length < fullLen * 0.8 && (isPrefixTake(t, tokens(full.text)) || RESTARTS.test(s.text) || !/[.!?]["”]?\s*$/.test(s.text)))) {
			stumbles += 2;
			notes.push("incomplete");
		}
		if (s.words?.length) {
			let hes = 0;
			for (let k = 1; k < s.words.length; k++) if (s.words[k].s - s.words[k - 1].e > 0.45) hes++;
			if (hes) {
				stumbles += hes;
				notes.push(`${hes} hesitation${hes > 1 ? "s" : ""}`);
			}
		}
		const dur = s.end - s.start;
		if (dur > median * 1.12) notes.push("slow");
		return { s, i, stumbles, notes, dur };
	});
	// Fewest stumbles wins; then the crisper (shorter) complete take.
	const bestRow = [...rows].sort((a, b) => a.stumbles - b.stumbles || a.dur - b.dur)[0];
	const takes: Take[] = rows.map(({ s, i, stumbles, notes, dur }) => ({
		id: `${gid}.${i + 1}`,
		label: `Take ${i + 1}`,
		start: s.start,
		end: s.end,
		durationSec: round2(dur),
		durationLabel: fmtSecs(dur),
		text: s.text.trim(),
		stumbles,
		stumbleLabel: stumbles === 0 ? (notes.includes("slow") ? "clean, slow" : "clean") : notes.join(", "),
		tone: stumbles === 0 ? "good" : stumbles <= 1 ? "warn" : "bad",
		best: s === bestRow.s,
		notes,
	}));
	return { id: gid, line: full.text.trim(), takes, bestId: takes.find((t) => t.best)!.id };
}

// ---------- search ----------

const SYNONYMS: Record<string, string[]> = {
	pric: ["price", "cost", "plan", "pay", "paid", "free", "subscription", "tier", "dollar", "$", "cheap", "expensive", "month"],
	cost: ["price", "pay", "dollar", "$", "cheap", "expensive"],
	timer: ["rest", "countdown", "second", "minute"],
	rest: ["timer", "break", "recover"],
	weight: ["plate", "kg", "lb", "load", "heavy"],
	program: ["plan", "routine", "split", "day", "schedule"],
	feature: ["tap", "screen", "button", "option"],
	demo: ["show", "example", "look", "here"],
};

export type Moment = { id: string; start: number; end: number; quote: string; timeLabel: string; score: number; segIds: number[] };

/** Keyword search with stemming, a small synonym map and IDF weights. Adjacent hits merge into one moment. */
export function searchSegments(segs: Seg[], query: string, { limit = 6, pad = 0.25 }: { limit?: number; pad?: number } = {}): Moment[] {
	const q = tokens(query).filter((w) => !STOP.has(w) && !/^(find|where|talk|talks|talked|say|said|mention|mentions|part|clip|clips|make|moment|moments|about)$/.test(w));
	if (!q.length) return [];
	const terms = new Map<string, number>();
	for (const w of q) {
		terms.set(stem(w), 1);
		for (const [k, syn] of Object.entries(SYNONYMS)) if (stem(w).startsWith(k)) for (const x of syn) if (!terms.has(stem(x))) terms.set(stem(x), 0.6);
	}
	const segToks = segs.map((s) => tokens(s.text).map(stem));
	const df = new Map<string, number>();
	for (const t of segToks) for (const w of new Set(t)) df.set(w, (df.get(w) ?? 0) + 1);
	const scores = segs.map((_, i) => {
		let sc = 0;
		for (const w of new Set(segToks[i])) {
			const wt = terms.get(w) ?? (w.length > 3 ? [...terms.keys()].some((k) => k.length > 3 && (w.startsWith(k) || k.startsWith(w))) ? 0.5 : 0 : 0);
			if (wt) sc += wt * Math.log(1 + segs.length / (df.get(w) ?? 1));
		}
		return sc;
	});
	// ponytail: relative cut-off drops synonym-only grazes ("wait" for "timer") when a direct hit exists
	const floor = Math.max(...scores, 0) * 0.4;
	const hits: Moment[] = [];
	let cur: Moment | null = null;
	segs.forEach((s, i) => {
		if (scores[i] <= 0 || scores[i] < floor) return;
		if (cur && s.start - cur.end < 1.5) {
			cur.end = s.end;
			cur.score += scores[i];
			cur.quote += ` ${s.text.trim()}`;
			cur.segIds.push(s.id);
		} else {
			cur = { id: "", start: s.start, end: s.end, quote: s.text.trim(), timeLabel: "", score: scores[i], segIds: [s.id] };
			hits.push(cur);
		}
	});
	return hits
		.sort((a, b) => b.score - a.score)
		.slice(0, limit)
		.sort((a, b) => a.start - b.start)
		.map((m, i) => ({
			...m,
			id: `m${i + 1}`,
			start: round2(Math.max(0, m.start - pad)),
			end: round2(m.end + pad),
			score: round2(m.score),
			quote: m.quote.length > 160 ? `${m.quote.slice(0, 157)}…` : m.quote,
			timeLabel: fmtTime(m.start),
		}));
}

/** Moments from explicit segment ids (the model's own picks). Adjacent ids merge. */
export function momentsFromIds(segs: Seg[], ids: number[], pad = 0.25): Moment[] {
	const chosen = segs.filter((s) => ids.includes(s.id)).sort((a, b) => a.start - b.start);
	const out: Moment[] = [];
	for (const s of chosen) {
		const last = out[out.length - 1];
		if (last && s.start - last.end < 1.5) {
			last.end = s.end;
			last.quote += ` ${s.text.trim()}`;
			last.segIds.push(s.id);
		} else out.push({ id: "", start: s.start, end: s.end, quote: s.text.trim(), timeLabel: "", score: 1, segIds: [s.id] });
	}
	return out.map((m, i) => ({ ...m, id: `m${i + 1}`, start: round2(Math.max(0, m.start - pad)), end: round2(m.end + pad), timeLabel: fmtTime(m.start) }));
}

// ---------- chapters ----------

export type TimedSeg = Seg & { tStart: number; tEnd: number };

export function titleFrom(text: string, maxWords = 5): string {
	const first = text.trim().split(/(?<=[.!?])\s/)[0] ?? text;
	const words = first
		.replace(/[.!?,;:]+$/g, "")
		.split(/\s+/)
		.filter((w) => !FILLERS.has(w.toLowerCase().replace(/[^a-z]/g, "")));
	const cut = words.slice(0, maxWords).join(" ");
	return cut ? cut[0].toUpperCase() + cut.slice(1) + (words.length > maxWords ? "…" : "") : "Chapter";
}

/**
 * Chapter starts at the longest pauses between segments, at least minLen apart, first one at 0:00
 * (YouTube needs 0:00 first, three or more chapters, each 10 s or longer).
 */
export function suggestChapters(segs: TimedSeg[], durationSec: number, count?: number, minLen = 10): { boundaries: number[]; titles: string[] } {
	if (!segs.length) return { boundaries: [0], titles: ["Intro"] };
	// YouTube wants at least 3 chapters of 10 s or more; about one per 40 s beyond that
	const n = Math.max(1, Math.min(count ?? Math.max(3, Math.round(durationSec / 40)), Math.floor(durationSec / minLen), 12));
	const cands = segs.slice(1).map((s, i) => ({ t: s.tStart, gap: s.tStart - segs[i].tEnd, seg: s }));
	cands.sort((a, b) => b.gap - a.gap);
	const picked: number[] = [0];
	for (const c of cands) {
		if (picked.length >= n) break;
		if (picked.every((p) => Math.abs(p - c.t) >= minLen) && durationSec - c.t >= minLen) picked.push(round2(c.t));
	}
	picked.sort((a, b) => a - b);
	const titles = picked.map((b) => {
		const seg = segs.find((s) => s.tEnd > b + 0.01) ?? segs[0];
		return titleFrom(seg.text);
	});
	return { boundaries: picked, titles };
}

export function chaptersText(boundaries: number[], titles: string[]): string {
	const b = [...boundaries].map((x, i) => ({ t: x, title: titles[i] })).sort((x, y) => x.t - y.t);
	if (b.length && b[0].t > 0.5) b.unshift({ t: 0, title: "Intro" });
	if (b.length) b[0].t = 0;
	return b.map(({ t, title }, i) => `${fmtTime(t)} ${title?.trim() || `Chapter ${i + 1}`}`).join("\n");
}

// ---------- teaser / storyboard ----------

export type Shot = { id: string; start: number; end: number; label: string; quote: string; durationSec: number; durationLabel: string; assetId?: string };

const shotOf = (id: string, start: number, end: number, text: string): Shot => ({
	id,
	start: round2(start),
	end: round2(end),
	label: titleFrom(text, 4),
	quote: text.trim(),
	durationSec: round2(end - start),
	durationLabel: fmtSecs(end - start),
});

/** Teaser shots: one strong line from each part of the video, about 4 s each, in story order. */
export function pickTeaserShots(segs: Seg[], seconds = 30, maxShot = 6): Shot[] {
	const usable = segs.filter((s) => tokens(s.text).length >= 3);
	if (!usable.length) return [];
	const k = Math.max(2, Math.min(usable.length, Math.round(seconds / 4.5)));
	const t0 = usable[0].start;
	const span = usable[usable.length - 1].end - t0 || 1;
	const seen = new Set<string>();
	const shots: Shot[] = [];
	for (let i = 0; i < k; i++) {
		const lo = t0 + (span * i) / k;
		const hi = t0 + (span * (i + 1)) / k;
		const inPart = usable.filter((s) => s.start >= lo - 0.01 && s.start < hi && !seen.has(norm(s.text)));
		if (!inPart.length) continue;
		const best = inPart
			.map((s) => {
				const d = s.end - s.start;
				const content = tokens(s.text).filter((w) => !STOP.has(w)).length;
				return { s, score: content - Math.abs(d - 4) * 0.8 + (/[!?]/.test(s.text) ? 1 : 0) };
			})
			.sort((a, b) => b.score - a.score)[0].s;
		seen.add(norm(best.text));
		shots.push(shotOf(`s${shots.length + 1}`, best.start, Math.min(best.end, best.start + maxShot), best.text));
	}
	// Trim to the target length from the end of each long shot.
	let total = shots.reduce((t, s) => t + s.durationSec, 0);
	for (let i = shots.length - 1; i >= 0 && total > seconds + 0.5; i--) {
		const over = total - seconds;
		const cut = Math.min(over, Math.max(0, shots[i].durationSec - 1.5));
		const end = shots[i].end - cut;
		shots[i] = { ...shots[i], end: round2(end), durationSec: round2(end - shots[i].start), durationLabel: fmtSecs(end - shots[i].start) };
		total -= cut;
	}
	return shots;
}
const norm = (t: string) => tokens(t).join(" ");

export function shotsFromIds(segs: Seg[], ids: number[], maxShot = 7): Shot[] {
	return ids
		.map((id) => segs.find((s) => s.id === id))
		.filter((s): s is Seg => !!s)
		.map((s, i) => shotOf(`s${i + 1}`, s.start, Math.min(s.end, s.start + maxShot), s.text));
}

export type Trim = { start: number; end: number };

/** Order and trim storyboard shots. Unknown ids in `order` are ignored; shots missing from it keep their place at the end. */
export function assembleStoryboard(shots: Shot[], order: string[] = [], trims: Record<string, Trim> = {}, targetSec = 30) {
	const byId = new Map(shots.map((s) => [s.id, s]));
	const ids = [...order.filter((id) => byId.has(id)), ...shots.map((s) => s.id).filter((id) => !order.includes(id))];
	const ordered = [...new Set(ids)].map((id) => {
		const s = byId.get(id)!;
		const t = trims[id];
		const start = t ? Math.max(s.start - 3, Math.min(t.start, t.end - 0.3)) : s.start;
		const end = t ? Math.max(start + 0.3, t.end) : s.end;
		return { ...s, start: round2(start), end: round2(end), durationSec: round2(end - start), durationLabel: fmtSecs(end - start) };
	});
	const totalSec = round2(ordered.reduce((t, s) => t + s.durationSec, 0));
	return { shots: ordered, totalSec, targetSec, overBy: round2(totalSec - targetSec), fits: totalSec <= targetSec + 0.5 };
}

// ---------- plan ----------

export type Aspect = "16:9" | "9:16" | "1:1";
export type Layers = {
	/** source ranges removed from the base, keyed by the tool that removed them */
	cuts?: Record<string, Range[]>;
	/** a storyboard replaces the whole main sequence */
	storyboard?: { ranges: Range[]; aspect: Aspect };
	clips?: { range: Range; name: string }[];
	/** time is on the timeline the chapters were made on; assetId/src anchor it so cuts move it along */
	markers?: { time: number; note: string; assetId?: string; src?: number }[];
};
export type Plan = {
	main: Sequence;
	clips: { range: Range; name: string; at: number }[];
	markers: { time: number; note: string }[] | null;
	aspect: Aspect | null;
};

export function composePlan(base: Sequence, layers: Layers): Plan {
	const allCuts = Object.values(layers.cuts ?? {}).flat();
	const main = layers.storyboard ? layers.storyboard.ranges : removeRanges(base, allCuts);
	const clips = (layers.clips ?? [])
		.map((c) => ({ ...c, at: toTimeline(main, c.range.assetId, c.range.start) ?? toTimeline(base, c.range.assetId, c.range.start) ?? 0 }))
		.sort((a, b) => a.at - b.at);
	const markers = (layers.markers ?? []).map((m) => ({ time: m.assetId && m.src !== undefined ? (toTimelineNear(main, m.assetId, m.src) ?? m.time) : m.time, note: m.note }));
	return { main, clips, markers: layers.markers ? markers : null, aspect: layers.storyboard?.aspect ?? null };
}
