/**
 * Precomputes a transcript JSON for a video so the editor can ship it with bundled footage
 * (e.g. apps/web/public/sample/transcript.json) instead of transcribing in the browser.
 *
 * Usage (from the monorepo root, Node 22+; on Node 23.6+ type stripping is on by default):
 *   node --experimental-strip-types apps/web/scripts/precompute-transcript.ts <video> <out.json> \
 *     [--model whisper-small] [--gap 1.0] [--words] [--sentences] [--debug]
 *
 * On a memory-constrained machine:
 *   systemd-run --user --scope -q -p MemoryMax=4G nice node --experimental-strip-types \
 *     apps/web/scripts/precompute-transcript.ts apps/web/public/sample/sample.mp4 \
 *     apps/web/public/sample/transcript.json
 *
 * Pipeline:
 *   1. ffmpeg decodes the audio to 16 kHz mono float32 PCM (stdout pipe).
 *   2. An RMS voice-activity pass splits the PCM into speech regions at pauses >= --gap seconds
 *      (default 1.0). Each region is transcribed on its own: in one long window Whisper tends to
 *      skip a line that repeats the previous one, which would swallow retakes.
 *   3. @huggingface/transformers runs Whisper (the `onnx-community/<model>_timestamped` export,
 *      which has cross-attention outputs) with word timestamps, 30 s chunks, 5 s stride, English.
 *      If word timestamps fail, it falls back to Whisper's own segment timestamps.
 *   4. Inside a region, words are split into a new segment at a sentence end after a pause
 *      >= 0.5 s once the segment is longer than 10 s.
 *   5. Segment edges are snapped to the actual speech in the PCM, times are rounded to 2 decimals,
 *      empty segments are dropped, segments are sorted and clamped so they never overlap.
 *      `--words` adds a per-segment `words: [{ w, s, e }]` array.
 *
 * Options: --decoder q8|fp32 (decoder precision, default q8; fp32 gave the same text here),
 * --debug prints every word with its timestamps.
 * Node prints a MODULE_TYPELESS_PACKAGE_JSON warning because apps/web has no "type": "module";
 * it is harmless.
 *
 * Model ids: whisper-tiny | whisper-base | whisper-small | whisper-medium (app ids, see
 * src/transcription/models.ts) or any full Hugging Face id. Models download from Hugging Face
 * into the transformers.js cache on first use.
 */
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { env, pipeline } from "@huggingface/transformers";

type Word = { w: string; s: number; e: number };
type Segment = {
	id: number;
	start: number;
	end: number;
	text: string;
	words?: Word[];
};

const SR = 16000;
const FRAME = 320; // 20 ms RMS frames
// --sentences: split at every sentence end once a segment is 2.5 s long (for talks with no pauses between sentences)
let SENTENCE_GAP = 0.5;
let LONG_SEGMENT = 10;

function parseArgs(argv: string[]) {
	const positional: string[] = [];
	const opts = { model: "whisper-small", gap: 1.0, words: false, debug: false, decoder: "q8", sentences: false };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === "--model") opts.model = argv[++i];
		else if (a === "--gap") opts.gap = Number(argv[++i]);
		else if (a === "--decoder") opts.decoder = argv[++i];
		else if (a === "--words") opts.words = true;
		else if (a === "--debug") opts.debug = true;
		else if (a === "--sentences") opts.sentences = true;
		else positional.push(a);
	}
	if (positional.length !== 2) {
		console.error(
			"usage: precompute-transcript.ts <video> <out.json> [--model whisper-small] [--gap 1.0] [--words] [--sentences] [--debug]",
		);
		process.exit(2);
	}
	return { input: positional[0], output: positional[1], ...opts };
}

function resolveModel(model: string): { hf: string; english: boolean } {
	const hf = model.includes("/") ? model : `onnx-community/${model}`;
	return { hf, english: /\.en(_|$)/.test(hf) };
}

function decodePcm(file: string): Promise<Float32Array> {
	return new Promise((resolve, reject) => {
		const ff = spawn(
			"ffmpeg",
			["-nostdin", "-loglevel", "error", "-i", file, "-vn", "-ac", "1", "-ar", String(SR), "-f", "f32le", "pipe:1"],
			{ stdio: ["ignore", "pipe", "inherit"] },
		);
		const chunks: Buffer[] = [];
		ff.stdout.on("data", (c: Buffer) => chunks.push(c));
		ff.on("error", reject);
		ff.on("close", (code) => {
			if (code !== 0) return reject(new Error(`ffmpeg exited with ${code}`));
			const buf = Buffer.concat(chunks);
			const out = new Float32Array(buf.length / 4);
			for (let i = 0; i < out.length; i++) out[i] = buf.readFloatLE(i * 4);
			resolve(out);
		});
	});
}

/** Per-frame speech flags from RMS, with the threshold derived from the file's own levels. */
function speechMask(pcm: Float32Array): boolean[] {
	const n = Math.floor(pcm.length / FRAME);
	const db = new Float64Array(n);
	for (let f = 0; f < n; f++) {
		let sum = 0;
		for (let i = f * FRAME; i < (f + 1) * FRAME; i++) sum += pcm[i] * pcm[i];
		db[f] = 10 * Math.log10(sum / FRAME + 1e-12);
	}
	const sorted = Array.from(db).sort((a, b) => a - b);
	const loud = sorted[Math.floor(n * 0.95)] ?? -20;
	const threshold = Math.max(loud - 30, -55); // 30 dB below the loud parts
	return Array.from(db, (v) => v > threshold);
}

/** Longest run of non-speech (seconds) inside [a, b]. */
function longestSilence(mask: boolean[], a: number, b: number): number {
	const fa = Math.max(0, Math.floor((a * SR) / FRAME));
	const fb = Math.min(mask.length, Math.ceil((b * SR) / FRAME));
	let best = 0;
	let run = 0;
	for (let f = fa; f < fb; f++) {
		run = mask[f] ? 0 : run + 1;
		if (run > best) best = run;
	}
	return (best * FRAME) / SR;
}

type Region = { start: number; end: number };
type AsrOutput = { chunks: { text: string; timestamp: [number, number | null] }[] };

/**
 * Speech regions separated by pauses >= gap seconds, padded by 0.3 s. Each region is transcribed
 * on its own: Whisper tends to skip a line that repeats the previous one when it sees both in the
 * same window, which would swallow retakes.
 */
function speechRegions(mask: boolean[], gap: number, duration: number): Region[] {
	const t = (f: number) => (f * FRAME) / SR;
	const runs: Region[] = [];
	let runStart = -1;
	for (let f = 0; f <= mask.length; f++) {
		const on = f < mask.length && mask[f];
		if (on && runStart < 0) runStart = f;
		if (!on && runStart >= 0) {
			const last = runs[runs.length - 1];
			if (last && t(runStart) - last.end < gap) last.end = t(f);
			else runs.push({ start: t(runStart), end: t(f) });
			runStart = -1;
		}
	}
	return runs
		.filter((r) => r.end - r.start >= 0.3)
		.map((r) => ({ start: Math.max(0, r.start - 0.3), end: Math.min(duration, r.end + 0.3) }));
}

/** Moves t toward the nearest speech frame inside [lo, hi] in the given direction. */
function snap(mask: boolean[], t: number, lo: number, hi: number, dir: "start" | "end"): number {
	const toF = (x: number) => Math.round((x * SR) / FRAME);
	const fLo = Math.max(0, toF(lo));
	const fHi = Math.min(mask.length - 1, toF(hi));
	if (dir === "start") {
		for (let f = fLo; f <= fHi; f++) if (mask[f]) return Math.max(0, (f * FRAME) / SR - 0.05);
	} else {
		for (let f = fHi; f >= fLo; f--) if (mask[f]) return ((f + 1) * FRAME) / SR + 0.05;
	}
	return t;
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const isSentenceEnd = (w: string) => /[.!?]["')\]]?$/.test(w.trim());

function groupWords(words: Word[], mask: boolean[], gap: number): Word[][] {
	const groups: Word[][] = [];
	let cur: Word[] = [];
	for (const word of words) {
		const prev = cur[cur.length - 1];
		if (prev) {
			// Whisper's word edges are approximate; look for the real pause slightly around them.
			const lo = Math.min(prev.e, word.s) - 0.25;
			const hi = Math.max(prev.e, word.s) + 0.25;
			const pause = longestSilence(mask, lo, hi);
			const segLen = prev.e - cur[0].s;
			const split =
				pause >= gap || (isSentenceEnd(prev.w) && pause >= SENTENCE_GAP && segLen > LONG_SEGMENT);
			if (split) {
				groups.push(cur);
				cur = [];
			}
		}
		cur.push(word);
	}
	if (cur.length) groups.push(cur);
	return groups;
}

function finalize(raw: { start: number; end: number; text: string; words?: Word[] }[], mask: boolean[], duration: number, keepWords: boolean): Segment[] {
	const out: Segment[] = [];
	const sorted = raw
		.map((s) => ({ ...s, text: s.text.replace(/\s+/g, " ").trim() }))
		.filter((s) => s.text.length > 0 && Number.isFinite(s.start))
		.sort((a, b) => a.start - b.start);
	for (let i = 0; i < sorted.length; i++) {
		const s = sorted[i];
		const prevEnd = out.length ? out[out.length - 1].end : 0;
		const nextStart = sorted[i + 1]?.start ?? duration;
		let start = snap(mask, s.start, Math.max(prevEnd, s.start - 0.3), Math.min(s.end, s.start + 0.6), "start");
		let end = snap(mask, s.end, Math.max(start, s.end - 0.6), Math.min(nextStart, s.end + 0.3, duration), "end");
		start = r2(Math.max(start, prevEnd));
		end = r2(Math.min(Math.max(end, start + 0.1), duration));
		if (end <= start) continue;
		const seg: Segment = { id: out.length, start, end, text: s.text };
		if (keepWords && s.words) seg.words = s.words.map((w) => ({ w: w.w.trim(), s: r2(w.s), e: r2(w.e) }));
		out.push(seg);
	}
	return out;
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	if (args.sentences) {
		SENTENCE_GAP = 0;
		LONG_SEGMENT = 2.5;
	}
	const { hf, english } = resolveModel(args.model);
	const pcm = await decodePcm(args.input);
	const duration = pcm.length / SR;
	const mask = speechMask(pcm);
	console.error(`decoded ${duration.toFixed(2)} s of audio from ${args.input}`);

	env.allowLocalModels = false;
	const genOpts = {
		chunk_length_s: 30,
		stride_length_s: 5,
		...(english ? {} : { language: "english", task: "transcribe" }),
	};

	const regions = speechRegions(mask, args.gap, duration);
	console.error(`${regions.length} speech regions (pauses >= ${args.gap} s split regions)`);
	const dtype = { encoder_model: "fp32", decoder_model_merged: args.decoder } as Record<string, "fp32" | "q8">;
	const slice = (r: Region) => pcm.subarray(Math.floor(r.start * SR), Math.ceil(r.end * SR));

	let modelUsed = hf;
	const raw: { start: number; end: number; text: string; words?: Word[] }[] = [];
	try {
		// Word timestamps need cross-attention outputs, which the `_timestamped` exports provide.
		modelUsed = hf.endsWith("_timestamped") ? hf : `${hf}_timestamped`;
		const asr = await pipeline("automatic-speech-recognition", modelUsed, { dtype });
		for (const r of regions) {
			const res = (await asr(slice(r), { ...genOpts, return_timestamps: "word" })) as AsrOutput;
			const words: Word[] = res.chunks
				.map((c) => ({ w: c.text, s: r.start + c.timestamp[0], e: r.start + (c.timestamp[1] ?? c.timestamp[0]) }))
				.filter((w) => w.w.trim().length > 0);
			if (args.debug) {
				console.error(`-- region ${r.start.toFixed(2)}-${r.end.toFixed(2)}`);
				for (const w of words) console.error(`${w.s.toFixed(2)}\t${w.e.toFixed(2)}\t${w.w}`);
			}
			for (const g of groupWords(words, mask, args.gap)) {
				raw.push({ start: g[0].s, end: g[g.length - 1].e, text: g.map((w) => w.w).join(""), words: g });
			}
		}
		await asr.dispose();
	} catch (err) {
		console.error(`word timestamps failed (${(err as Error).message}); falling back to segment timestamps`);
		raw.length = 0;
		modelUsed = hf;
		const asr = await pipeline("automatic-speech-recognition", hf, { dtype });
		for (const r of regions) {
			const res = (await asr(slice(r), { ...genOpts, return_timestamps: true })) as AsrOutput;
			for (const c of res.chunks) {
				raw.push({ start: r.start + c.timestamp[0], end: r.start + (c.timestamp[1] ?? r.end - r.start), text: c.text });
			}
		}
		await asr.dispose();
	}

	const segments = finalize(raw, mask, duration, args.words);
	const doc = {
		version: 1,
		source: basename(args.input),
		durationSec: r2(duration),
		language: "en",
		model: modelUsed,
		segments,
	};
	mkdirSync(dirname(args.output), { recursive: true });
	writeFileSync(args.output, `${JSON.stringify(doc, null, "\t")}\n`);
	for (const s of segments) console.error(`${s.id}\t${s.start.toFixed(2)}\t${s.end.toFixed(2)}\t${s.text}`);
	console.error(`wrote ${segments.length} segments to ${args.output}`);
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
