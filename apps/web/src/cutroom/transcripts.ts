// Transcripts per media asset: bundled for the sample, Whisper in the browser for uploads. Kept in IndexedDB.

import { IndexedDBAdapter } from "@/services/storage/indexeddb-adapter";
import { transcriptionService } from "@/services/transcription/service";
import { decodeAudioToFloat32 } from "@/media/audio";
import type { MediaAsset } from "@/media/types";
import type { Seg } from "./model";

type Stored = { segments: Seg[]; source?: string };
const memory = new Map<string, Seg[]>();
let db: IndexedDBAdapter<Stored> | null = null;
const store = () => (db ??= new IndexedDBAdapter<Stored>({ dbName: "cutroom-transcripts", storeName: "transcripts" }));

export type TranscribeStatus = { assetId: string; name: string; progress: number; message: string; error?: string } | null;
const statusListeners = new Set<(s: TranscribeStatus) => void>();
let status: TranscribeStatus = null;
const running = new Map<string, Promise<Seg[] | null>>();

// Read-back hooks for apps/web/scripts/upload-check.mjs (like __cutroomEditor): the live status and finished transcripts.
const hook = () => (typeof window === "undefined" ? null : (window as unknown as { __cutroomTranscribe?: TranscribeStatus; __cutroomTranscribed?: Record<string, { segments: number }> }));

function setStatus(s: TranscribeStatus) {
	status = s;
	const h = hook();
	if (h) h.__cutroomTranscribe = s;
	statusListeners.forEach((fn) => fn(s));
}
export const getTranscribeStatus = () => status;
export function onTranscribeStatus(fn: (s: TranscribeStatus) => void) {
	statusListeners.add(fn);
	return () => statusListeners.delete(fn);
}

export function normalizeSegments(raw: { start: number; end: number; text: string; words?: Seg["words"] }[]): Seg[] {
	const out: Seg[] = [];
	for (const r of [...raw].sort((a, b) => a.start - b.start)) {
		const text = (r.text ?? "").trim();
		if (!text || !(r.end > r.start)) continue;
		const prev = out[out.length - 1];
		const start = prev ? Math.max(r.start, prev.end) : r.start;
		if (r.end - start < 0.05) continue;
		out.push({ id: out.length, start: Math.round(start * 100) / 100, end: Math.round(r.end * 100) / 100, text, ...(r.words ? { words: r.words } : {}) });
	}
	return out;
}

export const hasTranscript = (assetId: string) => memory.has(assetId);

export async function setTranscript(assetId: string, segments: Seg[], source?: string) {
	memory.set(assetId, segments);
	const h = hook();
	if (h) h.__cutroomTranscribed = { ...h.__cutroomTranscribed, [assetId]: { segments: segments.length } };
	await store()
		.set({ key: assetId, value: { segments, source } })
		.catch((err) => console.warn("[cutroom] could not store transcript", err));
}

export async function getTranscript(assetId: string, waitForRunning = true): Promise<Seg[] | null> {
	const m = memory.get(assetId);
	if (m) return m;
	const stored = await store()
		.get(assetId)
		.catch(() => null);
	if (stored?.segments?.length) {
		memory.set(assetId, stored.segments);
		return stored.segments;
	}
	return (waitForRunning && running.get(assetId)) || null;
}

/** Transcribe an uploaded video or audio file with Whisper in a web worker, once. */
export function ensureTranscript(asset: MediaAsset): Promise<Seg[] | null> {
	if (memory.has(asset.id)) return Promise.resolve(memory.get(asset.id)!);
	const existing = running.get(asset.id);
	if (existing) return existing;
	const job = (async () => {
		// not waitForRunning: the running job is this one
		const stored = await getTranscript(asset.id, false);
		if (stored) return stored;
		try {
			setStatus({ assetId: asset.id, name: asset.name, progress: 0, message: "Reading audio…" });
			const { samples } = await decodeAudioToFloat32({ audioBlob: asset.file, sampleRate: 16000 });
			setStatus({ assetId: asset.id, name: asset.name, progress: 0, message: "Loading Whisper…" });
			// The worker reports the model download, then real progress after each ~30 s window of audio.
			const audioSec = samples.length / 16000;
			let started = 0;
			const result = await transcriptionService.transcribe({
				audioData: samples,
				language: "en",
				modelId: "whisper-tiny",
				onProgress: (p) => {
					if (p.status === "loading-model" && p.progress < 100) {
						setStatus({ assetId: asset.id, name: asset.name, progress: Math.round(p.progress), message: "Loading Whisper (first time only)…" });
					} else if (p.status === "transcribing") {
						started ||= Date.now();
						const pct = Math.round(p.progress);
						const elapsed = (Date.now() - started) / 1000;
						const left = pct > 0 ? (elapsed / pct) * (100 - pct) : audioSec * 0.2;
						const eta = pct >= 100 ? "" : left > 90 ? ` · about ${Math.round(left / 60)} min left` : left > 5 ? ` · about ${Math.round(left / 5) * 5} s left` : "";
						setStatus({ assetId: asset.id, name: asset.name, progress: pct, message: `Transcribing in your browser…${eta}` });
					}
				},
			});
			// a transcript stored meanwhile (the sample's precomputed one) wins over a whisper-tiny pass
			if (memory.has(asset.id)) {
				setStatus(null);
				return memory.get(asset.id)!;
			}
			const segments = normalizeSegments(result.segments);
			await setTranscript(asset.id, segments, "whisper-tiny");
			setStatus(null);
			return segments;
		} catch (err) {
			console.error("[cutroom] transcription failed", err);
			setStatus({ assetId: asset.id, name: asset.name, progress: 0, message: "Transcription failed", error: err instanceof Error ? err.message : String(err) });
			return null;
		} finally {
			running.delete(asset.id);
		}
	})();
	running.set(asset.id, job);
	return job;
}
