"use client";

import { useParams } from "next/navigation";
import {
	ResizablePanelGroup,
	ResizablePanel,
	ResizableHandle,
} from "@/components/ui/resizable";
import { AssetsPanel } from "@/components/editor/panels/assets";
import { AskProvider } from "@/cutroom/ask-panel";
import { RightPanel } from "@/cutroom/right-panel";
import { ToolDock, useDockOpen } from "@/cutroom/tool-dock";
import { Timeline } from "@/timeline/components";
import { PreviewPanel } from "@/preview/components";
import { EditorHeader } from "@/components/editor/editor-header";
import { EditorProvider } from "@/components/providers/editor-provider";
import { MigrationDialog } from "@/project/components/migration-dialog";
import { usePanelStore } from "@/editor/panel-store";
import { usePasteMedia } from "@/media/use-paste-media";
import { MobileGate } from "@/components/editor/mobile-gate";
import { useMemo, useState } from "react";
import { useEditor } from "@/editor/use-editor";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@/components/ui/button";
import {
	createPreviewOverlayControl,
	isPreviewOverlayVisible,
	mergePreviewOverlaySources,
} from "@/preview/overlays";
import { usePreviewStore } from "@/preview/preview-store";
import { getGuidePreviewOverlaySource } from "@/guides";
import {
	bookmarkNotesPreviewOverlay,
	getBookmarkPreviewOverlaySource,
} from "@/timeline/bookmarks/index";

export default function Editor() {
	const params = useParams();
	const projectId = params.project_id as string;

	return (
		<MobileGate>
			<EditorProvider projectId={projectId}>
				<div className="bg-background flex h-screen w-screen flex-col overflow-hidden">
					<DegradedRendererBanner />
					<EditorHeader />
					<div className="min-h-0 min-w-0 flex-1">
						<AskProvider>
							<EditorLayout />
						</AskProvider>
					</div>
					<MigrationDialog />
				</div>
			</EditorProvider>
		</MobileGate>
	);
}

function DegradedRendererBanner() {
	const isDegraded = useEditor((e) => e.renderer.isDegraded);
	const [dismissed, setDismissed] = useState(false);
	if (!isDegraded || dismissed) return null;

	return (
		<div className="bg-accent border-b h-9 flex items-center justify-center gap-2 text-xs text-muted-foreground">
			<span>For the best experience, open Cutroom in Chrome.</span>
			<Button
				variant="text"
				size="icon"
				className="p-0 w-auto [&_svg]:size-3.5"
				onClick={() => setDismissed(true)}
				aria-label="Dismiss"
			>
				<HugeiconsIcon icon={Cancel01Icon} />
			</Button>
		</div>
	);
}

function EditorLayout() {
	usePasteMedia();
	const { panels, setPanel } = usePanelStore();
	const dockOpen = useDockOpen();
	const activeScene = useEditor((editor) =>
		editor.scenes.getActiveSceneOrNull(),
	);
	const currentTime = useEditor((editor) => editor.playback.getCurrentTime());
	const activeGuide = usePreviewStore((state) => state.activeGuide);
	const overlays = usePreviewStore((state) => state.overlays);
	const setOverlayVisibility = usePreviewStore(
		(state) => state.setOverlayVisibility,
	);
	const showBookmarkNotes = isPreviewOverlayVisible({
		overlay: bookmarkNotesPreviewOverlay,
		overlays,
	});

	const overlaySource = useMemo(
		() =>
			mergePreviewOverlaySources({
				sources: [
					getGuidePreviewOverlaySource({
						guideId: activeGuide,
					}),
					activeScene
						? getBookmarkPreviewOverlaySource({
								bookmarks: activeScene.bookmarks,
								time: currentTime,
								isVisible: showBookmarkNotes,
							})
						: {
								definitions: [bookmarkNotesPreviewOverlay],
								instances: [],
							},
				],
			}),
		[activeGuide, activeScene, currentTime, showBookmarkNotes],
	);

	const overlayControls = useMemo(
		() =>
			overlaySource.definitions.map((overlay) =>
				createPreviewOverlayControl({ overlay, overlays }),
			),
		[overlaySource.definitions, overlays],
	);

	// Cutroom: the Ask sidebar (question box and history) runs the full height on the right. A generated tool docks
	// under the preview, over the timeline, so it reads as a tool on the main stage. The left column's sizes are
	// saved per layout (with and without the dock) by the panel group itself.
	return (
		<ResizablePanelGroup
			direction="horizontal"
			className="size-full gap-[0.19rem] pr-3"
			onLayout={(sizes) => setPanel({ panel: "properties", size: sizes[1] ?? panels.properties })}
		>
			<ResizablePanel defaultSize={100 - panels.properties} minSize={50} className="min-w-0">
				<ResizablePanelGroup direction="vertical" autoSaveId="cutroom-left-column" className="size-full gap-[0.18rem]">
					<ResizablePanel id="stage" order={1} defaultSize={dockOpen ? 38 : 60} minSize={22} className="min-h-0">
						<ResizablePanelGroup
							direction="horizontal"
							className="size-full gap-[0.19rem] pl-3"
							onLayout={(sizes) => {
								setPanel({ panel: "tools", size: sizes[0] ?? panels.tools });
								setPanel({ panel: "preview", size: sizes[1] ?? panels.preview });
							}}
						>
							<ResizablePanel defaultSize={panels.tools} minSize={18} maxSize={50} className="min-w-0">
								<AssetsPanel />
							</ResizablePanel>
							<ResizableHandle withHandle />
							<ResizablePanel defaultSize={panels.preview} minSize={40} className="min-h-0 min-w-0 flex-1">
								<PreviewPanel
									overlayControls={overlayControls}
									overlayInstances={overlaySource.instances}
									onOverlayVisibilityChange={setOverlayVisibility}
								/>
							</ResizablePanel>
						</ResizablePanelGroup>
					</ResizablePanel>
					{dockOpen && (
						<>
							<ResizableHandle withHandle />
							<ResizablePanel id="tool-dock" order={2} defaultSize={42} minSize={20} maxSize={65} className="min-h-0 pl-3">
								<ToolDock />
							</ResizablePanel>
						</>
					)}
					<ResizableHandle withHandle />
					<ResizablePanel id="timeline" order={3} defaultSize={dockOpen ? 20 : 40} minSize={14} maxSize={70} className="min-h-0 pb-3 pl-3">
						<Timeline />
					</ResizablePanel>
				</ResizablePanelGroup>
			</ResizablePanel>
			<ResizableHandle withHandle />
			<ResizablePanel defaultSize={panels.properties} minSize={20} maxSize={45} className="min-w-0 pb-3">
				<RightPanel />
			</ResizablePanel>
		</ResizablePanelGroup>
	);
}
