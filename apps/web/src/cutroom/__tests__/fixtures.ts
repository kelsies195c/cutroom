import { readFileSync } from "node:fs";
import type { Seg } from "../model";
import type { EditorPort } from "../tools";
import type { Plan } from "../model";

export const SAMPLE: { durationSec: number; segments: Seg[] } = JSON.parse(readFileSync(new URL("../../../public/sample/transcript.json", import.meta.url), "utf8"));

/** Audio with a tone where the transcript has speech and silence between: 16 kHz. */
export function toneForSegments(segs: Seg[], durationSec: number, sr = 16000) {
	const samples = new Float32Array(Math.ceil(durationSec * sr));
	for (const s of segs) for (let i = Math.floor(s.start * sr); i < Math.min(samples.length, s.end * sr); i++) samples[i] = 0.3 * Math.sin((2 * Math.PI * 220 * i) / sr);
	return { samples, sampleRate: sr };
}

/** A fake EditorPort over one asset: records every preview, apply and discard. */
export function fakePort(segs = SAMPLE.segments, durationSec = SAMPLE.durationSec) {
	const audio = toneForSegments(segs, durationSec);
	const log: string[] = [];
	let previewing = false;
	let last: Plan | null = null;
	let committed = [{ assetId: "a1", start: 0, end: durationSec }];
	const port: EditorPort & { last(): Plan | null; log: string[] } = {
		base: () => ({ seq: committed, primary: "a1" }),
		transcript: async () => segs,
		audio: async () => audio,
		selection: () => null,
		preview(plan) {
			previewing = true;
			last = plan;
			log.push(plan ? `preview ${plan.main.length} ranges` : "preview base");
		},
		apply() {
			if (!previewing) return false;
			if (last) committed = last.main;
			previewing = false;
			log.push("apply");
			return true;
		},
		discard() {
			if (!previewing) return false;
			previewing = false;
			last = null;
			log.push("discard");
			return true;
		},
		isPreviewing: () => previewing,
		tracks: () => [{ name: "Main Track", type: "video", count: committed.length }],
		assets: () => [{ id: "a1", name: "sample.mp4", type: "video", durationSec, transcribed: true }],
		last: () => last,
		log,
	};
	return port;
}
