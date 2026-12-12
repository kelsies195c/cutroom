import { describe, expect, it } from "vitest";
import { callsOf, makeTool, PODCAST_CLEANUP, type SavedTool, type ToolStorage, useSavedTools } from "../saved-tools";

const memoryStorage = (): ToolStorage => {
	const m = new Map<string, SavedTool>();
	return { list: async () => [...m.values()], put: async (t) => void m.set(t.id, t), remove: async (id) => void m.delete(id) };
};

describe("saved tools", () => {
	it("save, load in a fresh session, remove; the built-in stays", async () => {
		const store = memoryStorage();
		const t = makeTool("Tighten intro", 'root = Surface("t", "", [])\nc = Query("edit.tighten", {range: "intro", pick: [1]}, {})', "Sample");
		expect(t.program).not.toMatch(/pick/);
		expect(t.calls).toEqual(["edit.tighten"]);
		await useSavedTools.getState().save(t, store);
		useSavedTools.setState({ tools: [], loaded: false });
		await useSavedTools.getState().load(store);
		expect(useSavedTools.getState().tools.map((x) => x.name)).toEqual(["Tighten intro", "Podcast cleanup"]);
		await useSavedTools.getState().remove(t.id, store);
		await useSavedTools.getState().remove(PODCAST_CLEANUP.id, store);
		expect(useSavedTools.getState().tools.map((x) => x.id)).toEqual([PODCAST_CLEANUP.id]);
	});
	it("the built-in Podcast cleanup calls tighten and chapters", () => {
		expect(callsOf(PODCAST_CLEANUP.program)).toEqual(["edit.tighten", "chapters.suggest", "edit.chapters"]);
	});
});
