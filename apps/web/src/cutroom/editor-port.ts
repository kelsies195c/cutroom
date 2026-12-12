// The EditorPort over OpenCut's EditorCore. A preview is shown on the REAL timeline (tracks, audio, playback,
// bookmarks, canvas), with the state from before kept aside. Apply pushes one undoable command (before -> after);
// Discard puts the "before" state back. Upstream's previewElements overlay can only patch existing elements, while
// our edits add, remove and reorder them, so we snapshot whole scenes, the same way commitPreview's
// TracksSnapshotCommand does for tracks.

import type { EditorCore } from "@/core";
import { Command } from "@/commands/base-command";
import type { TProjectSettings } from "@/project/types";
import type { OverlayTrack, SceneTracks, TScene, VideoElement, VideoTrack } from "@/timeline";
import { generateUUID } from "@/utils/id";
import { mediaTime, TICKS_PER_SECOND, type MediaTime } from "@/wasm";
import { decodeAudioToFloat32 } from "@/media/audio";
import type { Plan, Range, Sequence } from "./model";
import type { AssetInfo, BaseState, EditorPort } from "./tools";
import { getTranscript, hasTranscript } from "./transcripts";

type Snapshot = { scenes: TScene[]; settings: TProjectSettings };
export const CLIPS_TRACK_ID = "cutroom-clips";

const sec = (t: number) => t / TICKS_PER_SECOND;
const ticks = (s: number) => Math.round(s * TICKS_PER_SECOND);

class CutroomEditCommand extends Command {
	constructor(
		private editor: EditorCore,
		private before: Snapshot,
		private after: Snapshot,
	) {
		super();
	}
	execute() {
		restore(this.editor, this.after);
		return undefined;
	}
	undo() {
		restore(this.editor, this.before);
	}
}

function snapshot(editor: EditorCore): Snapshot {
	return { scenes: editor.scenes.getScenes(), settings: editor.project.getActive().settings };
}

function restore(editor: EditorCore, snap: Snapshot) {
	const project = editor.project.getActive();
	if (project && project.settings !== snap.settings) editor.project.setActiveProject({ project: { ...project, settings: snap.settings } });
	editor.scenes.setScenes({ scenes: snap.scenes });
	const tracks = editor.scenes.getActiveSceneOrNull()?.tracks;
	if (tracks) editor.timeline.updateTracks(tracks);
	editor.save.markDirty();
}

/** The main track as source ranges (video elements only, in timeline order). */
export function sequenceFromTracks(tracks: SceneTracks): Sequence {
	return tracks.main.elements
		.filter((e): e is VideoElement => e.type === "video")
		.sort((a, b) => a.startTime - b.startTime)
		.map((e) => ({ assetId: e.mediaId, start: sec(e.trimStart), end: sec(e.trimStart + e.duration) }));
}

export function buildTracks(before: SceneTracks, plan: Plan, cover?: { scaleX: number; scaleY: number }): SceneTracks {
	const templates = new Map<string, VideoElement>();
	for (const e of before.main.elements) if (e.type === "video" && !templates.has(e.mediaId)) templates.set(e.mediaId, e);
	const place = (r: Range, at: number, name?: string): VideoElement | null => {
		const tpl = templates.get(r.assetId);
		if (!tpl) return null;
		const srcTotal = tpl.sourceDuration ?? tpl.trimStart + tpl.duration + tpl.trimEnd;
		const a = ticks(r.start);
		const b = Math.min(ticks(r.end), srcTotal);
		const el: VideoElement = {
			...tpl,
			id: generateUUID(),
			name: name ?? tpl.name,
			startTime: mediaTime({ ticks: at }),
			trimStart: mediaTime({ ticks: a }),
			duration: mediaTime({ ticks: b - a }),
			trimEnd: mediaTime({ ticks: Math.max(0, srcTotal - b) }),
		};
		if (cover) el.params = { ...el.params, "transform.scaleX": cover.scaleX, "transform.scaleY": cover.scaleY };
		return el;
	};
	let acc = 0;
	const main: VideoElement[] = [];
	for (const r of plan.main) {
		const el = place(r, acc);
		if (el) {
			main.push(el);
			acc += el.duration;
		}
	}
	const others = before.main.elements.filter((e) => e.type !== "video");
	const overlay = before.overlay.filter((t) => t.id !== CLIPS_TRACK_ID);
	if (plan.clips.length) {
		const elements = plan.clips.map((c) => place(c.range, ticks(c.at), c.name)).filter((e): e is VideoElement => !!e);
		const track: VideoTrack = { id: CLIPS_TRACK_ID, name: "Clips", type: "video", elements, muted: true, hidden: false };
		overlay.unshift(track as OverlayTrack);
	}
	return { ...before, overlay, main: { ...before.main, elements: [...main, ...others] as VideoTrack["elements"] } };
}

export function createEditorPort(editor: EditorCore): EditorPort & {
	mediaUrl(assetId: string): string | null;
	seek(seconds: number): void;
} {
	let before: Snapshot | null = null;
	const audioCache = new Map<string, Promise<{ samples: Float32Array; sampleRate: number } | null>>();
	const urls = new Map<string, string>();

	const activeOf = (snap: Snapshot) => snap.scenes.find((s) => s.id === editor.scenes.getActiveSceneOrNull()?.id) ?? snap.scenes[0];
	const baseTracks = () => (before ? activeOf(before).tracks : editor.scenes.getActiveScene().tracks);

	return {
		base(): BaseState {
			const seq = sequenceFromTracks(baseTracks());
			const totals = new Map<string, number>();
			for (const r of seq) totals.set(r.assetId, (totals.get(r.assetId) ?? 0) + r.end - r.start);
			const primary = [...totals].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
			return { seq, primary };
		},
		transcript: (assetId) => getTranscript(assetId),
		audio(assetId) {
			let p = audioCache.get(assetId);
			if (!p) {
				const asset = editor.media.getAssets().find((a) => a.id === assetId);
				p = asset
					? decodeAudioToFloat32({ audioBlob: asset.file, sampleRate: 16000 }).catch((err) => {
							console.warn("[cutroom] could not decode audio", err);
							return null;
						})
					: Promise.resolve(null);
				audioCache.set(assetId, p);
			}
			return p;
		},
		selection() {
			const refs = editor.selection.getSelectedElements();
			if (!refs.length) return null;
			const els = editor.timeline.getElementsWithTracks({ elements: refs }).map((x) => x.element);
			if (!els.length) return null;
			return { from: sec(Math.min(...els.map((e) => e.startTime))), to: sec(Math.max(...els.map((e) => e.startTime + e.duration))) };
		},
		preview(plan) {
			const project = editor.project.getActive();
			if (!project) return;
			if (!before) {
				before = snapshot(editor);
				// Don't autosave a preview: a reload brings back the timeline from before it.
				editor.save.pause();
			}
			if (!plan) {
				restore(editor, before);
				return;
			}
			const active = activeOf(before);
			let settings = before.settings;
			let cover: { scaleX: number; scaleY: number } | undefined;
			if (plan.aspect && plan.aspect !== "16:9") {
				const base = before.settings.canvasSize;
				const long = Math.max(base.width, base.height);
				const canvasSize = plan.aspect === "9:16" ? { width: Math.round((long * 9) / 16), height: long } : { width: long, height: long };
				settings = { ...before.settings, canvasSize, canvasSizeMode: "custom" };
				const asset = editor.media.getAssets().find((a) => a.id === plan.main[0]?.assetId);
				const vw = asset?.width ?? 1920;
				const vh = asset?.height ?? 1080;
				const contain = Math.min(canvasSize.width / vw, canvasSize.height / vh);
				const coverS = Math.max(canvasSize.width / vw, canvasSize.height / vh);
				cover = { scaleX: coverS / contain, scaleY: coverS / contain };
			}
			const tracks = buildTracks(active.tracks, plan, cover);
			const bookmarks = plan.markers
				? plan.markers.map((m) => ({ time: mediaTime({ ticks: ticks(m.time) }) as MediaTime, note: m.note, color: "#f59e0b" }))
				: active.bookmarks;
			const scenes = before.scenes.map((s) => (s.id === active.id ? { ...s, tracks, bookmarks } : s));
			restore(editor, { scenes, settings });
		},
		apply() {
			if (!before) return false;
			const after = snapshot(editor);
			editor.command.push({ command: new CutroomEditCommand(editor, before, after) });
			before = null;
			editor.save.resume();
			editor.save.markDirty();
			return true;
		},
		discard() {
			if (!before) return false;
			restore(editor, before);
			before = null;
			editor.save.resume();
			editor.save.markDirty();
			return true;
		},
		isPreviewing: () => before !== null,
		tracks() {
			const t = editor.scenes.getActiveSceneOrNull()?.tracks;
			if (!t) return [];
			return [...t.overlay, t.main, ...t.audio].map((tr) => ({ name: tr.name, type: tr.type, count: tr.elements.length }));
		},
		assets(): AssetInfo[] {
			return editor.media.getAssets().map((a) => ({ id: a.id, name: a.name, type: a.type, durationSec: a.duration ?? 0, transcribed: hasTranscript(a.id) }));
		},
		mediaUrl(assetId) {
			const asset = editor.media.getAssets().find((a) => a.id === assetId);
			if (!asset) return null;
			if (asset.url) return asset.url;
			let u = urls.get(assetId);
			if (!u) {
				u = URL.createObjectURL(asset.file);
				urls.set(assetId, u);
			}
			return u;
		},
		seek(seconds) {
			editor.playback.seek({ time: mediaTime({ ticks: ticks(Math.max(0, seconds)) }) });
		},
	};
}
