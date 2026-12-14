import { describe, expect, it } from "vitest";
import { complementOf, findFillers, type Seg, seqDuration, spanToSource } from "../model";
import { createTools } from "../tools";
import { fakePort } from "./fixtures";

type R = Record<string, any>;

// 60 s, four lines; line 1 has an "um" and a mid-sentence hesitation, line 2 is about the weather
const w = (word: string, s: number, e: number) => ({ w: word, s, e });
const SEGS: Seg[] = [
	{ id: 0, start: 0, end: 10, text: "Hi, welcome back to the channel.", words: [w("Hi,", 0, 0.5), w("welcome", 0.6, 1), w("back", 1.1, 1.4), w("to", 1.5, 1.6), w("the", 1.7, 1.8), w("channel.", 1.9, 2.5)] },
	{ id: 1, start: 12, end: 22, text: "Today um we are going to look at the new lens.", words: [w("Today", 12, 12.4), w("um", 12.6, 13), w("we", 13.1, 13.3), w("are", 13.4, 13.6), w("going", 14.4, 14.8), w("to", 14.9, 15)] },
	{ id: 2, start: 25, end: 40, text: "The weather was awful on the shoot.", words: [w("The", 25, 25.2), w("weather", 25.3, 25.8)] },
	{ id: 3, start: 42, end: 60, text: "So here is what the lens does.", words: [w("So", 42, 42.2), w("here", 42.3, 42.5)] },
];

describe("removing parts", () => {
	it("finds filler words and hesitations inside a sentence, not pauses after one", () => {
		const f = findFillers(SEGS);
		expect(f.map((x) => x.kind)).toEqual(["filler", "hesitation"]);
		expect(f[0].word).toBe("um");
		expect(f[1].start).toBeCloseTo(13.68);
		expect(f[1].end).toBeCloseTo(14.32);
	});

	it("maps timeline spans to source and keeps the complement", () => {
		const seq = [
			{ assetId: "a", start: 0, end: 10 },
			{ assetId: "a", start: 20, end: 30 },
		];
		expect(spanToSource(seq, 5, 15)).toEqual([
			{ assetId: "a", start: 5, end: 10 },
			{ assetId: "a", start: 20, end: 25 },
		]);
		expect(complementOf(seq, [{ assetId: "a", start: 2, end: 22 }])).toEqual([
			{ assetId: "a", start: 0, end: 2 },
			{ assetId: "a", start: 22, end: 30 },
		]);
	});

	it("cuts the first N seconds, lines by id, and puts one back", async () => {
		const port = fakePort(SEGS, 60);
		const s = createTools(port, { landDelayMs: 0 });
		const first = (await s.tools["edit.remove"]({ range: { first: 10 } })) as R;
		expect(first.savedSec).toBe(10);
		expect(seqDuration(port.last()!.main)).toBe(50);
		const lines = (await s.tools["edit.remove"]({ ids: [0, 2] })) as R;
		expect(lines.count).toBe(2);
		expect(lines.cuts[1].text).toContain("weather");
		expect(seqDuration(port.last()!.main)).toBe(35);
		const back = (await s.tools["edit.remove"]({ ids: [0, 2], keep: [lines.cuts[1].id] })) as R;
		expect(back.count).toBe(1);
		expect(seqDuration(port.last()!.main)).toBe(50);
		expect(back.clip.cuts).toHaveLength(1);
	});

	it("keeps only the named lines with invert", async () => {
		const port = fakePort(SEGS, 60);
		const s = createTools(port, { landDelayMs: 0 });
		const r = (await s.tools["edit.remove"]({ ids: [1, 3], invert: true })) as R;
		expect(seqDuration(port.last()!.main)).toBe(28);
		expect(r.afterSec).toBe(28);
	});

	it("removes fillers and says how many of each", async () => {
		const port = fakePort(SEGS, 60);
		const s = createTools(port, { landDelayMs: 0 });
		const r = (await s.tools["edit.remove"]({ fillers: true })) as R;
		expect(r.count).toBe(2);
		expect(r.summary).toContain("1 filler word and 1 hesitation");
	});

	it("search + clips with [\"all\"] makes every moment a clip", async () => {
		const port = fakePort(SEGS, 60);
		const s = createTools(port, { landDelayMs: 0 });
		const m = (await s.tools["transcript.search"]({ query: "lens" })) as R;
		expect(m.count).toBe(2);
		const r = (await s.tools["edit.clips"]({ ids: ["all"] })) as R;
		expect(r.count).toBe(2);
		expect(port.last()!.clips).toHaveLength(2);
	});
});
