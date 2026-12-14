"use client";

// Set by the tool dock around the generated screen: the Surface puts its title into the dock bar (slot) and lays its
// blocks out across the dock's width instead of stacking them like a sidebar.

import { createContext, useContext } from "react";

export const DockContext = createContext<{ slot: HTMLElement | null } | null>(null);
export const useDock = () => useContext(DockContext);

// Blocks that need the dock's whole width, and blocks that are big enough to sit in the main area. Everything else
// (stats, dials, switches, notes, buttons) is a control and goes in the narrow column on the left.
const FULL = new Set(["TranscriptStrip", "Waveform", "SortableList", "CardGrid", "Tabs"]);
const WIDE = new Set([...FULL, "Player", "Pick", "Card", "Section", "TextList", "ChipList", "Thumb", "TrimStrip"]);

function contains(node: unknown, names: Set<string>, depth = 0): boolean {
	if (!node || typeof node !== "object" || depth > 8) return false;
	if (Array.isArray(node)) return node.some((n) => contains(n, names, depth + 1));
	const n = node as { type?: unknown; typeName?: unknown; props?: Record<string, unknown> };
	if (n.type === "element" && typeof n.typeName === "string") {
		if (names.has(n.typeName)) return true;
		return Object.values(n.props ?? {}).some((v) => contains(v, names, depth + 1));
	}
	return false;
}

export type DockSize = "full" | "wide" | "narrow";
export const dockSize = (node: unknown): DockSize => (contains(node, FULL) ? "full" : contains(node, WIDE) ? "wide" : "narrow");
