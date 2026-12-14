// Program text helpers: pull the program out of a reply, check it (guard), and make a saved tool generic.

import { createParser, enrichErrors, type LibraryJSONSchema } from "@openuidev/lang-core";
import { TOOL_NAMES } from "./tool-specs";

export const STREAM_ERROR = "#cutroom-error ";

/** The program part of a model reply: fenced code if any, else the statement lines. */
export function extractProgram(raw: string): string {
	const text = raw.split(STREAM_ERROR)[0];
	const fence = text.match(/```[a-z-]*\s*\n?([\s\S]*?)(```|$)/i);
	const body = fence && /=/.test(fence[1]) ? fence[1] : text;
	const lines = body.split("\n");
	const first = lines.findIndex((l) => /^\s*\$?[A-Za-z_][\w]*\s*=/.test(l));
	return first < 0 ? "" : unstateQueries(lines.slice(first).join("\n").trim());
}

/** `$x = Query(...)` makes a $state holding the call, not its result, so `$x.shots` is empty (seen from the model). Renamed to `x`. */
export function unstateQueries(program: string): string {
	let out = program;
	for (const [, name] of program.matchAll(/^\s*\$([A-Za-z_]\w*)\s*=\s*(?:Query|Mutation)\(/gm)) {
		if (new RegExp(`^\\s*${name}\\s*=`, "m").test(out)) continue;
		out = out.replace(new RegExp(`\\$${name}\\b`, "g"), name);
	}
	return out;
}

/** Only the statements whose line has ended (depth-0 newline), for rendering a patch while it streams. */
export function completeStatements(text: string): string {
	let depth = 0;
	let inStr: string | null = null;
	let last = -1;
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (inStr) {
			if (c === "\\") i++;
			else if (c === inStr) inStr = null;
		} else if (c === '"' || c === "'") inStr = c;
		else if ("([{".includes(c)) depth++;
		else if (")]}".includes(c)) depth = Math.max(0, depth - 1);
		else if (c === "\n" && depth === 0) last = i;
	}
	return last < 0 ? "" : text.slice(0, last);
}

export type GuardResult = { program: string; problems: string[]; fatal: string | null };

const FIXABLE = new Set(["unknown-component", "missing-required", "null-required", "type-mismatch", "inline-reserved", "unknown-function", "excess-args", "query-cycle"]);

/** Check a finished program. problems are worth one automatic retry; fatal means nothing usable rendered. */
export function guardProgram(program: string, schema: LibraryJSONSchema, componentNames: string[], root = "Surface"): GuardResult {
	if (!program.trim()) return { program, problems: ["The reply had no openui-lang statements."], fatal: "no statements" };
	let result;
	try {
		result = createParser(schema, root).parse(program);
	} catch (err) {
		return { program, problems: [`The program could not be parsed: ${(err as Error).message}`], fatal: "parse failed" };
	}
	const problems: string[] = [];
	const errs = result.meta.errors.filter((e) => e.severity !== "warning" && FIXABLE.has(e.code));
	const enriched = enrichErrors(errs, schema, componentNames);
	enriched.forEach((e, i) => problems.push(`${errs[i].statementId ? `${errs[i].statementId}: ` : ""}${e.message}${e.hint && !e.message.includes(e.hint) ? ` (${e.hint})` : ""}`));
	for (const m of program.matchAll(/^\s*(\w+)\s*=\s*(?:Query|Mutation)\(\s*["']([^"']+)["']/gm)) {
		if (!TOOL_NAMES.includes(m[2])) problems.push(`${m[1]}: unknown tool "${m[2]}". Tools: ${TOOL_NAMES.join(", ")}`);
	}
	problems.push(...wiringProblems(program));
	const hasRoot = /^\s*root\s*=\s*Surface\(/m.test(program);
	if (!hasRoot) problems.push("There must be a root = Surface(title, subtitle, [blocks]) statement.");
	const fatal = !result.root ? "nothing rendered" : !hasRoot ? "no root" : null;
	return { program, problems: problems.slice(0, 8), fatal };
}

/**
 * Blocks the screen never shows (seen from the model: a CardGrid defined but left out of root, and root listing a
 * Query, which is data, so the screen was one line of text). Both are worth the one retry.
 */
export function wiringProblems(program: string): string[] {
	const stmts = [...program.matchAll(/^\s*([A-Za-z_]\w*)\s*=\s*([A-Z]\w*)\(/gm)].map((m) => ({ name: m[1], kind: m[2] }));
	const data = new Set(stmts.filter((x) => x.kind === "Query" || x.kind === "Mutation").map((x) => x.name));
	const out: string[] = [];
	const kids = program.match(/^\s*root\s*=\s*Surface\(.*\[([^\]]*)\]\s*\)\s*$/m)?.[1].split(",").map((k) => k.trim()) ?? [];
	for (const k of kids) if (data.has(k)) out.push(`root: "${k}" is a Query (data), not a block. List the component statement that shows its results.`);
	for (const x of stmts) {
		if (x.name === "root" || data.has(x.name)) continue;
		const rest = program.replace(new RegExp(`^\\s*${x.name}\\s*=.*$`, "m"), "");
		if (!new RegExp(`(?<![.$\\w])${x.name}\\b`).test(rest)) out.push(`${x.name}: defined but never shown. Put it in root's blocks (or inside another block), or delete it.`);
	}
	// a knob the tool reads but nothing on screen sets (seen: "$minGap = 2" fed to audio.silences with no Slider)
	const lines = program.split("\n");
	for (const v of new Set([...program.matchAll(/^\s*(\$\w+)\s*=/gm)].map((m) => m[1]))) {
		const esc = v.replace("$", "\\$");
		const used = lines.filter((l) => new RegExp(`${esc}\\b`).test(l) && !new RegExp(`^\\s*${esc}\\s*=`).test(l));
		if (used.length && used.every((l) => /\b(Query|Mutation)\(/.test(l)))
			out.push(`${v} sets the tool's input but no control on screen changes it. Add a Slider (or Dial, Toggle, Segmented) bound to ${v}.`);
	}
	return out;
}

/**
 * A saved tool must work on any video, without the model. Model-chosen picks (segment ids of one transcript)
 * are removed so the tools choose again from the new video's data.
 */
export function generalizeProgram(program: string): string {
	return program
		.split("\n")
		.map((line) => (/\bQuery\(/.test(line) ? stripKey(line, "pick") : line))
		.join("\n");
}

function stripKey(line: string, key: string): string {
	const at = line.search(new RegExp(`\\b${key}\\s*:`));
	if (at < 0) return line;
	let i = line.indexOf(":", at) + 1;
	let depth = 0;
	let inStr: string | null = null;
	for (; i < line.length; i++) {
		const c = line[i];
		if (inStr) {
			if (c === "\\") i++;
			else if (c === inStr) inStr = null;
		} else if (c === '"' || c === "'") inStr = c;
		else if ("([{".includes(c)) depth++;
		else if (")]}".includes(c)) {
			if (depth === 0) break;
			depth--;
		} else if (c === "," && depth === 0) {
			i++;
			break;
		}
	}
	let before = line.slice(0, at).replace(/,\s*$/, "");
	const after = line.slice(i).replace(/^\s*/, "");
	if (/\{\s*$/.test(before) || after.startsWith("}")) return `${before}${before.endsWith("{") ? "" : ""}${after}`.replace(/,\s*}/, "}");
	before = before.replace(/\s*$/, "");
	return `${before}, ${after}`.replace(/,\s*}/, "}").replace(/\{\s*,\s*/, "{");
}

export function statementNames(program: string): string[] {
	return program
		.split("\n")
		.map((l) => l.match(/^\s*(\$?[A-Za-z_]\w*)\s*=/)?.[1])
		.filter((x): x is string => !!x);
}
