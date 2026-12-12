import { describe, expect, it } from "vitest";
import { seqDuration } from "../model";
import { createTools } from "../tools";
import { fakePort, SAMPLE } from "./fixtures";

type R = Record<string, any>;

describe("tools against a fake editor", () => {
	it("tighten previews cuts, restores a chip, applies", async () => {
		const port = fakePort();
		const s = createTools(port, { landDelayMs: 0 });
		const r = (await s.tools["edit.tighten"]({ range: "intro", minGap: 0.6 })) as R;
		expect(r.count).toBeGreaterThan(0);
		expect(r.savedSec).toBeGreaterThan(0);
		expect(port.isPreviewing()).toBe(true);
		const before = seqDuration(port.last()!.main);
		const kept = (await s.tools["edit.tighten"]({ range: "intro", minGap: 0.6, keep: [r.cuts[0].id] })) as R;
		expect(kept.count).toBe(r.count - 1);
		expect(seqDuration(port.last()!.main)).toBeGreaterThan(before);
		expect(((await s.apply()) as R).applied).toBe(true);
		expect(port.log.at(-1)).toBe("apply");
		expect(seqDuration(port.base().seq)).toBeLessThan(SAMPLE.durationSec);
	});

	it("a higher minGap cuts fewer pauses", async () => {
		const s = createTools(fakePort(), { landDelayMs: 0 });
		const low = (await s.tools["edit.tighten"]({ range: "all", minGap: 0.4 })) as R;
		const high = (await s.tools["edit.tighten"]({ range: "all", minGap: 1.6 })) as R;
		expect(high.count).toBeLessThan(low.count);
	});

	it("best take keeps one take and removes the rest", async () => {
		const port = fakePort();
		const s = createTools(port, { landDelayMs: 0 });
		const phrase = "Bennu preserves the history of the solar system";
		const takes = (await s.tools["takes.find"]({ phrase })) as R;
		expect(takes.takes).toHaveLength(2);
		const first = takes.takes[0];
		await s.tools["edit.useTake"]({ takeId: first.id, phrase });
		const main = port.last()!.main;
		// keeping the short take removes the whole long take after it
		const second = takes.takes[1];
		expect(seqDuration(main)).toBeCloseTo(SAMPLE.durationSec - (second.end - (first.end + 0.15)), 0);
	});

	it("chapters put markers on the timeline and give YouTube text", async () => {
		const port = fakePort();
		const s = createTools(port, { landDelayMs: 0 });
		const ch = (await s.tools["chapters.suggest"]({})) as R;
		const r = (await s.tools["edit.chapters"]({ boundaries: ch.boundaries, titles: ch.titles })) as R;
		expect(r.text.split("\n")[0]).toMatch(/^0:00 /);
		expect(port.last()!.markers!.length).toBe(ch.boundaries.length);
	});

	it("chapter picks by segment id or by seconds land on segment starts", async () => {
		const s = createTools(fakePort(), { landDelayMs: 0 });
		const byId = (await s.tools["chapters.suggest"]({ pick: [{ id: 0, title: "A" }, { id: 6, title: "B" }] })) as R;
		const bySec = (await s.tools["chapters.suggest"]({ pick: [{ at: 0, title: "A" }, { at: 56, title: "B" }] })) as R;
		expect(byId.boundaries).toEqual(bySec.boundaries);
		expect(byId.boundaries[1]).toBeCloseTo(SAMPLE.segments[6].start);
	});

	it("search + clips puts the chosen moments on a clips track", async () => {
		const port = fakePort();
		const s = createTools(port, { landDelayMs: 0 });
		const m = (await s.tools["transcript.search"]({ query: "Antarctica" })) as R;
		const r = (await s.tools["edit.clips"]({ ids: m.ids })) as R;
		expect(r.count).toBe(1);
		expect(port.last()!.clips).toHaveLength(1);
	});

	it("storyboard assembles a teaser near the target and switches aspect", async () => {
		const port = fakePort();
		const s = createTools(port, { landDelayMs: 0 });
		const picks = (await s.tools["teaser.shots"]({ seconds: 30 })) as R;
		const sb = (await s.tools["edit.storyboard"]({ shots: picks.shots, target: 30, aspect: "9:16" })) as R;
		expect(sb.totalSec).toBeLessThanOrEqual(30.5);
		expect(sb.totalSec).toBeGreaterThan(20);
		expect(port.last()!.aspect).toBe("9:16");
	});

	it("discard puts the timeline back", async () => {
		const port = fakePort();
		const s = createTools(port, { landDelayMs: 0 });
		await s.tools["edit.tighten"]({ range: "all" });
		await s.discard();
		expect(port.isPreviewing()).toBe(false);
		expect(seqDuration(port.base().seq)).toBeCloseTo(SAMPLE.durationSec);
	});
});

describe("ranges", () => {
	it("last N seconds resolves against the timeline end", async () => {
		const s = createTools(fakePort(), { landDelayMs: 0 });
		const r = (await s.tools["edit.tighten"]({ range: { last: 30 } })) as Record<string, any>;
		expect(r.range.from).toBeCloseTo(SAMPLE.durationSec - 30, 1);
		expect(r.range.to).toBeCloseTo(SAMPLE.durationSec, 1);
	});
});
