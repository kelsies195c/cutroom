"use client";

// When the browser has no WebGPU adapter, upstream's compositor can't draw and the preview stays black.
// This follows the playhead with a plain <video> of the main-track clip under it, so cuts, takes and
// teasers are still watchable. ponytail: main track only, no overlays/effects/text; WebGPU gives the full render.

import { useEffect, useRef, useState } from "react";
import type { EditorCore } from "@/core";
import { TICKS_PER_SECOND } from "@/wasm";

const urls = new Map<string, string>();
const urlOf = (editor: EditorCore, id: string) => {
	const a = editor.media.getAssets().find((x) => x.id === id);
	if (!a) return null;
	if (a.url) return a.url;
	if (!urls.has(id) && a.file) urls.set(id, URL.createObjectURL(a.file));
	return urls.get(id) ?? null;
};

let probe: Promise<boolean> | null = null;
const hasWebGpuAdapter = () =>
	(probe ??= (async () => {
		const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
		return !!(gpu && (await gpu.requestAdapter().catch(() => null)));
	})());

export function FallbackPreview({ editor }: { editor: EditorCore }) {
	const [needed, setNeeded] = useState(false);
	useEffect(() => {
		void hasWebGpuAdapter().then((ok) => setNeeded(!ok));
	}, []);
	return needed ? <VideoFollower editor={editor} /> : null;
}

function VideoFollower({ editor }: { editor: EditorCore }) {
	const ref = useRef<HTMLVideoElement>(null);
	useEffect(() => {
		let raf = 0;
		const tick = () => {
			raf = requestAnimationFrame(tick);
			const v = ref.current;
			const main = editor.scenes.getActiveSceneOrNull()?.tracks.main;
			if (!v || !main) return;
			const t = Number(editor.playback.getCurrentTime()) / TICKS_PER_SECOND;
			const el = main.elements.find((e) => {
				const s = Number(e.startTime) / TICKS_PER_SECOND;
				return t >= s && t < s + Number(e.duration) / TICKS_PER_SECOND;
			}) as (typeof main.elements)[number] & { mediaId?: string; params?: Record<string, unknown> };
			v.style.visibility = el?.mediaId ? "visible" : "hidden";
			if (!el?.mediaId) return v.pause();
			const src = urlOf(editor, el.mediaId);
			if (src && v.getAttribute("src") !== src) v.src = src;
			const scale = Number(el.params?.["transform.scaleX"] ?? 1);
			v.style.objectFit = scale > 1.01 ? "cover" : "contain";
			const want = (Number(el.trimStart) + Number(editor.playback.getCurrentTime()) - Number(el.startTime)) / TICKS_PER_SECOND;
			const playing = editor.playback.getIsPlaying();
			if (playing && v.paused) void v.play().catch(() => {});
			if (!playing && !v.paused) v.pause();
			if (Math.abs(v.currentTime - want) > (playing ? 0.25 : 0.04)) v.currentTime = want;
		};
		raf = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(raf);
	}, [editor]);
	return <video ref={ref} muted playsInline className="absolute inset-0 size-full bg-black" />;
}
