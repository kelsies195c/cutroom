// Saved tools: a generated screen's OpenUI Lang program, pinned to the Tools sidebar. Running one on another
// project renders the same program against that project's data: no model call.

import { create } from "zustand";
import { IndexedDBAdapter } from "@/services/storage/indexeddb-adapter";
import { generalizeProgram } from "./program";

export type SavedTool = {
	id: string;
	name: string;
	program: string;
	/** tool calls the program makes (Query/Mutation names), shown in the sidebar */
	calls: string[];
	createdAt: string;
	from?: string;
	builtin?: boolean;
};

export interface ToolStorage {
	list(): Promise<SavedTool[]>;
	put(tool: SavedTool): Promise<void>;
	remove(id: string): Promise<void>;
}

export function idbToolStorage(): ToolStorage {
	const db = new IndexedDBAdapter<SavedTool>({ dbName: "cutroom-tools", storeName: "tools" });
	return {
		list: async () => (await db.getAll()).map(({ id, name, program, calls, createdAt, from, builtin }) => ({ id, name, program, calls, createdAt, from, builtin })),
		put: (tool) => db.set({ key: tool.id, value: tool }),
		remove: (id) => db.remove(id),
	};
}

export const callsOf = (program: string) => [...new Set([...program.matchAll(/(?:Query|Mutation)\(\s*["']([^"']+)["']/g)].map((m) => m[1]))];

export function makeTool(name: string, program: string, from?: string): SavedTool {
	const generic = generalizeProgram(program);
	return {
		id: `tool-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
		name: name.trim() || "Untitled tool",
		program: generic,
		calls: callsOf(generic),
		createdAt: new Date().toISOString(),
		from,
	};
}

/** The pre-made tool: a tighten surface and a chapters surface, in tabs. */
export const PODCAST_CLEANUP: SavedTool = {
	id: "builtin-podcast-cleanup",
	name: "Podcast cleanup",
	builtin: true,
	createdAt: "2026-12-12T00:00:00.000Z",
	calls: ["edit.tighten", "chapters.suggest", "edit.chapters"],
	program: `root = Surface("Podcast cleanup", cut.summary, [tabs])
$minGap = 0.7
$restored = []
$view = "after"
$bounds = []
$titles = []
cut = Query("edit.tighten", {range: "all", minGap: $minGap, keep: $restored}, {cuts: [], count: 0, savedSec: 0, afterSec: 0, clip: null, summary: ""})
ch = Query("chapters.suggest", {}, {boundaries: [], titles: [], segments: []})
marks = Query("edit.chapters", {boundaries: $bounds, titles: $titles}, {text: "", timeLabels: [], summary: ""})
tabs = Tabs([cleanTab, chapTab])
cleanTab = Tab("Pauses", [stats, knobs, chips])
stats = Row([Stat("Saved", cut.savedSec, "s"), Stat("Cuts", cut.count), Stat("New length", cut.afterSec, "s")])
knobs = Row([Dial("Cut pauses longer than", $minGap, 0.2, 2, 0.1, "s"), BeforeAfter($view)])
chips = ChipList(cut.cuts, $restored, "Tap a cut to put it back")
chapTab = Tab("Chapters", [strip, titles, out])
strip = TranscriptStrip(ch.segments, $bounds, ch.boundaries)
titles = TextList($titles, ch.titles, marks.timeLabels)
out = Card([Text(marks.text, "mono"), Button("Copy for YouTube", @Copy(marks.text), "primary")], "Description")`,
};

type ToolsState = {
	tools: SavedTool[];
	loaded: boolean;
	load(storage?: ToolStorage): Promise<void>;
	save(tool: SavedTool, storage?: ToolStorage): Promise<void>;
	remove(id: string, storage?: ToolStorage): Promise<void>;
	/** a tool the user clicked, for the Ask panel to run */
	pending: SavedTool | null;
	run(tool: SavedTool | null): void;
};

let defaultStorage: ToolStorage | null = null;
const storageOf = (s?: ToolStorage) => s ?? (defaultStorage ??= idbToolStorage());

export const useSavedTools = create<ToolsState>((set, get) => ({
	tools: [PODCAST_CLEANUP],
	loaded: false,
	pending: null,
	async load(storage) {
		const saved = await storageOf(storage)
			.list()
			.catch(() => []);
		saved.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
		set({ tools: [...saved, PODCAST_CLEANUP], loaded: true });
	},
	async save(tool, storage) {
		await storageOf(storage).put(tool);
		set({ tools: [tool, ...get().tools.filter((t) => t.id !== tool.id)] });
	},
	async remove(id, storage) {
		if (id === PODCAST_CLEANUP.id) return;
		await storageOf(storage).remove(id);
		set({ tools: get().tools.filter((t) => t.id !== id) });
	},
	run: (tool) => set({ pending: tool }),
}));
