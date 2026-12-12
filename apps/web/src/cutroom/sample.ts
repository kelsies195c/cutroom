// The sample project: a bundled video with a precomputed transcript, so every surface works at once.
// Swap the files in public/sample/ (video + transcript.json + meta.json) to change it.

import type { EditorCore } from "@/core";
import { processMediaAssets } from "@/media/processing";
import { buildElementFromMedia } from "@/timeline/element-utils";
import { mediaTimeFromSeconds, ZERO_MEDIA_TIME } from "@/wasm";
import { normalizeSegments, setTranscript } from "./transcripts";

export type SampleMeta = { title: string; video: string; transcript: string; durationSec: number; suggestions: string[]; credit?: string };

// v2: the NASA interview sample (v1 was a generated voiceover)
export const SAMPLE_FLAG = "cutroom.sample.v2";
export const loadSampleMeta = async (): Promise<SampleMeta> => (await fetch("/sample/meta.json")).json();

/** Create the sample project and return its id. */
export async function createSampleProject(editor: EditorCore): Promise<string> {
	const meta = await loadSampleMeta();
	const id = await editor.project.createNewProject({ name: meta.title });
	localStorage.setItem(SAMPLE_FLAG, id);
	return id;
}

const filling = new Map<string, Promise<void>>();

/** Fill an open, empty project with the sample video, its transcript and one clip on the main track. Once per project. */
export function fillSampleProject(editor: EditorCore): Promise<void> {
	const id = editor.project.getActive()?.metadata.id ?? "";
	let job = filling.get(id);
	if (!job) {
		job = fill(editor);
		filling.set(id, job);
	}
	return job;
}

async function fill(editor: EditorCore): Promise<void> {
	const project = editor.project.getActive();
	if (!project || editor.media.getAssets().length) return;
	const meta = await loadSampleMeta();
	const [blob, transcript] = await Promise.all([
		fetch(`/sample/${meta.video}`).then((r) => r.blob()),
		fetch(`/sample/${meta.transcript}`).then((r) => r.json()),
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
