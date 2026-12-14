import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { findTakes, type Seg } from "../model";

// The raw-tape sample: the same line said four times (two broken off, "let's start over", a false start).
const TAPE: { segments: Seg[] } = JSON.parse(readFileSync(new URL("../../../public/sample-takes/transcript.json", import.meta.url), "utf8"));

describe("raw-tape sample", () => {
	it("finds the retakes of one line and picks a clean, complete one", () => {
		const [g] = findTakes(TAPE.segments, { phrase: "These are challenges that no single nation can confront alone" });
		expect(g.takes.length).toBeGreaterThanOrEqual(3);
		const best = g.takes.find((t) => t.best)!;
		expect(best.text).toMatch(/confront alone/);
		expect(best.stumbleLabel).not.toMatch(/incomplete|restart/);
	});
});
