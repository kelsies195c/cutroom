// Tool descriptions for the system prompt. Pure data; the implementations run in the browser (tools.ts).

import type { ToolSpec } from "@openuidev/lang-core";

const s = (type: string, description?: string) => (description ? { type, description } : { type });
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required });
const arr = (items: unknown, description?: string) => ({ type: "array", items, ...(description ? { description } : {}) });

const RANGE = s(
	"object|string",
	'what part of the timeline: {from, to} in timeline seconds, {first: N} or {last: N} seconds, "selection" (the clips the user selected), "intro" (the opening ~30%) or "all" (default)',
);
const PICK = arr(s("number"), "optional: transcript segment ids YOU chose from the transcript in the context. Leave out to let the tool choose.");
const CLIP = obj({ id: s("string"), start: s("number", "source seconds"), end: s("number"), label: s("string") });
const SUMMARY = s("string", "one-line summary for Surface subtitle");

export const TOOL_SPECS: ToolSpec[] = [
	{
		name: "transcript.segments",
		description: "The transcript placed on the current timeline. Each segment has timeline times (tStart, tEnd) and source times (start, end).",
		inputSchema: obj({ range: RANGE }),
		outputSchema: obj({
			segments: arr(obj({ id: s("number"), start: s("number"), end: s("number"), tStart: s("number"), tEnd: s("number"), text: s("string"), timeLabel: s("string") })),
			count: s("number"),
			durationSec: s("number"),
			summary: SUMMARY,
		}),
		annotations: { readOnlyHint: true },
	},
	{
		name: "transcript.search",
		description: "Moments where a topic is talked about (keyword + synonyms scorer, or your own segment picks). Each moment is a clip for Player/Thumb.",
		inputSchema: obj({ query: s("string", "the topic in the user's words, e.g. \"pricing\""), pick: PICK, limit: s("number") }, ["query"]),
		outputSchema: obj({
			moments: arr(obj({ id: s("string"), start: s("number"), end: s("number"), quote: s("string"), timeLabel: s("string"), durationLabel: s("string") })),
			ids: arr(s("string"), "all moment ids, for @Set($picked, m.ids)"),
			count: s("number"),
			summary: SUMMARY,
		}),
		annotations: { readOnlyHint: true },
	},
	{
		name: "audio.silences",
		description: "Pauses longer than minGap seconds, computed from the decoded audio.",
		inputSchema: obj({ minGap: s("number", "seconds, default 0.5"), threshold: s("number", "optional dBFS"), range: RANGE }),
		outputSchema: obj({ gaps: arr(obj({ id: s("string"), start: s("number"), end: s("number"), dur: s("number"), label: s("string") })), count: s("number"), totalSec: s("number"), summary: SUMMARY }),
		annotations: { readOnlyHint: true },
	},
	{
		name: "takes.find",
		description: "Repeated takes of the same line (similar transcript text, close in time), with stumbles and duration per take. The first group matches the phrase best.",
		inputSchema: obj({ phrase: s("string", "the line or part the user means, e.g. \"intro\" or a quote") }),
		outputSchema: obj({
			takes: arr(
				obj({
					id: s("string"),
					label: s("string", "Take 1, Take 2…"),
					start: s("number"),
					end: s("number"),
					durationLabel: s("string"),
					stumbleLabel: s("string", "e.g. clean, 2 fillers, incomplete"),
					tone: s("string", "good | warn | bad, for Tag"),
					best: s("boolean"),
					text: s("string"),
				}),
				"takes of the best-matching line",
			),
			bestId: s("string"),
			line: s("string"),
			count: s("number"),
			summary: SUMMARY,
		}),
		annotations: { readOnlyHint: true },
	},
	{
		name: "chapters.suggest",
		description: "Suggested YouTube chapters: boundaries (timeline seconds, first is 0) at topic pauses, with titles, plus the segments for TranscriptStrip.",
		inputSchema: obj({
			count: s("number", "how many chapters (3-8); leave out to fit the length"),
			pick: arr(obj({ id: s("number", "segment id where the chapter starts"), title: s("string", "2-5 words") }), "optional: your own chapters from the transcript"),
		}),
		outputSchema: obj({ boundaries: arr(s("number")), titles: arr(s("string")), segments: arr(s("object")), durationSec: s("number"), summary: SUMMARY }),
		annotations: { readOnlyHint: true },
	},
	{
		name: "teaser.shots",
		description: "Shots for a short teaser: strong lines spread across the video, trimmed to fit the target seconds.",
		inputSchema: obj({ seconds: s("number", "target length, default 30"), pick: PICK }),
		outputSchema: obj({ shots: arr(CLIP), ids: arr(s("string")), totalSec: s("number"), summary: SUMMARY }),
		annotations: { readOnlyHint: true },
	},
	{
		name: "timeline.state",
		description: "The project's timeline: duration, tracks, selection, and whether a preview is on.",
		inputSchema: obj({}),
		outputSchema: obj({ durationSec: s("number"), durationLabel: s("string"), tracks: arr(obj({ name: s("string"), type: s("string"), count: s("number") })), selection: s("object"), previewing: s("boolean"), summary: SUMMARY }),
		annotations: { readOnlyHint: true },
	},
	{
		name: "media.assets",
		description: "The project's media files.",
		inputSchema: obj({}),
		outputSchema: obj({ assets: arr(obj({ id: s("string"), name: s("string"), type: s("string"), durationLabel: s("string"), transcribed: s("boolean") })), count: s("number") }),
		annotations: { readOnlyHint: true },
	},
	{
		name: "edit.tighten",
		description:
			"PREVIEW EDIT. Cuts pauses longer than minGap in the range on the real timeline, except the cuts whose ids are in keep (restored). Re-runs live when its $state args change.",
		inputSchema: obj({ minGap: s("number", "seconds"), keep: arr(s("string"), "cut ids to restore: bind to a ChipList $state"), range: RANGE }),
		outputSchema: obj({
			cuts: arr(obj({ id: s("string"), label: s("string", "chip text, e.g. 0:12 · 0.9s"), start: s("number"), end: s("number"), dur: s("number"), restored: s("boolean") })),
			savedSec: s("number"),
			beforeSec: s("number"),
			afterSec: s("number"),
			range: obj({ from: s("number"), to: s("number") }),
			clip: s("object", "the range as a clip, for Waveform"),
			summary: SUMMARY,
		}),
	},
	{
		name: "edit.remove",
		description:
			"PREVIEW EDIT. Removes parts from the main track: transcript lines (ids), timeline spans (ranges), a range (\"cut the first 10 seconds\" -> range: {first: 10}), filler words and mid-sentence hesitations (fillers: true), or with invert: true everything EXCEPT the named lines/spans (\"keep only the answers about X\"). Cuts whose ids are in keep are put back.",
		inputSchema: obj({
			ids: arr(s("number"), "transcript segment ids from the context to remove (or to keep, with invert)"),
			ranges: arr(obj({ from: s("number"), to: s("number") }), "timeline seconds"),
			range: RANGE,
			fillers: s("boolean", "remove um/uh and hesitations inside sentences"),
			invert: s("boolean", "keep only ids/ranges, remove the rest"),
			keep: arr(s("string"), "cut ids to put back: bind to a ChipList or Pick $state"),
		}),
		outputSchema: obj({
			cuts: arr(
				obj({ id: s("string"), label: s("string", "chip text: time · quote · length"), text: s("string"), kind: s("string", "part | filler | hesitation"), start: s("number"), end: s("number"), timeLabel: s("string"), durationLabel: s("string"), restored: s("boolean") }),
				"each removed part; also a clip for Player",
			),
			count: s("number"),
			savedSec: s("number"),
			beforeSec: s("number"),
			afterSec: s("number"),
			clip: s("object", "the whole timeline with the cuts, for Waveform"),
			summary: SUMMARY,
		}),
	},
	{
		name: "edit.useTake",
		description: "PREVIEW EDIT. Keeps one take of a repeated line and cuts the other takes, so the chosen take plays in place. Empty takeId = the best take.",
		inputSchema: obj({ takeId: s("string", "bind to a $state set by Pick"), phrase: s("string", "same phrase as takes.find") }),
		outputSchema: obj({ takeId: s("string"), label: s("string"), removedSec: s("number"), summary: SUMMARY }),
	},
	{
		name: "edit.clips",
		description: "PREVIEW EDIT. Puts the chosen moments as clips on a new \"Clips\" track, aligned with where they happen.",
		inputSchema: obj({ ids: arr(s("string"), "moment ids from transcript.search, bind to a Pick $state; [\"all\"] = every moment found"), ranges: arr(CLIP, "or explicit clips") }),
		outputSchema: obj({ count: s("number"), totalSec: s("number"), clips: arr(CLIP), summary: SUMMARY }),
	},
	{
		name: "edit.chapters",
		description: "PREVIEW EDIT. Puts chapter markers on the timeline and returns the YouTube description text. Empty boundaries/titles fall back to chapters.suggest.",
		inputSchema: obj({ boundaries: arr(s("number"), "timeline seconds, bind to TranscriptStrip $state"), titles: arr(s("string"), "bind to TextList $state") }),
		outputSchema: obj({ text: s("string", "0:00 Intro\\n0:42 …, for Text mono and @Copy"), count: s("number"), timeLabels: arr(s("string")), valid: s("boolean"), problem: s("string"), summary: SUMMARY }),
	},
	{
		name: "edit.storyboard",
		description:
			"PREVIEW EDIT. Replaces the timeline with the shots in order (with trims) as a teaser; aspect \"9:16\" makes the canvas vertical with a center crop. Shots land on the timeline one by one.",
		inputSchema: obj({
			shots: arr(CLIP, "teaser.shots result's shots"),
			order: arr(s("string"), "shot ids, bind to SortableList $state"),
			trims: s("object", "bind to TrimStrip $state"),
			aspect: s("string", "\"16:9\" | \"9:16\" | \"1:1\", bind to Segmented $state"),
			target: s("number", "target seconds"),
		}),
		outputSchema: obj({ shots: arr(CLIP), totalSec: s("number"), targetSec: s("number"), overBy: s("number"), fits: s("boolean"), summary: SUMMARY }),
	},
	{
		name: "edit.apply",
		description: "Commits the preview to the timeline (undoable). The panel already has an Apply button; only use in a custom flow.",
		inputSchema: obj({}),
		outputSchema: obj({ applied: s("boolean") }),
	},
	{
		name: "edit.discard",
		description: "Throws the preview away and restores the timeline.",
		inputSchema: obj({}),
		outputSchema: obj({ discarded: s("boolean") }),
	},
];

export const TOOL_NAMES = TOOL_SPECS.map((t) => t.name);
