import { describe, expect, it } from "vitest";
import { generate } from "../generate";
import { completeStatements, extractProgram, generalizeProgram, guardProgram } from "../program";
import { promptLibrary } from "../prompt";

const schema = promptLibrary.toJSONSchema();
const names = Object.keys(promptLibrary.components);
const GOOD = `root = Surface("Tighten", cut.summary, [d])
$g = 0.6
cut = Query("edit.tighten", {range: "intro", minGap: $g}, {summary: ""})
d = Dial("Pause", $g, 0.2, 2, 0.1, "s")`;

describe("guard", () => {
	it("accepts a good screen", () => {
		const g = guardProgram(GOOD, schema, names);
		expect(g.fatal).toBeNull();
		expect(g.problems).toEqual([]);
	});
	it("flags unknown tools and a missing root", () => {
		const g = guardProgram(`x = Query("edit.magic", {}, {})\nroot2 = Text("hi")`, schema, names);
		expect(g.problems.join("\n")).toMatch(/unknown tool "edit.magic"/);
		expect(g.fatal).not.toBeNull();
	});
	it("strips fences and completes a half-streamed statement", () => {
		expect(extractProgram("```openui\nroot = Surface(\"a\", \"\", [])\n```")).toBe('root = Surface("a", "", [])');
		expect(completeStatements('root = Surface("a", "b", [x])\nx = Text("hel')).not.toMatch(/Text\("hel$/);
	});
});

describe("saved tools are generalized", () => {
	it("removes model picks so the tool chooses again on a new video", () => {
		const p = 'ch = Query("chapters.suggest", {pick: [{id: 0, title: "A"}, {id: 4, title: "B"}]}, {boundaries: []})';
		expect(generalizeProgram(p)).toBe('ch = Query("chapters.suggest", {}, {boundaries: []})');
		expect(generalizeProgram(GOOD)).toBe(GOOD);
	});
});

describe("self-heal", () => {
	const stream = (text: string) => new Response(new ReadableStream({ start: (c) => (c.enqueue(new TextEncoder().encode(text)), c.close()) }));
	it("retries once with the problems when the first screen has no root", async () => {
		const bodies: any[] = [];
		const replies = ['x = Text("no root")', GOOD];
		const res = await generate({
			question: "tighten",
			schema,
			componentNames: names,
			fetcher: (async (_u: string, init: RequestInit) => (bodies.push(JSON.parse(String(init.body))), stream(replies.shift()!))) as unknown as typeof fetch,
		});
		expect(res.retried).toBe(true);
		expect(res.program).toBe(GOOD);
		expect(bodies[1].retry).toMatch(/root = Surface/);
	});
	it("shows the model's words as a Note when it answers in prose twice", async () => {
		const res = await generate({
			question: "make the colors warmer",
			schema,
			componentNames: names,
			fetcher: (async () => stream('Sorry, "color grading" isn\'t something I can do here.')) as unknown as typeof fetch,
		});
		expect(res.retried).toBe(true);
		expect(res.program).toMatch(/^root = Surface\("No edit for this one"/);
		expect(res.program).toContain("color grading");
		expect(guardProgram(res.program, schema, names).problems).toEqual([]);
	});
	it("merges a follow-up patch into the current screen", async () => {
		const res = await generate({
			question: "more aggressive",
			base: GOOD,
			schema,
			componentNames: names,
			fetcher: (async () => stream("$g = 0.3")) as unknown as typeof fetch,
		});
		expect(res.program).toMatch(/\$g = 0\.3/);
		expect(res.program).toMatch(/root = Surface/);
	});
});

describe("extractProgram", () => {
	it("turns a Query held in a $state into a plain statement, refs included", () => {
		const raw = `$picks = Query("teaser.shots", {seconds: 30}, {shots: [], ids: []})\n$order = []\nb = SortableList(@Each($picks.shots, "s", Text(s.label)), $order, $picks.ids)`;
		const p = extractProgram(raw);
		expect(p).toContain(`picks = Query("teaser.shots"`);
		expect(p).not.toContain("$picks");
		expect(p).toContain("$order");
	});
});

describe("wiring guard", () => {
	it("flags a block never shown and a Query listed in root", async () => {
		const { wiringProblems } = await import("../program");
		const p = [
			'root = Surface("Supercut", m.summary, [found, board])',
			'm = Query("transcript.search", {query: "x"}, {moments: [], summary: ""})',
			'board = Query("edit.storyboard", {shots: m.moments}, {shots: []})',
			'found = Text(m.summary, "muted")',
			"grid = CardGrid([])",
		].join("\n");
		const probs = wiringProblems(p);
		expect(probs.some((x) => x.startsWith('root: "board"'))).toBe(true);
		expect(probs.some((x) => x.startsWith("grid:"))).toBe(true);
		expect(probs.some((x) => x.startsWith("found:"))).toBe(false);
	});
	it("flags a tool input that no control changes", async () => {
		const { wiringProblems } = await import("../program");
		const p = ["$gap = 2", "$t = 1.5", 's = Query("audio.silences", {minGap: $gap, threshold: $t}, {gaps: []})', 'k = Slider("Min pause", $gap, 0.5, 5, 0.5)'].join("\n");
		const probs = wiringProblems(p);
		expect(probs.some((x) => x.startsWith("$t "))).toBe(true);
		expect(probs.some((x) => x.startsWith("$gap "))).toBe(false);
	});
});

describe("worked examples", () => {
	it("pass the guard, wiring included", async () => {
		const { EXAMPLES } = await import("../prompt");
		const schema = promptLibrary.toJSONSchema();
		const names = Object.keys(promptLibrary.components);
		for (const ex of EXAMPLES) {
			const program = ex.split("\n").slice(1).join("\n");
			expect(guardProgram(program, schema, names).problems, ex.split("\n")[0]).toEqual([]);
		}
	});
});
