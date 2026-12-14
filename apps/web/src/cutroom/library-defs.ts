// The Cutroom component library as data: names, descriptions and prop schemas. Small, generic parts the model
// composes into one screen per request. Shared by the server (system prompt) and the browser (renderer), so the
// prompt and the renderer can never disagree. The views are attached in library.tsx.

import { action, defineAction, defineFunction, markReactive } from "@openuidev/lang-core";
import { z } from "zod";
import { fmtSecs, fmtTime } from "./model";

// lang-core's markReactive, as react-lang's reactive() does: importing react-lang on the server breaks the route.
const reactive = <T extends z.ZodType>(schema: T): T => {
	markReactive(schema);
	return schema;
};
const nodes = z.array(z.any());
const clip = z.any();

export const COMPONENT_DEFS = {
	Surface: {
		description:
			"The whole screen (root). title: 2-5 words naming the task. subtitle: one line, usually a tool's summary field. children: the blocks, top to bottom.",
		props: z.object({ title: z.string(), subtitle: z.any().optional(), children: nodes }),
	},
	Stack: {
		description: "Blocks stacked vertically.",
		props: z.object({ children: nodes, gap: z.enum(["sm", "md", "lg"]).optional() }),
	},
	Row: {
		description: "Blocks side by side (wraps on narrow panels). Use for stats, buttons, or 2-4 players.",
		props: z.object({ children: nodes, align: z.enum(["start", "center", "between", "stretch"]).optional() }),
	},
	Card: {
		description: "A bordered box around a few blocks.",
		props: z.object({ children: nodes, title: z.string().optional(), tone: z.enum(["default", "accent", "muted"]).optional() }),
	},
	Section: {
		description: "A titled group of blocks.",
		props: z.object({ title: z.string(), children: nodes, hint: z.any().optional() }),
	},
	Tabs: {
		description: "Tabs, one Tab per pane. Use when one screen does two jobs (e.g. cleanup + chapters).",
		props: z.object({ tabs: nodes }),
	},
	Tab: {
		description: "One pane of Tabs.",
		props: z.object({ label: z.string(), children: nodes }),
	},
	Title: {
		description: "A small heading.",
		props: z.object({ text: z.any() }),
	},
	Text: {
		description: "One short line. tone mono is for copyable text like chapter lists.",
		props: z.object({ content: z.any(), tone: z.enum(["body", "muted", "lead", "mono"]).optional() }),
	},
	Tag: {
		description: "A small label pill. tone good/warn/bad colors it (e.g. a take's stumble tone).",
		props: z.object({ label: z.any(), tone: z.any().optional() }),
	},
	Stat: {
		description: "One number with a label, e.g. Stat(\"Saved\", cut.savedSec, \"s\"). value comes from a tool field.",
		props: z.object({ label: z.string(), value: z.any(), unit: z.string().optional(), hint: z.any().optional() }),
	},
	Button: {
		description: "Runs an action: @Run(mutation), @Set($x, v), @Copy(text), @Seek(seconds), or Action([...]).",
		props: z.object({ label: z.string(), action: action(), variant: z.enum(["primary", "secondary", "ghost"]).optional() }),
	},
	Dial: {
		description:
			"A rotary knob for one number bound to $state, with a range. Turning it re-runs every Query that reads the $state (debounced): live editing with no model call.",
		props: z.object({
			label: z.string(),
			value: reactive(z.number()),
			min: z.number(),
			max: z.number(),
			step: z.number().optional(),
			unit: z.string().optional(),
		}),
	},
	Slider: {
		description: "A horizontal slider for one number bound to $state, with a range.",
		props: z.object({
			label: z.string(),
			value: reactive(z.number()),
			min: z.number(),
			max: z.number(),
			step: z.number().optional(),
			unit: z.string().optional(),
		}),
	},
	Toggle: {
		description: "An on/off switch bound to a boolean $state.",
		props: z.object({ label: z.string(), value: reactive(z.boolean()) }),
	},
	Segmented: {
		description: "A segmented control: pick one of a few string options, bound to $state. E.g. aspect [\"16:9\", \"9:16\"].",
		props: z.object({ options: z.array(z.string()), value: reactive(z.string()), label: z.string().optional() }),
	},
	TextField: {
		description: "One editable line bound to a string $state.",
		props: z.object({ value: reactive(z.string()), placeholder: z.string().optional(), label: z.string().optional() }),
	},
	TextList: {
		description:
			"An editable list of lines bound to a string-array $state (e.g. chapter titles). initial fills the list while the $state is still empty. labels shows a small label before each line (e.g. times).",
		props: z.object({ values: reactive(z.array(z.string())), initial: z.array(z.any()).optional(), labels: z.array(z.any()).optional() }),
	},
	Select: {
		description: "A dropdown of string options bound to $state.",
		props: z.object({ options: z.array(z.string()), value: reactive(z.string()), label: z.string().optional() }),
	},
	Player: {
		description:
			"A real video player of one clip (any object with start and end in source seconds, e.g. a take, moment or shot). Players with the same group play in sync from their own starts; hovering a player unmutes it and mutes the rest. mode \"hover\" shows a still and plays only while hovered.",
		props: z.object({ clip, group: z.string().optional(), mode: z.enum(["inline", "hover"]).optional(), label: z.any().optional() }),
	},
	Waveform: {
		description: "The audio waveform of a clip (start/end in source seconds), with cut regions shaded when the clip has cuts.",
		props: z.object({ clip }),
	},
	Thumb: {
		description: "A still frame at a time in source seconds (number), or at the start of a clip.",
		props: z.object({ at: z.any(), label: z.any().optional() }),
	},
	TrimStrip: {
		description:
			"Drag handles to trim a clip's start and end. trims = an object $state keyed by clip id ({id: {start, end}}), so one $trims serves a whole list. context = seconds of extra footage shown on each side.",
		props: z.object({ clip, trims: reactive(z.any()), context: z.number().optional() }),
	},
	TranscriptStrip: {
		description:
			"The transcript laid out along the timeline, with draggable boundaries bound to a number-array $state (timeline seconds). initial fills the $state while it is empty. Click a gap to add a boundary, drag one off the strip to remove it.",
		props: z.object({ segments: z.array(z.any()), bounds: reactive(z.array(z.number())), initial: z.array(z.number()).optional() }),
	},
	BeforeAfter: {
		description: "Switches the timeline preview between the original (\"before\") and the edit (\"after\"), bound to $state.",
		props: z.object({ mode: reactive(z.string()) }),
	},
	ChipList: {
		description:
			"Toggle chips, one per item ({id, label}). Tapping a chip adds/removes its id in a string-array $state. For cuts: the $state is the list of restored cuts, so a tapped chip shows as restored.",
		props: z.object({ items: z.array(z.any()), selected: reactive(z.array(z.string())), hint: z.string().optional() }),
	},
	CardGrid: {
		description: "A responsive grid of blocks, usually @Each over a tool list.",
		props: z.object({ children: nodes, columns: z.number().optional() }),
	},
	Pick: {
		description:
			"Makes its children selectable. Clicking writes value into the $state: a string $state holds one choice, a string-array $state toggles membership. Selected items get an accent ring. fallback = the value shown as selected while a string $state is still empty (e.g. the tool's own choice); for an array $state that starts as [\"all\"], fallback = the list of every value (e.g. m.ids), so all start selected.",
		props: z.object({ value: z.any(), selected: reactive(z.any()), children: nodes, fallback: z.any().optional() }),
	},
	SortableList: {
		description:
			"Drag to reorder. children[i] belongs to ids[i]; the order is written to a string-array $state. Cards appear one by one as they arrive.",
		props: z.object({ children: nodes, order: reactive(z.array(z.string())), ids: z.array(z.any()) }),
	},
	Progress: {
		description: "A bar showing value out of max (e.g. total seconds against a 30 s target). Turns red when over.",
		props: z.object({ value: z.any(), max: z.any(), label: z.any().optional() }),
	},
	Empty: {
		description: "An empty state line.",
		props: z.object({ text: z.any() }),
	},
	Note: {
		description: "A highlighted one-line note.",
		props: z.object({ text: z.any(), tone: z.enum(["info", "warn", "success"]).optional() }),
	},
} as const;

export type ComponentName = keyof typeof COMPONENT_DEFS;

export const ACTIONS = [
	defineAction({ name: "Copy", description: "Copy text to the clipboard.", params: z.object({ text: z.any() }) }),
	defineAction({ name: "Seek", description: "Move the editor playhead to a timeline time in seconds.", params: z.object({ time: z.any() }) }),
];

export const FUNCTIONS = [
	defineFunction({
		name: "Time",
		description: "Seconds as m:ss, e.g. @Time(75) is \"1:15\".",
		params: z.object({ seconds: z.number() }),
		returns: z.string(),
		fn: ({ seconds }) => fmtTime(seconds),
	}),
	defineFunction({
		name: "Secs",
		description: "Seconds with one decimal and an s, e.g. @Secs(2.345) is \"2.3s\".",
		params: z.object({ seconds: z.number() }),
		returns: z.string(),
		fn: ({ seconds }) => fmtSecs(seconds),
	}),
];

export const COMPONENT_GROUPS = [
	{ name: "Layout", components: ["Surface", "Stack", "Row", "Card", "Section", "Tabs", "Tab", "CardGrid"] },
	{ name: "Text", components: ["Title", "Text", "Tag", "Stat", "Note", "Empty", "Progress"] },
	{ name: "Inputs (bound to $state)", components: ["Button", "Dial", "Slider", "Toggle", "Segmented", "TextField", "TextList", "Select"] },
	{ name: "Media", components: ["Player", "Waveform", "Thumb", "TrimStrip", "TranscriptStrip", "BeforeAfter"] },
	{ name: "Collections", components: ["ChipList", "Pick", "SortableList"] },
];

export const ROOT = "Surface";
