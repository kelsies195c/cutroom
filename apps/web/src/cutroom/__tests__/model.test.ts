import { describe, expect, it } from "vitest";
import {
	assembleStoryboard,
	composePlan,
	detectSilences,
	findTakes,
	mapSegments,
	removeRanges,
	searchSegments,
	seqDuration,
	suggestChapters,
	toSource,
	toTimeline,
	toTimelineNear,
	type Shot,
} from "../model";
import { SAMPLE, toneForSegments } from "./fixtures";

const seq = [{ assetId: "a", start: 0, end: 60 }];

describe("sequence math", () => {
	it("removes ranges and maps times both ways", () => {
		const cut = removeRanges(seq, [{ assetId: "a", start: 10, end: 15 }]);
		expect(seqDuration(cut)).toBeCloseTo(55);
		expect(toTimeline(cut, "a", 20)).toBeCloseTo(15);
		expect(toTimeline(cut, "a", 12)).toBeNull();
		expect(toTimelineNear(cut, "a", 12)).toBeCloseTo(10);
		expect(toSource(cut, 15)).toEqual({ assetId: "a", t: 20 });
	});
	it("composes markers anchored to the source through later cuts", () => {
		const plan = composePlan(seq, { cuts: { tighten: [{ assetId: "a", start: 0, end: 10 }] }, markers: [{ time: 30, note: "B", assetId: "a", src: 30 }] });
		expect(plan.markers?.[0].time).toBeCloseTo(20);
	});
});

describe("silence detection", () => {
	it("finds the pauses between spoken lines", () => {
		const segs = [
			{ id: 0, start: 0.5, end: 3, text: "a" },
			{ id: 1, start: 5, end: 8, text: "b" },
			{ id: 2, start: 8.3, end: 10, text: "c" },
		];
		const { samples, sampleRate } = toneForSegments(segs, 11);
		const gaps = detectSilences(samples, sampleRate, { minGap: 0.6 });
		expect(gaps.some((g) => g.start > 2.9 && g.end < 5.1 && g.dur > 1.5)).toBe(true);
		expect(gaps.some((g) => g.start > 7.9 && g.end < 8.4)).toBe(false); // 0.3 s is below minGap
	});
});

describe("takes", () => {
	it("groups the four intro takes and picks a best one", () => {
		const groups = findTakes(SAMPLE.segments, { phrase: "Your plan says bench press" });
		expect(groups).toHaveLength(1);
		expect(groups[0].takes).toHaveLength(4);
		expect(groups[0].takes.map((t) => t.id)).toContain(groups[0].bestId);
	});
	it("flags stumbles", () => {
		const segs = [
			{ id: 0, start: 0, end: 4, text: "So um, the the bench is is taken" },
			{ id: 1, start: 5, end: 7, text: "So the bench is taken." },
		];
		const [g] = findTakes(segs, { phrase: "the bench is taken" });
		expect(g.bestId).toBe(g.takes[1].id);
		expect(g.takes[0].stumbles).toBeGreaterThan(0);
	});
});

describe("search and chapters", () => {
	it("finds the rest timer line and drops synonym-only grazes", () => {
		const m = searchSegments(SAMPLE.segments, "rest timer");
		expect(m).toHaveLength(1);
		expect(m[0].quote).toMatch(/rest timer/);
	});
	it("suggests at least three chapters starting at 0", () => {
		const timed = mapSegments(seq, SAMPLE.segments, "a");
		const ch = suggestChapters(timed, SAMPLE.durationSec);
		expect(ch.boundaries[0]).toBe(0);
		expect(ch.boundaries.length).toBeGreaterThanOrEqual(3);
		expect(ch.titles).toHaveLength(ch.boundaries.length);
	});
});

describe("storyboard", () => {
	const shot = (id: string, start: number, end: number): Shot => ({ id, start, end, label: id, quote: id, durationSec: end - start, durationLabel: "", assetId: "a" });
	const shots = [shot("s1", 0, 5), shot("s2", 10, 18), shot("s3", 20, 30)];
	it("orders, trims and measures against the target", () => {
		const r = assembleStoryboard(shots, ["s3", "s1"], { s2: { start: 11, end: 17 } }, 20);
		expect(r.shots.map((s) => s.id)).toEqual(["s3", "s1", "s2"]);
		expect(r.totalSec).toBeCloseTo(10 + 5 + 6);
		expect(r.fits).toBe(false);
		expect(r.overBy).toBeCloseTo(1);
	});
});
