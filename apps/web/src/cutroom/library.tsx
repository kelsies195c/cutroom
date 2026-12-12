"use client";

// The browser library: the shared definitions (library-defs.ts) with their views attached.

import { type ComponentRenderer, createLibrary, defineComponent } from "@openuidev/react-lang";
import { ACTIONS, COMPONENT_DEFS, COMPONENT_GROUPS, type ComponentName, FUNCTIONS, ROOT } from "./library-defs";
import * as M from "./media";
import * as V from "./views";

const VIEWS: Record<ComponentName, ComponentRenderer<any>> = {
	Surface: V.SurfaceView,
	Stack: V.StackView,
	Row: V.RowView,
	Card: V.CardView,
	Section: V.SectionView,
	Tabs: V.TabsView,
	Tab: V.TabView,
	Title: V.TitleView,
	Text: V.TextView,
	Tag: V.TagView,
	Stat: V.StatView,
	Button: V.ButtonView,
	Dial: V.DialView,
	Slider: V.SliderView,
	Toggle: V.ToggleView,
	Segmented: V.SegmentedView,
	TextField: V.TextFieldView,
	TextList: V.TextListView,
	Select: V.SelectView,
	Player: M.PlayerView,
	Waveform: M.WaveformView,
	Thumb: M.ThumbView,
	TrimStrip: M.TrimStripView,
	TranscriptStrip: M.TranscriptStripView,
	BeforeAfter: M.BeforeAfterView,
	ChipList: V.ChipListView,
	CardGrid: V.CardGridView,
	Pick: V.PickView,
	SortableList: V.SortableListView,
	Progress: V.ProgressView,
	Empty: V.EmptyView,
	Note: V.NoteView,
};

export const library = createLibrary({
	components: (Object.keys(COMPONENT_DEFS) as ComponentName[]).map((name) =>
		defineComponent({ name, description: COMPONENT_DEFS[name].description, props: COMPONENT_DEFS[name].props as any, component: VIEWS[name] }),
	),
	componentGroups: COMPONENT_GROUPS,
	actions: ACTIONS,
	functions: FUNCTIONS,
	root: ROOT,
});
