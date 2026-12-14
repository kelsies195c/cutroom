// The sample project: a bundled video with a precomputed transcript, so every surface works at once.
// Swap the files in public/sample/ (video + transcript.json + meta.json) to change it.

import type { EditorCore } from "@/core";
import { processMediaAssets } from "@/media/processing";
import { buildElementFromMedia } from "@/timeline/element-utils";
import { mediaTimeFromSeconds, ZERO_MEDIA_TIME } from "@/wasm";
import { normalizeSegments, setTranscript } from "./transcripts";

export type SampleMeta = { title: string; video: string; transcript: string; durationSec: number; suggestions: string[]; credit?: string };

// Two samples: the NASA interview (every surface) and a raw tape where the same line is said several times (best
// take). Each remembers its project id in localStorage under its flag.
// v2: the NASA interview sample (v1 was a generated voiceover)
export const SAMPLE_FLAG = "cutroom.sample.v2";
export const SAMPLES = {
	main: { dir: "sample", flag: SAMPLE_FLAG },
	takes: { dir: "sample-takes", flag: "cutroom.sample.takes.v1" },
} as const;
export type SampleKind = keyof typeof SAMPLES;

/** Which sample a project is, if any. */
export function sampleOf(projectId: string | null): SampleKind | null {
	if (!projectId || typeof localStorage === "undefined") return null;
	for (const k of Object.keys(SAMPLES) as SampleKind[]) if (localStorage.getItem(SAMPLES[k].flag) === projectId) return k;
	return null;
}

export const loadSampleMeta = async (kind: SampleKind = "main"): Promise<SampleMeta> => (await fetch(`/${SAMPLES[kind].dir}/meta.json`)).json();

/** Create a sample project and return its id. */
export async function createSampleProject(editor: EditorCore, kind: SampleKind = "main"): Promise<string> {
	const meta = await loadSampleMeta(kind);
	const id = await editor.project.createNewProject({ name: meta.title });
	localStorage.setItem(SAMPLES[kind].flag, id);
	return id;
}

/** The sample's project if it still exists, else a new one. */
export async function openSampleProject(editor: EditorCore, kind: SampleKind): Promise<string> {
	const id = localStorage.getItem(SAMPLES[kind].flag);
	if (id && editor.project.getSavedProjects().some((p) => p.id === id)) return id;
	return createSampleProject(editor, kind);
}

const filling = new Map<string, Promise<void>>();

/** Fill an open, empty project with the sample video, its transcript and one clip on the main track. Once per project. */
export function fillSampleProject(editor: EditorCore, kind: SampleKind = "main"): Promise<void> {
	const id = editor.project.getActive()?.metadata.id ?? "";
	let job = filling.get(id);
	if (!job) {
		job = fill(editor, kind);
		filling.set(id, job);
	}
	return job;
}

async function fill(editor: EditorCore, kind: SampleKind): Promise<void> {
	const project = editor.project.getActive();
	if (!project || editor.media.getAssets().length) return;
	const meta = await loadSampleMeta(kind);
	const dir = SAMPLES[kind].dir;
	const [blob, transcript] = await Promise.all([
		fetch(`/${dir}/${meta.video}`).then((r) => r.blob()),
		fetch(`/${dir}/${meta.transcript}`).then((r) => r.json()),
	]);
	const file = new File([blob], meta.video, { type: blob.type || "video/mp4" });
	const [processed] = await processMediaAssets({ files: [file] });
	if (!processed) throw new Error("Could not read the sample video");
	const asset = await editor.media.addMediaAsset({ projectId: project.metadata.id, asset: processed });
	if (!asset) throw new Error("Could not store the sample video");
	await setTranscript(asset.id, normalizeSegments(transcript.segments), "precomputed");
	placeOnTimeline(editor, asset, meta.durationSec);
}

/** Put a media asset on the main track at 0. */
export function placeOnTimeline(editor: EditorCore, asset: { id: string; type: string; name: string; duration?: number }, fallbackSec = 10) {
	const element = buildElementFromMedia({
		mediaId: asset.id,
		mediaType: asset.type as never,
		name: asset.name,
		duration: mediaTimeFromSeconds({ seconds: asset.duration ?? fallbackSec }),
		startTime: ZERO_MEDIA_TIME,
	});
	editor.timeline.insertElement({ element, placement: { mode: "auto" } });
}
