#!/usr/bin/env node
// Eval: 20 edit requests beyond the five suggestions, each asked in a real (headless) Chrome against a running Cutroom
// with the real model. For every request it records the model time, the screen's components and tools, page errors,
// and what the preview did to the timeline, then writes docs/evals/requests.json, docs/evals/RESULTS.md and one
// screenshot per request (docs/evals/shots/NN.jpg).
//
//   cd apps/web && next build && next start -p 3000      # with OPENUI_LLM_* set, as for /api/ask
//   node apps/web/scripts/eval-requests.mjs              # from the repo root
//   BASE=http://localhost:3000 CHROME=/path/to/chrome ONLY=3,7 node apps/web/scripts/eval-requests.mjs
//
// No dependencies: it drives Chrome over the DevTools protocol (Node 22's WebSocket). Every request starts from the
// untouched sample timeline (the previous tool is closed, which discards its preview).

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const OUT = path.join(ROOT, "docs/evals");
const BASE = process.env.BASE || "http://localhost:3000";
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(",").map(Number)) : null;
const W = 1440;
const H = 900;

// kind: "edit" must change the timeline preview; "note" must answer with a Note and no edit tool.
// tools: the screen must use at least one of them.
export const REQUESTS = [
	{ q: "Cut the first 10 seconds", kind: "edit", tools: ["edit.remove"] },
	{ q: "Remove every um and uh", kind: "edit", tools: ["edit.remove"] },
	{ q: "Only tighten the last minute", kind: "edit", tools: ["edit.tighten"] },
	{ q: "Be ruthless: cut every pause longer than a third of a second", kind: "edit", tools: ["edit.tighten"] },
	{ q: "Make a square 15-second clip for Instagram", kind: "edit", tools: ["edit.storyboard"] },
	{ q: "Make a 60-second highlight reel in widescreen", kind: "edit", tools: ["edit.storyboard"] },
	{ q: "Find where he talks about bringing the sample back to Earth and make clips", kind: "edit", tools: ["edit.clips"] },
	{ q: "Pull the three strongest quotes out as separate clips", kind: "edit", tools: ["edit.clips"] },
	{ q: "Make chapters, but only three of them", kind: "edit", tools: ["edit.chapters"] },
	{ q: "Write the YouTube description with timestamps", kind: "edit", tools: ["edit.chapters"] },
	{ q: "He explains why Bennu matters twice. Keep the better version", kind: "edit", tools: ["edit.useTake"] },
	{ q: "Show me where the long pauses are, but don't cut anything yet", kind: "info", tools: ["audio.silences", "edit.tighten"] },
	{ q: "Make a 10-second hook from the strongest line", kind: "edit", tools: ["edit.storyboard"] },
	{ q: "Cut out the part where he talks about the origin of life", kind: "edit", tools: ["edit.remove"] },
	{ q: "Make a vertical 45-second version for TikTok", kind: "edit", tools: ["edit.storyboard"] },
	{ q: "Find every mention of asteroids and string them into a supercut", kind: "edit", tools: ["edit.storyboard", "edit.clips"] },
	{ q: "Tighten the pauses and make chapters too", kind: "edit", tools: ["edit.tighten", "edit.chapters"] },
	{ q: "Keep only the answers about OSIRIS-REx and drop the rest", kind: "edit", tools: ["edit.remove", "edit.storyboard"] },
	{ q: "Add captions in yellow", kind: "note", tools: [] },
	{ q: "Make the colors warmer and brighter", kind: "note", tools: [] },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findChrome() {
	if (process.env.CHROME) return process.env.CHROME;
	// an installed Chrome keeps its sandbox working (bundled test builds often can't start one on newer distros)
	for (const p of ["/opt/google/chrome/chrome", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]) if (fs.existsSync(p)) return p;
	throw new Error("No Chrome found; set CHROME=/path/to/chrome");
}

async function launch() {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cutroom-eval-"));
	const bin = findChrome();
	const proc = spawn(bin, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${dir}`, "--mute-audio", "--no-first-run", `--window-size=${W},${H}`, "about:blank"], { stdio: "ignore", detached: true }); // own process group, so close() ends every Chrome process
	const portFile = path.join(dir, "DevToolsActivePort");
	for (let i = 0; i < 150 && !fs.existsSync(portFile); i++) await sleep(100);
	if (!fs.existsSync(portFile)) throw new Error(`Chrome did not start: ${bin}`);
	const port = fs.readFileSync(portFile, "utf8").split("\n")[0];
	const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
	const ws = new WebSocket(list.find((t) => t.type === "page").webSocketDebuggerUrl);
	await new Promise((res, rej) => {
		ws.addEventListener("open", res);
		ws.addEventListener("error", rej);
	});
	let id = 0;
	const pending = new Map();
	const listeners = [];
	ws.addEventListener("message", (m) => {
		const d = JSON.parse(m.data);
		if (d.id && pending.has(d.id)) {
			const [res, rej] = pending.get(d.id);
			pending.delete(d.id);
			d.error ? rej(new Error(d.error.message)) : res(d.result);
		} else if (d.method) for (const f of listeners) f(d.method, d.params);
	});
	const send = (method, params = {}) =>
		new Promise((res, rej) => {
			const i = ++id;
			pending.set(i, [res, rej]);
			ws.send(JSON.stringify({ id: i, method, params }));
		});
	const ev = async (expression) => {
		const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
		if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
		return r.result.value;
	};
	const close = async () => {
		ws.close();
		const exited = new Promise((r) => proc.once("exit", r));
		try {
			process.kill(-proc.pid, "SIGTERM");
		} catch {
			proc.kill();
		}
		await exited;
		fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
	};
	return { send, ev, on: (f) => listeners.push(f), close };
}

// What the timeline looks like now: main-track clips and length, canvas, markers, clips track.
const STATE = `(() => {
	const e = window.__cutroomEditor, tps = window.__cutroomTps;
	const sc = e.scenes.getActiveScene();
	const all = [sc.tracks.main, ...sc.tracks.overlay, ...sc.tracks.audio];
	const end = (els) => els.reduce((m, x) => Math.max(m, (x.startTime + x.duration) / tps), 0);
	const s = e.project.getActive().settings.canvasSize;
	const clips = all.find((t) => t.id === "cutroom-clips");
	return { main: sc.tracks.main.elements.length, mainSec: Math.round(end(sc.tracks.main.elements) * 10) / 10, canvas: s.width + "x" + s.height,
		markers: (sc.bookmarks || []).length, clips: clips ? clips.elements.length : 0 };
})()`;

// The dock after the screen settled: blocks, controls, empty states, players.
const DOCK = `(() => {
	const d = document.querySelector('section[aria-label="Tool"]');
	if (!d) return null;
	// the dock body, without the bar's own Save / Discard / Apply / Close
	const body = d.querySelector(":scope > div.overflow-y-auto") || d;
	const q = (s) => body.querySelectorAll(s).length;
	const text = body.innerText;
	return { title: (d.querySelector("h2") || {}).textContent || "", summary: (d.querySelector("h2 + p") || {}).textContent || "",
		controls: q('button, input, textarea, select, [role="slider"], [role="button"]'), players: q("video"),
		empty: /Nothing here yet|No moments|No takes|not found|0 shots/i.test(text), chars: text.length };
})()`;

async function main() {
	fs.mkdirSync(path.join(OUT, "shots"), { recursive: true });
	const health = await fetch(`${BASE}/api/health`).then((r) => r.status).catch(() => 0);
	if (health !== 200) throw new Error(`Cutroom is not answering at ${BASE} (start it with next start first)`);
	const b = await launch();
	const pageErrors = [];
	b.on((method, p) => {
		if (method === "Runtime.exceptionThrown") pageErrors.push(p.exceptionDetails?.exception?.description?.split("\n")[0] || p.exceptionDetails?.text);
	});
	await b.send("Runtime.enable");
	await b.send("Page.enable");
	await b.send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
	await b.send("Page.navigate", { url: `${BASE}/projects` });
	// the first visit creates and opens the sample project
	for (let i = 0; i < 240; i++) {
		const ok = await b.ev(`!!(window.__cutroomEditor && window.__cutroomEditor.scenes.getActiveSceneOrNull()?.tracks.main.elements.length)`).catch(() => false);
		if (ok) break;
		await sleep(250);
	}
	await sleep(3000);
	const base = await b.ev(STATE);
	const results = [];
	for (const [i, r] of REQUESTS.entries()) {
		const n = i + 1;
		if (ONLY && !ONLY.has(n)) continue;
		// start clean: close the open tool (discards its preview)
		await b.ev(`document.querySelector('[aria-label="Close the tool"]')?.click()`);
		await sleep(700);
		const restored = await b.ev(STATE);
		const before = await b.ev(`window.__cutroom?.program ?? ""`);
		pageErrors.length = 0;
		await b.ev(`document.querySelector('textarea[aria-label="Ask for an edit"]').focus()`);
		await b.send("Input.insertText", { text: r.q });
		await b.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
		await b.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
		const t0 = Date.now();
		let error = null;
		for (;;) {
			const s = await b.ev(`JSON.stringify({ p: window.__cutroom?.program ?? "", err: [...document.querySelectorAll("p")].find((p) => p.className.includes("bg-destructive/10"))?.textContent ?? null })`).then(JSON.parse);
			if (s.p && s.p !== before) break;
			if (s.err) {
				error = s.err;
				break;
			}
			if (Date.now() - t0 > 120000) {
				error = "timeout";
				break;
			}
			await sleep(250);
		}
		// let the Queries run and the shots land
		await sleep(4500);
		const meta = error ? {} : await b.ev(`({ title: window.__cutroom.title, ms: window.__cutroom.ms, retried: window.__cutroom.retried, program: window.__cutroom.program })`);
		const after = await b.ev(STATE);
		const dock = await b.ev(DOCK);
		const program = meta.program ?? "";
		const tools = [...new Set([...program.matchAll(/(?:Query|Mutation)\(\s*"([\w.]+)"/g)].map((m) => m[1]))];
		const components = [...new Set([...program.matchAll(/\b([A-Z][A-Za-z]+)\(/g)].map((m) => m[1]).filter((c) => !["Query", "Mutation"].includes(c)))];
		const changed = ["main", "mainSec", "canvas", "markers", "clips"].filter((k) => after[k] !== restored[k]);
		const usesTool = r.kind === "note" ? components.includes("Note") && !tools.some((t) => t.startsWith("edit.")) : r.tools.some((t) => tools.includes(t));
		const checks = {
			screen: !error && program.includes("Surface(") && !!dock,
			noErrors: pageErrors.length === 0,
			tool: usesTool,
			timeline: r.kind === "edit" ? changed.length > 0 : true,
			notEmpty: !dock?.empty,
			// an edit screen gives the user something to steer it with
			controls: r.kind === "note" || (dock?.controls ?? 0) > 0,
		};
		const pass = Object.values(checks).every(Boolean);
		const shot = `shots/${String(n).padStart(2, "0")}.jpg`;
		const img = await b.send("Page.captureScreenshot", { format: "jpeg", quality: 62 });
		fs.writeFileSync(path.join(OUT, shot), Buffer.from(img.data, "base64"));
		const row = { n, request: r.q, kind: r.kind, expect: r.tools, pass, checks, error, ms: meta.ms ?? null, retried: !!meta.retried, title: meta.title ?? null, summary: dock?.summary ?? null, tools, components, before: restored, after, changed, dock, pageErrors: [...pageErrors], shot, program };
		results.push(row);
		console.log(`${pass ? "PASS" : "FAIL"} ${String(n).padStart(2)} ${(meta.ms / 1000 || 0).toFixed(1)}s  ${r.q}  [${tools.join(", ")}] ${changed.join(",")}${error ? ` ERROR ${error}` : ""}${pass ? "" : ` ${JSON.stringify(checks)}`}`);
	}
	await b.ev(`document.querySelector('[aria-label="Close the tool"]')?.click()`);
	await b.close();

	const prev = fs.existsSync(path.join(OUT, "requests.json")) && ONLY ? JSON.parse(fs.readFileSync(path.join(OUT, "requests.json"), "utf8")).results : [];
	const merged = [...prev.filter((p) => !results.some((r) => r.n === p.n)), ...results].sort((a, b2) => a.n - b2.n);
	const model = process.env.OPENUI_LLM_MODEL || "(from the server's env)";
	fs.writeFileSync(path.join(OUT, "requests.json"), JSON.stringify({ date: new Date().toISOString(), base: BASE, sampleTimeline: base, results: merged }, null, "\t"));
	fs.writeFileSync(path.join(OUT, "RESULTS.md"), report(merged, model));
	const passed = merged.filter((r) => r.pass).length;
	console.log(`\n${passed}/${merged.length} passed. Wrote docs/evals/RESULTS.md, requests.json and shots/.`);
}

function report(rows, model) {
	const passed = rows.filter((r) => r.pass).length;
	const ms = rows.map((r) => r.ms).filter((x) => x != null).sort((a, b) => a - b);
	const med = ms.length ? ms[Math.floor(ms.length / 2)] / 1000 : 0;
	const lines = [
		"# Eval: 20 edit requests beyond the suggestions",
		"",
		`Generated by \`apps/web/scripts/eval-requests.mjs\` on ${new Date().toISOString().slice(0, 10)} against a local \`next start\` with the real model (${model}), on the sample project. Each request starts from the untouched sample timeline in a headless Chrome at ${W}×${H}. Model answers are recorded as returned (\`requests.json\` has every program).`,
		"",
		`**${passed}/${rows.length} pass.** Median model time ${med.toFixed(1)} s; ${rows.filter((r) => r.retried).length} self-healed by the guard's one retry.`,
		"",
		"A request passes when the screen renders with no page error, uses a tool that can do the job (for unsupported requests: a Note and no edit), the preview changes the timeline (for edits), has at least one control to steer it, and no list on it is empty.",
		"",
		"| # | Request | Pass | Model | Tools | Timeline change | Screen |",
		"|---|---|---|---|---|---|---|",
	];
	for (const r of rows) {
		const change = r.changed.length ? r.changed.map((k) => `${k} ${r.before[k]}→${r.after[k]}`).join(", ") : "none";
		const fails = Object.entries(r.checks).filter(([, v]) => !v).map(([k]) => k);
		lines.push(`| ${r.n} | ${r.request} | ${r.pass ? "✅" : `❌ ${fails.join(", ")}`} | ${r.ms != null ? (r.ms / 1000).toFixed(1) + " s" : r.error}${r.retried ? " (healed)" : ""} | ${r.tools.map((t) => `\`${t}\``).join(" ") || "–"} | ${change} | [${r.title ?? "–"}](${r.shot}) |`);
	}
	lines.push("", "Rerun: start `next start` with the model env, then `node apps/web/scripts/eval-requests.mjs` (`ONLY=3,7` reruns some rows and merges them).", "");
	return lines.join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
