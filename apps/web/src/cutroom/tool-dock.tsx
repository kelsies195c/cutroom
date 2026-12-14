"use client";

// The tool dock: the generated screen gets the main stage, under the preview and over the timeline. Its bar carries
// the screen's title and summary (put there by the Surface), how it was built, the preview state and Apply /
// Discard / Save as tool. Opens when a request is sent or a saved tool runs; closing it discards the preview.

import { Renderer } from "@openuidev/react-lang";
import { Cancel01Icon, MagicWand05Icon, PinIcon, Tick02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/utils/ui";
import { Building, useAsk } from "./ask-panel";
import { DockContext } from "./dock-context";
import { library } from "./library";

export function useDockOpen() {
	const a = useAsk();
	return !!a.program || a.streaming;
}

export function ToolDock() {
	const a = useAsk();
	const { surface, program, streaming, applied, naming } = a;
	const [slot, setSlot] = useState<HTMLDivElement | null>(null);
	const built = surface ? (surface.source === "tool" ? "Saved tool · no model call" : `Built in ${((surface.ms ?? 0) / 1000).toFixed(1)}s${surface.retried ? " · self-healed" : ""}`) : "";
	const state = applied ? "Applied · Ctrl+Z undoes" : a.session.isBefore() ? "Showing the original" : "Previewing on the timeline";
	return (
		<section aria-label="Tool" className="panel bg-background border-primary/30 @container flex h-full flex-col overflow-hidden rounded-sm border">
			<div className="flex h-11 shrink-0 items-center gap-3 border-b px-3">
				<HugeiconsIcon icon={MagicWand05Icon} className="text-primary size-4 shrink-0" />
				<div ref={setSlot} className="flex min-w-0 flex-1 items-center">
					{streaming && !program && <span className="text-muted-foreground animate-pulse text-xs">{a.busy ?? "Writing the screen…"}</span>}
				</div>
				{streaming && program && <span className="text-muted-foreground hidden shrink-0 animate-pulse text-[11px] @2xl:inline">{a.busy}</span>}
				{!streaming && built && <span className="text-muted-foreground hidden shrink-0 text-[11px] @3xl:inline">{built}</span>}
				{!streaming && a.hasEdit && (
					<span className={cn("flex shrink-0 items-center gap-1.5 text-[11px]", applied ? "text-constructive" : "text-caution")} title={state}>
						<span className={cn("size-2 shrink-0 rounded-full", applied ? "bg-constructive" : "bg-caution animate-pulse")} />
						<span className="hidden @2xl:inline">{state}</span>
					</span>
				)}
				{surface && !streaming && naming === null && (
					<Button size="sm" variant="ghost" className="text-primary h-7 shrink-0 px-2 text-xs" onClick={() => a.setNaming(surface.title)}>
						<HugeiconsIcon icon={PinIcon} className="size-3.5" /> Save as tool
					</Button>
				)}
				{surface && !streaming && naming !== null && (
					<form
						className="flex shrink-0 items-center gap-1.5"
						onSubmit={(e) => {
							e.preventDefault();
							void a.saveCurrent(naming);
						}}
					>
						{/* eslint-disable-next-line jsx-a11y/no-autofocus -- opened by the user's own click on "Save as tool" */}
						<Input autoFocus value={naming} onChange={(e) => a.setNaming(e.target.value)} className="h-7 w-40 text-xs" aria-label="Tool name" />
						<Button size="sm" type="submit" className="h-7">
							Save
						</Button>
						<Button size="icon" variant="ghost" type="button" className="size-7" onClick={() => a.setNaming(null)} aria-label="Cancel">
							<HugeiconsIcon icon={Cancel01Icon} />
						</Button>
					</form>
				)}
				{a.previewing && !streaming && (
					<>
						<Button size="sm" variant="outline" className="h-7 shrink-0" onClick={() => void a.discard()}>
							Discard
						</Button>
						<Button size="sm" onClick={() => void a.apply()} className="bg-primary text-primary-foreground hover:bg-primary/90 h-7 shrink-0">
							<HugeiconsIcon icon={Tick02Icon} /> Apply
						</Button>
					</>
				)}
				<Button size="icon" variant="ghost" className="size-7 shrink-0" onClick={() => void a.discard()} aria-label="Close the tool" title={a.previewing ? "Close (discards the preview)" : "Close"}>
					<HugeiconsIcon icon={Cancel01Icon} />
				</Button>
			</div>
			{a.busy && <div className="bg-primary h-0.5 shrink-0 animate-pulse" />}
			<div className="min-h-0 flex-1 overflow-y-auto p-3">
				<DockContext.Provider value={{ slot }}>
					{program ? (
						<Renderer key={a.renderKey} response={program} library={library} isStreaming={streaming} toolProvider={a.session.tools} onAction={a.onAction as never}>
							<Renderer.Content />
						</Renderer>
					) : null}
				</DockContext.Provider>
				{streaming && <Building early={!program} />}
			</div>
		</section>
	);
}
