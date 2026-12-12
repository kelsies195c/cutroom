"use client";

// What generated components may ask of the editor: media URLs, decoded audio, before/after, seeking.

import { createContext, useContext } from "react";

export type Host = {
	mediaUrl(assetId: string | null | undefined): string | null;
	primary(): string | null;
	audio(assetId: string): Promise<{ samples: Float32Array; sampleRate: number } | null>;
	setBefore(before: boolean): void;
	seek(seconds: number): void;
};

const noop: Host = {
	mediaUrl: () => null,
	primary: () => null,
	audio: async () => null,
	setBefore: () => {},
	seek: () => {},
};

export const HostContext = createContext<Host>(noop);
export const useHost = () => useContext(HostContext);

/** A clip-like value from a tool result: {start, end, assetId?, id?}. */
export type ClipLike = { id?: string; start: number; end: number; assetId?: string; label?: string; cuts?: { start: number; end: number }[] };

export function asClip(v: unknown): ClipLike | null {
	if (!v || typeof v !== "object") return null;
	const c = v as Record<string, unknown>;
	const start = Number(c.start);
	const end = Number(c.end);
	if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
	return {
		id: c.id != null ? String(c.id) : undefined,
		start,
		end,
		assetId: typeof c.assetId === "string" ? c.assetId : undefined,
		label: typeof c.label === "string" ? c.label : undefined,
		cuts: Array.isArray(c.cuts) ? (c.cuts as { start: number; end: number }[]) : undefined,
	};
}
