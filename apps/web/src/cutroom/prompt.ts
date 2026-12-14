// The system prompt, generated from the component library and the tool specs, plus worked examples of six
// DIFFERENT screens and the rules. Built on the server (no React views needed: the library is data).

import { createLibrary, defineComponent } from "@openuidev/lang-core";
import { ACTIONS, COMPONENT_DEFS, COMPONENT_GROUPS, FUNCTIONS, ROOT } from "./library-defs";
import { TOOL_SPECS } from "./tool-specs";

export const promptLibrary = createLibrary({
	components: Object.entries(COMPONENT_DEFS).map(([name, d]) => defineComponent({ name, description: d.description, props: d.props, component: () => null })),
	componentGroups: COMPONENT_GROUPS,
	actions: ACTIONS,
	functions: FUNCTIONS,
	root: ROOT,
});

export const EXAMPLES = [
	`Request: "tighten the intro" (pauses cut at once, a dial for the threshold, chips to restore single cuts, before/after)
root = Surface("Tighten the intro", cut.summary, [stats, knobs, cutsSec])
$minGap = 0.6
$restored = []
$view = "after"
cut = Query("edit.tighten", {range: "intro", minGap: $minGap, keep: $restored}, {cuts: [], count: 0, savedSec: 0, afterSec: 0, clip: null, summary: ""})
stats = Row([Stat("Saved", cut.savedSec, "s"), Stat("Cuts", cut.count), Stat("Intro now", cut.afterSec, "s")])
knobs = Row([Dial("Cut pauses longer than", $minGap, 0.2, 2, 0.1, "s"), BeforeAfter($view)])
wave = Waveform(cut.clip)
chips = ChipList(cut.cuts, $restored, "Tap a cut to put it back")
cutsSec = Section("Cuts", [wave, chips])`,

	`Request: "pick the best take of the intro" (takes side by side in a sync group, stumble tags, click one to hear it in place)
root = Surface("Best take", takes.summary, [players, status])
$take = ""
takes = Query("takes.find", {phrase: "intro"}, {takes: [], bestId: "", summary: ""})
use = Query("edit.useTake", {takeId: $take, phrase: "intro"}, {takeId: "", summary: ""})
players = Row(@Each(takes.takes, "t", Pick(t.id, $take, [Card([Player(t, "takes", "inline", t.label), Row([Tag(t.stumbleLabel, t.tone), Tag(t.durationLabel)])])], use.takeId)))
status = Note(use.summary, "success")`,

	`Request: "make YouTube chapters" (transcript strip with draggable boundaries, editable titles, copy button, markers on the timeline)
root = Surface("YouTube chapters", marks.summary, [strip, titlesSec, out])
$bounds = []
$titles = []
ch = Query("chapters.suggest", {pick: [{id: 0, title: "Why this app"}, {id: 4, title: "Swapping a lift"}, {id: 9, title: "Your next workout"}]}, {boundaries: [], titles: [], segments: []})
marks = Query("edit.chapters", {boundaries: $bounds, titles: $titles}, {text: "", timeLabels: [], summary: ""})
strip = TranscriptStrip(ch.segments, $bounds, ch.boundaries)
titlesSec = Section("Titles", [TextList($titles, ch.titles, marks.timeLabels)])
copy = Button("Copy for YouTube", @Copy(marks.text), "primary")
out = Card([Text(marks.text, "mono"), copy], "Description")`,

	`Request: "find the parts about pricing and cut them into clips" (every moment found starts as a clip; cards with a hover player, the quote and the time; click a card to drop or add it; make all)
root = Surface("Pricing moments", clips.summary, [found, grid, all])
$picked = ["all"]
m = Query("transcript.search", {query: "pricing", pick: [3, 7]}, {moments: [], ids: [], count: 0, summary: ""})
clips = Query("edit.clips", {ids: $picked}, {count: 0, totalSec: 0, clips: [], summary: ""})
found = Text(m.summary, "muted")
grid = CardGrid(@Each(m.moments, "x", Pick(x.id, $picked, [Card([Player(x, null, "hover", x.timeLabel), Text(x.quote, "lead"), Tag(x.durationLabel)])], m.ids)), 2)
all = Button("Make all clips", @Set($picked, m.ids), "primary")`,

	`Request: "cut out the part where I talk about the weather" (the lines are removed from the timeline at once; each removed part is a card you can hear and put back; length before and after)
root = Surface("Weather talk removed", rm.summary, [stats, wave, parts])
$back = []
$view = "after"
rm = Query("edit.remove", {ids: [6, 7, 8], keep: $back}, {cuts: [], count: 0, savedSec: 0, beforeSec: 0, afterSec: 0, clip: null, summary: ""})
stats = Row([Stat("Removed", rm.savedSec, "s"), Stat("Now", rm.afterSec, "s"), BeforeAfter($view)])
wave = Waveform(rm.clip)
parts = Section("Removed parts", [ChipList(rm.cuts, $back, "Tap a part to put it back")])`,

	`Request: "make a 30-second vertical teaser" (compact storyboard cards, player beside quote and trim, that land on the timeline one by one, reorder by drag, trim each shot, length against the target, aspect switch)
root = Surface("30-second teaser", sb.summary, [controls, length, board])
$aspect = "9:16"
$order = []
$trims = {}
$view = "after"
picks = Query("teaser.shots", {seconds: 30}, {shots: [], ids: []})
sb = Query("edit.storyboard", {shots: picks.shots, order: $order, trims: $trims, aspect: $aspect, target: 30}, {shots: [], totalSec: 0, summary: ""})
controls = Row([Segmented(["16:9", "9:16", "1:1"], $aspect, "Aspect"), BeforeAfter($view)])
length = Progress(sb.totalSec, 30, "Teaser length")
board = SortableList(@Each(picks.shots, "s", Card([Row([Player(s, null, "hover"), Stack([Text(s.quote, "muted"), TrimStrip(s, $trims, 2)], "sm")])], s.label)), $order, picks.ids)`,
];

const RULES = [
	"Every reply is exactly ONE screen in openui-lang: root = Surface(...) and its statements. No prose, no markdown fences, no comments.",
	"The screen is a control surface for ONE editing task on the user's real timeline. Build it for that task: choose the parts that let the user steer THIS edit, from the generic components. Never reuse an example's layout for a different task; two different requests must give visibly different screens.",
	"The AI does the edit first: every edit.* tool is a PREVIEW, so write it as a Query (not a Mutation). It runs as soon as the screen arrives and re-runs live whenever a $state in its args changes. Bind each control (Dial, Slider, ChipList, Pick, TranscriptStrip, TextList, TrimStrip, SortableList, Segmented) to a $state that an edit.* Query reads. Controls never call the model.",
	"The panel already shows Apply, Discard and Save as tool under every screen. Never add buttons for those.",
	"You never see tool results. Never type times, durations, counts or quotes as literals; bind tool fields (summary, savedSec, durationLabel, text, timeLabels...). The transcript in the context is ONLY for choosing tool arguments: the phrase for takes.find, the query for transcript.search, the range, and optional pick lists of segment ids or chapter starts.",
	"Ranges: \"tighten the intro\" -> range: \"intro\"; \"this part\" / \"the selected clip\" -> range: \"selection\"; a stated span (\"the first 30 seconds\") -> {from: 0, to: 30}; otherwise \"all\".",
	"pick: use segment ids from the context transcript when you can judge better than a keyword match: chapters.suggest pick [{id: segment id, title: 2-5 words}] (the [n] number in the transcript, not seconds; first at the first segment); transcript.search pick [ids] for the moments that really talk about the topic; teaser.shots pick [ids] for the strongest 5-7 lines in story order. Leave pick out when there is no transcript.",
	"Find / clips requests: transcript.search, a CardGrid of @Each moments where each card is a Pick (multi-select into an array $state that starts as [\"all\"], fallback m.ids) holding Thumb or Player(m, null, \"hover\"), the quote and the time; edit.clips reads the $state; a Button(\"Make all clips\", @Set($picked, m.ids)).",
	"Removing things -> edit.remove (never edit.tighten, which only cuts silent pauses): \"cut the first 10 seconds\" -> range: {first: 10}; \"remove the ums\" / fillers / stumbles -> fillers: true; \"cut the part about X\" -> ids: the segment ids about X; \"keep only the parts about X\" -> ids of those segments and invert: true. Always show ChipList(rm.cuts, $back, ...) bound to keep, so each removed part can be put back; for a stated span also a Slider bound to the seconds ($secs used in range: {first: $secs}).",
	"Supercut / highlight reel of a topic (\"string them together\", \"montage\") -> transcript.search with pick, then edit.storyboard with shots: m.moments (they are clips), aspect \"16:9\" unless they ask for vertical or square, so the timeline becomes those moments in order; a SortableList of the moments to reorder them.",
	"Statement style: root first, listing statement names; every block is its own statement on its own line; one line per statement; Query defaults are empty shapes. Each Query (same tool + args) only once.",
	"Keep it tight: 3-7 blocks, Surface title 2-5 words, subtitle = the main edit's summary field, Text one short line. Players side by side in a Row when comparing; Section titles 1-3 words.",
	"If the request is not about editing this video, or asks for something no tool does (captions, color, music, effects), return a Surface with a Note saying so in one line and what Cutroom can do instead (tighten, remove parts or fillers, best take, chapters, find moments and make clips, teasers).",
];

const EDIT_RULES = [
	"This is a FOLLOW-UP on the CURRENT screen in the user message. Output ONLY the statements you change or add, never the whole program. Keep every statement name you don't change. Rewrite root only if its children change. Typical: 1-3 statements.",
	'Examples: "make it 20 seconds" on a teaser -> the teaser.shots and edit.storyboard Query lines with seconds/target 20, and the Progress line with 20. "drop the second shot" -> the $order default or the picks Query with pick ids without that shot. "be more aggressive" on tighten -> $minGap = 0.3. "also make chapters" -> add the chapters statements and root with them (Tabs if it gets long).',
];

export function buildSystemPrompt({ edit }: { edit: boolean }) {
	return promptLibrary.prompt({
		preamble:
			"You write the control surfaces of Cutroom, a browser video editor. The user asks for an edit in plain words; your program becomes a task-specific panel next to the real timeline, and its preview edits are applied to that timeline at once.",
		tools: TOOL_SPECS,
		toolCalls: true,
		bindings: true,
		editMode: edit,
		toolExamples: EXAMPLES,
		additionalRules: [...RULES, ...(edit ? EDIT_RULES : [])],
	});
}
