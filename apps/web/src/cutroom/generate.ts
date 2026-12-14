// One model request from the browser: stream the screen, check it with the guard, self-heal once.

import { type LibraryJSONSchema, mergeStatements } from "@openuidev/lang-core";
import { completeStatements, extractProgram, guardProgram, STREAM_ERROR } from "./program";

export class RetryableError extends Error {}
/** The model answered in prose instead of a screen. */
class ProseError extends RetryableError {
	constructor(readonly prose: string) {
		super("The reply had no openui-lang statements.");
	}
}

/** Twice prose (seen on requests Cutroom can't do, like color grading): show the model's own words as a Note. */
export function proseScreen(prose: string): string {
	const text = prose.replace(/[`*#_>]/g, "").replace(/\s+/g, " ").trim().slice(0, 320).replace(/\\/g, "").replace(/"/g, "'");
	return `root = Surface("No edit for this one", "Cutroom answered in words; the timeline is unchanged", [note])\nnote = Note("${text}", "info")`;
}

export type GenerateOptions = {
	question: string;
	/** the program being refined; the reply is a patch merged into it */
	base?: string | null;
	context?: string;
	schema: LibraryJSONSchema;
	componentNames: string[];
	signal?: AbortSignal;
	onPartial?: (program: string) => void;
	onRetry?: (why: string) => void;
	fetcher?: typeof fetch;
};

export type GenerateResult = { program: string; retried: boolean; problems: string[]; ms: number };

const REQUEST_MS = 100_000;

export async function generate(o: GenerateOptions): Promise<GenerateResult> {
	const t0 = Date.now();
	const doFetch = o.fetcher ?? fetch;
	const base = o.base ?? "";
	const attempt = async (retry?: string): Promise<{ program: string; problems: string[] }> => {
		const ctrl = new AbortController();
		const cancel = () => ctrl.abort();
		o.signal?.addEventListener("abort", cancel);
		const timer = setTimeout(cancel, REQUEST_MS);
		let raw = "";
		let frame = 0;
		const flush = () => {
			frame = 0;
			const prog = extractProgram(raw);
			o.onPartial?.(base ? safeMerge(base, completeStatements(prog)) : prog);
		};
		try {
			const res = await doFetch("/api/ask", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ question: o.question, current: base || undefined, context: o.context, retry }),
				signal: ctrl.signal,
			});
			if (!res.ok || !res.body) throw new Error((await res.json().catch(() => null))?.error ?? "Something went wrong.");
			const reader = res.body.getReader();
			const decoder = new TextDecoder();
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				raw += decoder.decode(value, { stream: true });
				if (raw.includes(STREAM_ERROR)) break;
				if (!frame && o.onPartial) frame = typeof requestAnimationFrame === "function" ? requestAnimationFrame(flush) : (flush(), 0);
			}
			if (frame && typeof cancelAnimationFrame === "function") cancelAnimationFrame(frame);
			if (raw.includes(STREAM_ERROR)) throw new RetryableError(raw.includes(`${STREAM_ERROR}timeout`) ? "The model took too long to answer." : "The model stopped in the middle of its reply.");
			const patch = extractProgram(raw);
			if (!patch.trim() && !base && raw.trim()) throw new ProseError(raw);
			const program = base ? safeMerge(base, patch) : patch;
			const g = guardProgram(program, o.schema, o.componentNames);
			if (g.fatal) throw new RetryableError(g.problems.join("\n") || g.fatal);
			return { program, problems: g.problems };
		} catch (err) {
			if (ctrl.signal.aborted && !o.signal?.aborted) throw new RetryableError("The model took too long to answer.");
			throw err;
		} finally {
			clearTimeout(timer);
			o.signal?.removeEventListener("abort", cancel);
		}
	};
	let first: { program: string; problems: string[] };
	try {
		first = await attempt();
	} catch (err) {
		if (o.signal?.aborted || !(err instanceof RetryableError)) throw err;
		o.onRetry?.(err.message);
		try {
			const second = await attempt(err.message);
			return { ...second, retried: true, ms: Date.now() - t0 };
		} catch (again) {
			if (again instanceof ProseError && err instanceof ProseError) return { program: proseScreen(again.prose), problems: [], retried: true, ms: Date.now() - t0 };
			throw again;
		}
	}
	if (!first.problems.length) return { ...first, retried: false, ms: Date.now() - t0 };
	// The screen renders, but parts were dropped: self-heal once with the parser's messages and hints.
	o.onRetry?.(first.problems.join("\n"));
	try {
		const second = await attempt(first.problems.join("\n"));
		const better = second.problems.length <= first.problems.length ? second : first;
		return { ...better, retried: true, ms: Date.now() - t0 };
	} catch {
		return { ...first, retried: true, ms: Date.now() - t0 };
	}
}

function safeMerge(base: string, patch: string) {
	if (!patch.trim()) return base;
	try {
		return mergeStatements(base, patch);
	} catch {
		return base;
	}
}
