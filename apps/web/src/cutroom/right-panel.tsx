"use client";

// The right panel: Cutroom's Ask surface, with upstream's Properties panel one tab away.

import { PropertiesPanel } from "@/components/editor/panels/properties";
import { cn } from "@/utils/ui";
import { AskPanel, useRightPanel } from "./ask-panel";

export function RightPanel() {
	const { tab, setTab } = useRightPanel();
	return (
		<div className="flex h-full flex-col gap-1">
			<div className="bg-accent flex shrink-0 gap-0.5 rounded-sm p-0.5" role="tablist">
				{(["ask", "properties"] as const).map((t) => (
					<button
						key={t}
						type="button"
						role="tab"
						aria-selected={tab === t}
						onClick={() => setTab(t)}
						className={cn("flex-1 rounded-sm px-2 py-1 text-xs font-medium capitalize", tab === t ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground")}
					>
						{t}
					</button>
				))}
			</div>
			<div className="min-h-0 flex-1">
				{/* Ask stays mounted so its preview session and surface survive a peek at Properties. */}
				<div className={cn("h-full", tab !== "ask" && "hidden")}>
					<AskPanel />
				</div>
				{tab === "properties" && <PropertiesPanel />}
			</div>
		</div>
	);
}
