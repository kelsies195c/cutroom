import { describe, expect, it } from "vitest";
import { quietWindows } from "@/transcription/audio";

describe("whisper windows for uploads", () => {
	it("cover the audio without overlap, at most 30 s each, cut at a quiet moment", () => {
		const sr = 16000;
		const audio = new Float32Array(sr * 95).map((_, i) => 0.3 * Math.sin(i / 7));
		// a quiet stretch at 28.0–28.3 s: the first cut should land there, not at 30 s
		audio.fill(0, Math.round(28 * sr), Math.round(28.3 * sr));
		const w = quietWindows({ audio });
		expect(w[0][0]).toBe(0);
		expect(w[0][1] / sr).toBeGreaterThan(28);
		expect(w[0][1] / sr).toBeLessThan(28.3);
		for (let k = 1; k < w.length; k++) expect(w[k][0]).toBe(w[k - 1][1]);
		for (const [a, b] of w) expect(b - a).toBeLessThanOrEqual(30 * sr);
		expect(w[w.length - 1][1]).toBe(audio.length);
	});
});
