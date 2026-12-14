export const DEFAULT_TRANSCRIPTION_SAMPLE_RATE = 16000;

export const DEFAULT_CHUNK_LENGTH_SECONDS = 30;
export const DEFAULT_STRIDE_SECONDS = 5;

const SR = DEFAULT_TRANSCRIPTION_SAMPLE_RATE;

/** [start, end) sample windows of at most `len` seconds, each ending at the quietest 20 ms of its last `search` s. */
export function quietWindows({ audio, len = DEFAULT_CHUNK_LENGTH_SECONDS, search = 4 }: { audio: Float32Array; len?: number; search?: number }): [number, number][] {
	const out: [number, number][] = [];
	const win = Math.round(SR * 0.02);
	let a = 0;
	while (a < audio.length) {
		let b = Math.min(audio.length, a + len * SR);
		if (b < audio.length) {
			let best = b;
			let bestE = Number.POSITIVE_INFINITY;
			for (let s = Math.max(a + win, b - search * SR); s + win <= b; s += win) {
				let e = 0;
				for (let i = s; i < s + win; i++) e += audio[i] * audio[i];
				if (e < bestE) {
					bestE = e;
					best = s + Math.round(win / 2);
				}
			}
			b = best;
		}
		out.push([a, b]);
		a = b;
	}
	return out;
}
