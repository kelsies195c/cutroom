"use client";

// Ask: plain-words request -> the edit is previewed on the real timeline -> the model's control surface streams into
// the tool dock under the preview (tool-dock.tsx). The right sidebar keeps only the question box, suggestions and the
// session's history. Controls re-run tools live (no model call). Apply / Discard / Save as tool live on the dock.

import { ArrowUp02Icon, MagicWand05Icon, Time04Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { toast } from "sonner";
import { create } from "zustand";
import { Button } from "@/components/ui/button";
import { useEditor } from "@/editor/use-editor";
import { TICKS_PER_SECOND } from "@/wasm";
import { createEditorPort } from "./editor-port";
import { errorText } from "./errors";
import { generate } from "./generate";
import { type Host, HostContext } from "./host";
import { library } from "./library";
import { fmtTime, seqDuration } from "./model";
import { statementNames } from "./program";
import { fillSampleProject, loadSampleMeta, openSampleProject, placeOnTimeline, type SampleKind, sampleOf } from "./sample";
import { makeTool, useSavedTools } from "./saved-tools";
import { createTools } from "./tools";
import { ensureTranscript, getTranscribeStatus, onTranscribeStatus, type TranscribeStatus } from "./transcripts";

export const useRightPanel = create<{ tab: "ask" | "properties"; setTab: (t: "ask" | "properties") => void }>((set) => ({
	tab: "ask",
	setTab: (tab) => set({ tab }),
}));

const DEFAULT_SUGGESTIONS = [
	"Tighten the intro",
	"Pick the best take of the intro",
	"Make YouTube chapters",
	"Find where I talk about pricing and make clips",
	"Make a 30-second vertical teaser",
];

const titleOf = (program: string | null) => program?.match(/root\s*=\s*Surface\(\s*"([^"]*)"/)?.[1] ?? "";
const schema = library.toJSONSchema();
const componentNames = Object.keys(library.components);

export type Surface = { program: string; title: string; source: "model" | "tool"; ms?: number; retried?: boolean; question?: string };

export type AskController = ReturnType<typeof useAskController>;
const AskContext = createContext<AskController | null>(null);
export function useAsk() {
	const c = useContext(AskContext);
	if (!c) throw new Error("useAsk outside AskProvider");
	return c;
}

/** Holds the Ask state for the whole editor: the sidebar asks, the dock shows the tool. */
export function AskProvider({ children }: { children: ReactNode }) {
	const ask = useAskController();
	return (
		<AskContext.Provider value={ask}>
			<HostContext.Provider value={ask.host}>{children}</HostContext.Provider>
		</AskContext.Provider>
	);
}

function useAskController() {
	const editor = useEditor();
	const projectId = useEditor((e) => e.project.getActiveOrNull()?.metadata.id ?? null);
	const port = useMemo(() => createEditorPort(editor), [editor]);
	const session = useMemo(() => createTools(port), [port]);
	const [, rerender] = useReducer((x: number) => x + 1, 0);
	useEffect(() => {
		const off = session.subscribe(rerender);
		return () => void off();
	}, [session]);

	const [surface, setSurface] = useState<Surface | null>(null);
	const [streamText, setStreamText] = useState<string | null>(null);
	const [renderKey, setRenderKey] = useState(0);
	const [busy, setBusy] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [input, setInput] = useState("");
	const [applied, setApplied] = useState(false);
	const [naming, setNaming] = useState<string | null>(null);
	const [recent, setRecent] = useState<Surface[]>([]);
	const [suggestions, setSuggestions] = useState<string[]>(DEFAULT_SUGGESTIONS);
	const [credit, setCredit] = useState("");
	const [sample, setSample] = useState<SampleKind | null>(null);
	const [transcribe, setTranscribe] = useState<TranscribeStatus>(getTranscribeStatus());
	const abortRef = useRef<AbortController | null>(null);
	const pending = useSavedTools((s) => s.pending);
	const runTool = useSavedTools((s) => s.run);
	const saveTool = useSavedTools((s) => s.save);
	const assets = useEditor((e) => e.media.getAssets());
	const previewing = port.isPreviewing();
	// Read-back hook for checks: the editor and the current tool session.
	useEffect(() => {
		Object.assign(window, { __cutroomEditor: editor, __cutroomSession: session, __cutroomTps: TICKS_PER_SECOND });
	}, [editor, session]);

	const host: Host = useMemo(
		() => ({
			mediaUrl: (id) => (id ? port.mediaUrl(id) : null),
			primary: () => port.base().primary,
			audio: (id) => port.audio(id),
			setBefore: (b) => session.setBefore(b),
			seek: (t) => port.seek(t),
		}),
		[port, session],
	);

	// The sample project fills itself on first open; uploads get a Whisper transcript.
	useEffect(() => {
		if (!projectId) return;
		const useMeta = (m: { suggestions?: string[]; credit?: string }) => {
			if (m.suggestions?.length) setSuggestions(m.suggestions);
			setCredit(m.credit ?? "");
		};
		const kind = sampleOf(projectId);
		// eslint-disable-next-line react-hooks/set-state-in-effect -- which sample this project is, read once per project
		setSample(kind);
		if (kind && !editor.media.getAssets().length) {
			setBusy("Loading the sample video…");
			fillSampleProject(editor, kind)
				.then(() => loadSampleMeta(kind).then(useMeta))
				.catch((err) => setError(errorText(err)))
				.finally(() => setBusy(null));
		} else if (kind) {
			loadSampleMeta(kind)
				.then(useMeta)
				.catch(() => {});
		}
	}, [projectId, editor]);
	useEffect(() => {
		const off = onTranscribeStatus(setTranscribe);
		return () => void off();
	}, []);
	useEffect(() => {
		// The sample ships its transcript (stored right after the asset lands); only uploads go through Whisper.
		const isSample = !!sampleOf(projectId);
		if (!isSample) for (const a of assets) if (a.type === "video" || a.type === "audio") void ensureTranscript(a);
		// An upload into an empty project lands on the main track, ready to ask about.
		const main = editor.scenes.getActiveSceneOrNull()?.tracks.main;
		const first = assets.find((a) => a.type === "video");
		if (main && !main.elements.length && first && !isSample) placeOnTimeline(editor, first);
	}, [assets]); // eslint-disable-line react-hooks/exhaustive-deps

	const context = useCallback(async () => {
		const base = port.base();
		const segs = await session.baseSegs();
		const sel = port.selection();
		const project = editor.project.getActiveOrNull();
		const lines = segs.map((s) => `[${s.id}] ${fmtTime(s.tStart)} ${s.text}`).join("\n");
		return [
			`Project: ${project?.metadata.name ?? "Untitled"}. Main track: ${fmtTime(seqDuration(base.seq))}, ${base.seq.length} clip(s).`,
			sel ? `Selection: ${fmtTime(sel.from)}-${fmtTime(sel.to)}.` : "No selection.",
			segs.length ? `Transcript (segment id, timeline time, text):\n${lines}` : "No transcript yet.",
		].join("\n");
	}, [port, session, editor]);

	const show = (s: Surface | null) => {
		setSurface(s);
		setStreamText(null);
		setApplied(false);
		setNaming(null);
		setRenderKey((k) => k + 1);
		if (s) setRecent((r) => [s, ...r.filter((x) => x.program !== s.program)].slice(0, 6));
	};

	const ask = async (question: string, fresh: boolean) => {
		const q = question.trim();
		if (!q || streamText !== null) return;
		setError(null);
		const base = !fresh && surface ? surface.program : null;
		if (!base) {
			await session.discard();
			setSurface(null);
			setRenderKey((k) => k + 1);
		}
		setInput("");
		setApplied(false);
		setStreamText("");
		setBusy(base ? "Refining the screen…" : "Writing the screen…");
		abortRef.current?.abort();
		const ctrl = new AbortController();
		abortRef.current = ctrl;
		try {
			const res = await generate({
				question: q,
				base,
				context: await context(),
				schema,
				componentNames,
				signal: ctrl.signal,
				onPartial: (p) => setStreamText(p),
				onRetry: (why) => {
					console.info("[cutroom] self-heal retry:", why);
					setBusy("Fixing the screen…");
				},
			});
			const s: Surface = { program: res.program, title: titleOf(res.program) || q, source: "model", ms: res.ms, retried: res.retried, question: q };
			console.info(`[cutroom] screen "${s.title}" in ${res.ms} ms${res.retried ? " (self-healed)" : ""}: ${statementNames(res.program).length} statements`);
			(window as unknown as { __cutroom?: unknown }).__cutroom = { ...s, statements: statementNames(res.program) };
			if (base) {
				setSurface(s);
				setStreamText(null);
				setRecent((r) => [s, ...r.filter((x) => x.program !== base)].slice(0, 6));
			} else show(s);
		} catch (err) {
			if (!ctrl.signal.aborted) setError(errorText(err));
			setStreamText(null);
		} finally {
			setBusy(null);
		}
	};

	// A saved tool clicked in the Tools sidebar: same program, this project's data, no model call.
	useEffect(() => {
		if (!pending) return;
		runTool(null);
		void session.discard().then(() => show({ program: pending.program, title: pending.name, source: "tool" }));
	}, [pending]); // eslint-disable-line react-hooks/exhaustive-deps

	const onAction = useCallback(
		(e: { type: string; params?: Record<string, unknown>; humanFriendlyMessage?: string }) => {
			if (e.type === "Copy") {
				const text = String(e.params?.text ?? "");
				navigator.clipboard?.writeText(text).then(
					() => toast.success("Copied", { description: text.split("\n").length > 1 ? `${text.split("\n").length} lines` : text.slice(0, 60) }),
					() => toast.error("Couldn't copy"),
				);
			} else if (e.type === "Seek") port.seek(Number(e.params?.time) || 0);
			else if (e.type === "continue_conversation" && e.humanFriendlyMessage) void ask(e.humanFriendlyMessage, false);
		},
		[port], // eslint-disable-line react-hooks/exhaustive-deps
	);

	const apply = async () => {
		const r = (await session.apply()) as { applied: boolean };
		if (r.applied) {
			setApplied(true);
			toast.success("Applied to the timeline", { description: "Undo with Ctrl+Z." });
		}
	};
	const discard = async () => {
		const r = (await session.discard()) as { discarded: boolean };
		show(null);
		if (r.discarded) toast("Preview discarded", { description: "The timeline is back as it was." });
	};

	const program = streamText ?? surface?.program ?? null;
	const streaming = streamText !== null;
	const hasEdit = previewing || session.hasEdits();

	const saveCurrent = async (name: string) => {
		if (!surface) return;
		const t = makeTool(name, surface.program, editor.project.getActiveOrNull()?.metadata.name);
		await saveTool(t);
		setNaming(null);
		toast.success(`“${t.name}” saved to Tools`, { description: "Run it on any project from the Tools tab. No model call." });
	};

	return {
		session,
		host,
		surface,
		program,
		streaming,
		renderKey,
		busy,
		error,
		input,
		setInput,
		applied,
		naming,
		setNaming,
		recent,
		suggestions,
		credit,
		sample,
		openSample: async (kind: SampleKind) => {
			window.location.assign(`/editor/${await openSampleProject(editor, kind)}`);
		},
		transcribe,
		previewing,
		hasEdit,
		ask,
		apply,
		discard,
		show,
		onAction,
		saveCurrent,
	};
}

/** The right sidebar: what to ask, what was asked, and the question box. The tool itself opens in the dock. */
export function AskPanel() {
	const a = useAsk();
	const { surface, streaming, busy, transcribe, error, input, setInput } = a;
	const open = !!a.program || streaming;
	return (
		<div className="panel bg-background flex h-full flex-col overflow-hidden rounded-sm border">
			<div className="flex h-10 shrink-0 items-center gap-2 border-b px-3">
				<HugeiconsIcon icon={MagicWand05Icon} className="text-primary size-4" />
				<span className="text-sm font-semibold">Ask</span>
				<span className="text-muted-foreground min-w-0 flex-1 truncate text-right text-[11px]">{busy ?? ""}</span>
			</div>
			{busy && <div className="bg-primary h-0.5 shrink-0 animate-pulse" />}
			<div className="min-h-0 flex-1 overflow-y-auto p-3">
				{transcribe && (
					<div className="border-primary/30 bg-primary/5 mb-3 flex flex-col gap-1.5 rounded-md border p-2.5 text-xs">
						<div className="flex justify-between gap-2">
							<span className="truncate">
								{transcribe.message} <span className="text-muted-foreground">{transcribe.name}</span>
							</span>
							{!transcribe.error && <span className="tabular-nums">{transcribe.progress}%</span>}
						</div>
						{transcribe.error ? <span className="text-destructive">{transcribe.error}</span> : <div className="bg-accent h-1 overflow-hidden rounded-full"><div className="bg-primary h-full transition-[width]" style={{ width: `${transcribe.progress}%` }} /></div>}
					</div>
				)}
				{error && <p className="border-destructive/30 bg-destructive/10 mb-3 rounded-md border px-3 py-2 text-xs">{error}</p>}
				{open ? (
					<History current={surface} streaming={streaming} question={a.surface?.question} suggestions={a.suggestions} recent={a.recent} onPick={(s) => void a.ask(s, true)} onRecent={(s) => void a.session.discard().then(() => a.show(s))} disabled={streaming} />
				) : (
					<Welcome sample={a.sample} onOpenTakes={() => void a.openSample("takes")} suggestions={a.suggestions} credit={a.credit} onPick={(s) => void a.ask(s, true)} recent={a.recent} onRecent={(s) => void a.session.discard().then(() => a.show(s))} disabled={!!busy && !streaming} />
				)}
			</div>
			<form
				onSubmit={(e) => {
					e.preventDefault();
					void a.ask(input, !surface);
				}}
				className="flex shrink-0 flex-col gap-1.5 border-t p-3"
			>
				{surface && (
					<div className="flex items-center gap-1.5 text-[11px]">
						<span className="text-muted-foreground shrink-0">Refining</span>
						<span className="bg-accent min-w-0 truncate rounded-sm px-1.5 py-0.5 font-medium">{surface.title}</span>
						<button type="button" className="text-muted-foreground hover:text-foreground ml-auto shrink-0 underline-offset-2 hover:underline" onClick={() => void a.discard()}>
							New request
						</button>
					</div>
				)}
				<div className="bg-accent/40 focus-within:ring-ring flex items-end gap-2 rounded-md border p-1.5 focus-within:ring-1">
					<textarea
						value={input}
						onChange={(e) => setInput(e.target.value)}
						onKeyDown={(e) => {
							if (e.key === "Enter" && !e.shiftKey) {
								e.preventDefault();
								void a.ask(input, !surface);
							}
						}}
						rows={surface ? 2 : 3}
						placeholder={surface ? "Refine it: “make it 20 seconds”, “be more aggressive”…" : "Ask for an edit: “tighten the intro”…"}
						className="placeholder:text-muted-foreground max-h-32 min-h-9 flex-1 resize-none bg-transparent px-1.5 py-1 text-sm outline-none"
						aria-label="Ask for an edit"
					/>
					<Button type="submit" size="icon" disabled={!input.trim() || streaming} aria-label="Send">
						<HugeiconsIcon icon={ArrowUp02Icon} />
					</Button>
				</div>
			</form>
		</div>
	);
}

// While a tool is open: the request that built it, other things to ask, and this session's tools.
function History({ current, streaming, question, suggestions, recent, onPick, onRecent, disabled }: { current: Surface | null; streaming: boolean; question?: string; suggestions: string[]; recent: Surface[]; onPick: (s: string) => void; onRecent: (s: Surface) => void; disabled: boolean }) {
	const others = recent.filter((r) => r.program !== current?.program);
	return (
		<div className="flex flex-col gap-4">
			<div className="border-primary/40 bg-primary/5 flex flex-col gap-1 rounded-md border px-3 py-2">
				<span className="text-primary text-[10px] font-semibold tracking-wide uppercase">{streaming ? "Building the tool under the preview" : "Open under the preview"}</span>
				<span className="text-sm leading-snug font-medium">{current?.title || "…"}</span>
				{question && question !== current?.title && <span className="text-muted-foreground line-clamp-2 text-[11px] leading-snug">“{question}”</span>}
			</div>
			{others.length > 0 && (
				<div className="flex flex-col gap-1">
					<span className="text-muted-foreground text-[11px] font-semibold tracking-wide uppercase">This session</span>
					{others.map((r) => (
						<button key={r.program} type="button" disabled={disabled} onClick={() => onRecent(r)} className="hover:bg-accent text-muted-foreground hover:text-foreground flex items-center gap-2 rounded-sm px-1.5 py-1 text-left text-xs disabled:opacity-50">
							<HugeiconsIcon icon={Time04Icon} className="size-3 shrink-0" />
							<span className="truncate">{r.title}</span>
						</button>
					))}
				</div>
			)}
			<div className="flex flex-col gap-1">
				<span className="text-muted-foreground text-[11px] font-semibold tracking-wide uppercase">Ask next</span>
				{suggestions.map((s) => (
					<button
						key={s}
						type="button"
						disabled={disabled}
						onClick={() => onPick(s)}
						className="hover:bg-accent hover:text-foreground text-muted-foreground group flex items-center gap-2 rounded-sm px-1.5 py-1 text-left text-xs disabled:opacity-50"
					>
						<span className="min-w-0 flex-1 truncate">{s}</span>
						<HugeiconsIcon icon={ArrowUp02Icon} className="group-hover:text-primary size-3 shrink-0 rotate-45" />
					</button>
				))}
			</div>
		</div>
	);
}

// What shows while the model writes: the shape of a surface first, then a quiet line under the parts that have landed.
export function Building({ early }: { early: boolean }) {
	if (!early)
		return (
			<div className="text-muted-foreground mt-4 flex items-center gap-2 text-xs">
				<span className="bg-primary size-1.5 animate-pulse rounded-full" /> Adding controls…
			</div>
		);
	return (
		<div className="flex animate-pulse flex-col gap-3" aria-busy="true" aria-label="Building the screen">
			<div className="bg-accent h-5 w-2/3 rounded-sm" />
			<div className="bg-accent h-3 w-1/2 rounded-sm" />
			<div className="grid grid-cols-3 gap-2">
				<div className="bg-accent h-14 rounded-md" />
				<div className="bg-accent h-14 rounded-md" />
				<div className="bg-accent h-14 rounded-md" />
			</div>
			<div className="bg-accent h-28 rounded-md" />
			<div className="bg-accent h-16 rounded-md" />
		</div>
	);
}

const STEPS = [
	["Ask", "in plain words"],
	["Preview", "on the real timeline"],
	["Steer", "with the tool built for it"],
	["Apply", "or discard, undo works"],
];

function Welcome({ sample, onOpenTakes, suggestions, credit, onPick, recent, onRecent, disabled }: { sample: SampleKind | null; onOpenTakes: () => void; suggestions: string[]; credit: string; onPick: (s: string) => void; recent: Surface[]; onRecent: (s: Surface) => void; disabled: boolean }) {
	return (
		<div className="flex flex-col gap-5">
			<div className="flex flex-col gap-1.5">
				<h2 className="text-lg leading-tight font-semibold">Every request becomes its own tool</h2>
				<p className="text-muted-foreground text-xs leading-relaxed">
					Cutroom makes the edit on your timeline first, then opens a tool for that one job under the preview: players, dials, chips, trim handles.
					Moving them changes the timeline live, with no model call.
				</p>
			</div>
			<ol className="grid grid-cols-4 gap-1.5">
				{STEPS.map(([k, v], i) => (
					<li key={k} className="bg-accent/40 flex flex-col gap-0.5 rounded-md border px-2 py-1.5">
						<span className="text-primary text-[10px] font-bold tabular-nums">{i + 1}</span>
						<span className="text-xs font-semibold">{k}</span>
						<span className="text-muted-foreground text-[10px] leading-tight">{v}</span>
					</li>
				))}
			</ol>
			<div className="flex flex-col gap-1.5">
				<span className="text-muted-foreground text-[11px] font-semibold tracking-wide uppercase">Try one on this video</span>
				{suggestions.map((s) => (
					<button
						key={s}
						type="button"
						disabled={disabled}
						onClick={() => onPick(s)}
						className="hover:bg-accent hover:border-primary/40 group flex items-center gap-2 rounded-md border px-3 py-2 text-left text-sm transition-colors disabled:opacity-50"
					>
						<span className="min-w-0 flex-1">{s}</span>
						<HugeiconsIcon icon={ArrowUp02Icon} className="text-muted-foreground group-hover:text-primary size-3.5 shrink-0 rotate-45" />
					</button>
				))}
				{credit && <span className="text-muted-foreground text-[10px] leading-snug">{credit}</span>}
			</div>
			{sample === "main" && (
				<button type="button" onClick={onOpenTakes} className="hover:border-primary/40 hover:bg-accent group flex flex-col gap-0.5 rounded-md border border-dashed px-3 py-2 text-left">
					<span className="text-xs font-semibold">Best take on a raw tape →</span>
					<span className="text-muted-foreground text-[11px] leading-snug">A second sample: unedited footage where the same line is said four times, with a false start and “let’s start over”.</span>
				</button>
			)}
			{recent.length > 0 && (
				<div className="flex flex-col gap-1.5">
					<span className="text-muted-foreground text-[11px] font-semibold tracking-wide uppercase">This session</span>
					{recent.map((r) => (
						<button key={r.program} type="button" onClick={() => onRecent(r)} className="text-muted-foreground hover:text-foreground truncate text-left text-xs">
							↺ {r.title}
						</button>
					))}
				</div>
			)}
		</div>
	);
}
