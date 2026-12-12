"use client";

// The Tools tab: saved surfaces. One click runs a tool's program on the open project, with no model call.

import { Delete02Icon, PlayIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { useRightPanel } from "./ask-panel";
import { useSavedTools } from "./saved-tools";

export function SavedToolsView() {
	const { tools, loaded, load, run, remove } = useSavedTools();
	const setTab = useRightPanel((s) => s.setTab);
	useEffect(() => {
		if (!loaded) void load();
	}, [loaded, load]);
	return (
		<div className="flex h-full flex-col gap-3 overflow-y-auto p-3">
			<div className="flex flex-col gap-1">
				<h3 className="text-sm font-semibold">Tools</h3>
				<p className="text-muted-foreground text-xs leading-relaxed">Screens you saved from Ask. Run one on this project: it uses this video&apos;s data, with no model call.</p>
			</div>
			{tools.map((t) => (
				<div key={t.id} className="hover:border-primary/40 flex flex-col gap-2 rounded-md border p-2.5 transition-colors">
					<div className="flex items-start gap-2">
						<div className="flex min-w-0 flex-1 flex-col">
							<span className="truncate text-sm font-medium">{t.name}</span>
							<span className="text-muted-foreground truncate text-[11px]">{t.builtin ? "Built in" : t.from ? `Saved from ${t.from}` : "Saved"}</span>
						</div>
						{!t.builtin && (
							<Button size="icon" variant="ghost" aria-label={`Delete ${t.name}`} onClick={() => void remove(t.id)}>
								<HugeiconsIcon icon={Delete02Icon} />
							</Button>
						)}
					</div>
					<div className="flex flex-wrap gap-1">
						{t.calls.map((c) => (
							<span key={c} className="bg-accent rounded-sm px-1.5 py-0.5 font-mono text-[10px]">
								{c}
							</span>
						))}
					</div>
					<Button
						size="sm"
						variant="outline"
						className="w-full"
						onClick={() => {
							setTab("ask");
							run(t);
						}}
					>
						<HugeiconsIcon icon={PlayIcon} /> Run on this project
					</Button>
				</div>
			))}
		</div>
	);
}
