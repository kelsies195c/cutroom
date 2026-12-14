#!/usr/bin/env node
// Upload path check: drops each video file into a new project in a real (headless) Chrome against a running Cutroom
// and times the in-browser pipeline: the file landing on the timeline, decoding the audio, loading Whisper and
// transcribing. Progress is sampled every second, so a stall (no progress for 15 s) shows up in the numbers.
// Writes docs/evals/uploads.json and docs/evals/UPLOADS.md.
//
//   node apps/web/scripts/upload-check.mjs clip1.mp4 clip2.mp4 clip3.mp4     # from the repo root, Cutroom running
//   BASE=http://localhost:3000 CHROME=/path/to/chrome LABEL=after node apps/web/scripts/upload-check.mjs …
//
// Whisper runs in the page, so this uses the CPU hard: run one at a time. The Chrome profile is kept in the system
// temp folder between runs, so the model download is timed once and cached after that (like a returning user).

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const OUT = path.join(ROOT, "docs/evals");
const BASE = process.env.BASE || "http://localhost:3000";
const LABEL = process.env.LABEL || "run";
const PROFILE = path.join(os.tmpdir(), "cutroom-upload-check-profile");
const files = process.argv.slice(2).map((f) => path.resolve(f));
if (!files.length) throw new Error("usage: upload-check.mjs <video> [video…]");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findChrome() {
	if (process.env.CHROME) return process.env.CHROME;
	for (const p of ["/opt/google/chrome/chrome", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]) if (fs.existsSync(p)) return p;
	throw new Error("No Chrome found; set CHROME=/path/to/chrome");
}

async function launch() {
	fs.mkdirSync(PROFILE, { recursive: true });
	const portFile = path.join(PROFILE, "DevToolsActivePort");
	fs.rmSync(portFile, { force: true });
	const proc = spawn(findChrome(), ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${PROFILE}`, "--mute-audio", "--no-first-run", "--window-size=1440,900", "about:blank"], { stdio: "ignore", detached: true }); // own process group, so close() ends every Chrome process
	for (let i = 0; i < 150 && !fs.existsSync(portFile); i++) await sleep(100);
	if (!fs.existsSync(portFile)) throw new Error("Chrome did not start");
	const port = fs.readFileSync(portFile, "utf8").split("\n")[0];
	const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
	const ws = new WebSocket(list.find((t) => t.type === "page").webSocketDebuggerUrl);
	await new Promise((res, rej) => {
		ws.addEventListener("open", res);
		ws.addEventListener("error", rej);
	});
	let id = 0;
	const pending = new Map();
	ws.addEventListener("message", (m) => {
		const d = JSON.parse(m.data);
		if (d.id && pending.has(d.id)) {
			const [res, rej] = pending.get(d.id);
			pending.delete(d.id);
			d.error ? rej(new Error(d.error.message)) : res(d.result);
		}
	});
	ws.addEventListener("close", () => {
		for (const [, rej] of pending.values()) rej(new Error("Chrome closed the DevTools connection"));
		pending.clear();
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
	};
	return { send, ev, close };
}

function probe(file) {
	return new Promise((res) => {
		const p = spawn("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_type,width,height", "-of", "json", file]);
		let out = "";
		p.stdout.on("data", (d) => (out += d));
		p.on("close", () => {
			try {
				const j = JSON.parse(out);
				const v = j.streams.find((s) => s.codec_type === "video");
				res({ durationSec: Math.round(Number(j.format.duration) * 10) / 10, width: v?.width, height: v?.height });
			} catch {
				res({});
			}
		});
	});
}

async function waitFor(b, expr, ms) {
	const t0 = Date.now();
	while (Date.now() - t0 < ms) {
		if (await b.ev(expr).catch(() => false)) return true;
		await sleep(250);
	}
	const where = await b.ev("location.href").catch(() => "?");
	throw new Error(`timed out on ${where} waiting for: ${expr.slice(0, 120)}`);
}

async function checkOne(b, file) {
	const info = await probe(file);
	const sizeMB = Math.round(fs.statSync(file).size / 1e5) / 10;
	// a new, empty project for every file (the first visit would otherwise open the sample project)
	await b.send("Page.navigate", { url: `${BASE}/projects` });
	await waitFor(b, `document.readyState === "complete"`, 30000);
	await b.ev(`localStorage.setItem("cutroom.sample.v2", "skip"), localStorage.setItem("mobile-acknowledged", "true")`);
	await b.send("Page.navigate", { url: `${BASE}/projects` });
	await waitFor(b, `location.pathname === "/projects" && [...document.querySelectorAll("button")].some((x) => /^New project\s*New$/.test(x.textContent.trim()))`, 60000);
	// the button is server-rendered: a click before hydration does nothing, so click until the editor opens
	for (let i = 0; i < 30; i++) {
		await b.ev(`[...document.querySelectorAll("button")].find((x) => /^New project\s*New$/.test(x.textContent.trim()))?.click()`);
		if (await waitFor(b, `location.pathname.startsWith("/editor/")`, 2000).catch(() => false)) break;
	}
	await waitFor(b, `location.pathname.startsWith("/editor/") && !!window.__cutroomEditor && window.__cutroomEditor.media.getAssets().length === 0 && !!document.querySelector('input[type="file"]')`, 60000);
	await sleep(1500);
	const { result } = await b.send("Runtime.evaluate", { expression: `document.querySelector('input[type="file"]')` });
	const t0 = Date.now();
	await b.send("DOM.setFileInputFiles", { objectId: result.objectId, files: [file] });
	const marks = {};
	const samples = [];
	let segments = null;
	let error = null;
	let lastProgress = -1;
	let lastChange = Date.now();
	let longestStallSec = 0;
	for (;;) {
		const s = await b.ev(`JSON.stringify({ st: window.__cutroomTranscribe ?? null, n: window.__cutroomEditor.media.getAssets().length, main: window.__cutroomEditor.scenes.getActiveSceneOrNull()?.tracks.main.elements.length ?? 0, done: window.__cutroomTranscribed ?? null })`).then(JSON.parse);
		const t = (Date.now() - t0) / 1000;
		if (s.n && marks.asset === undefined) marks.asset = t;
		if (s.main && marks.timeline === undefined) marks.timeline = t;
		const msg = s.st?.message ?? "";
		if (/Reading audio/.test(msg) && marks.decode === undefined) marks.decode = t;
		if (/Loading Whisper/.test(msg) && marks.model === undefined) marks.model = t;
		if (/Transcribing/.test(msg) && marks.transcribe === undefined) marks.transcribe = t;
		if (s.st?.error) {
			error = s.st.error;
			break;
		}
		const asset = s.n ? await b.ev(`window.__cutroomEditor.media.getAssets().find((a) => a.name === ${JSON.stringify(path.basename(file))})?.id ?? null`) : null;
		if (asset && s.done?.[asset]) {
			marks.done = t;
			segments = s.done[asset].segments;
			break;
		}
		const p = s.st?.progress ?? -1;
		if (p !== lastProgress || !/Transcribing/.test(msg)) {
			lastProgress = p;
			lastChange = Date.now();
		}
		longestStallSec = Math.max(longestStallSec, Math.round((Date.now() - lastChange) / 1000));
		if (!samples.length || t - samples[samples.length - 1].t >= 1) samples.push({ t: Math.round(t), p, msg: msg.slice(0, 40) });
		if (t > 1800) {
			error = "timeout (30 min)";
			break;
		}
		await sleep(250);
	}
	const transcribeSec = marks.done !== undefined && marks.transcribe !== undefined ? Math.round((marks.done - marks.transcribe) * 10) / 10 : null;
	return {
		file: path.basename(file),
		...info,
		sizeMB,
		marks: Object.fromEntries(Object.entries(marks).map(([k, v]) => [k, Math.round(v * 10) / 10])),
		transcribeSec,
		realtime: transcribeSec && info.durationSec ? Math.round((info.durationSec / transcribeSec) * 10) / 10 : null,
		segments,
		longestStallSec,
		error,
		samples,
	};
}

async function main() {
	const health = await fetch(`${BASE}/api/health`).then((r) => r.status).catch(() => 0);
	if (health !== 200) throw new Error(`Cutroom is not answering at ${BASE}`);
	const rows = [];
	// a fresh Chrome per clip (same profile, so Whisper stays cached): one tab holding three decoded videos and their
	// audio went over the 3 GB memory cap on the third clip
	for (const f of files) {
		const b = await launch();
		let r;
		try {
			await b.send("Page.enable");
			await b.send("Runtime.enable");
			await b.send("DOM.enable");
			r = await checkOne(b, f);
		} finally {
			await b.close().catch(() => {});
		}
		rows.push(r);
		console.log(`${r.file}: ${r.durationSec}s ${r.width}x${r.height} ${r.sizeMB} MB · timeline ${r.marks.timeline}s · model ${r.marks.transcribe !== undefined && r.marks.model !== undefined ? Math.round((r.marks.transcribe - r.marks.model) * 10) / 10 : "–"}s · transcribe ${r.transcribeSec}s (${r.realtime}x real time) · ${r.segments} lines · longest stall ${r.longestStallSec}s${r.error ? ` · ERROR ${r.error}` : ""}`);
	}
	fs.mkdirSync(OUT, { recursive: true });
	const jsonPath = path.join(OUT, "uploads.json");
	const all = fs.existsSync(jsonPath) ? JSON.parse(fs.readFileSync(jsonPath, "utf8")) : {};
	all[LABEL] = { date: new Date().toISOString(), cpus: os.cpus().length, load: os.loadavg().map((x) => Math.round(x * 10) / 10), rows };
	fs.writeFileSync(jsonPath, JSON.stringify(all, null, "\t"));
	fs.writeFileSync(path.join(OUT, "UPLOADS.md"), report(all));
	console.log(`Wrote docs/evals/UPLOADS.md (${LABEL}).`);
}

function report(all) {
	const lines = [
		"# Upload path check",
		"",
		"Generated by `apps/web/scripts/upload-check.mjs`: each clip is dropped into a new project in a headless Chrome against a local `next start`, and the in-browser pipeline is timed (seconds from the drop). Whisper (whisper-tiny, WASM) runs on this machine's CPU, so absolute times depend on the machine and its load (shown per run).",
		"",
	];
	for (const [label, run] of Object.entries(all)) {
		lines.push(`## ${label} (${run.date.slice(0, 16).replace("T", " ")}, ${run.cpus} threads, load ${run.load.join(" / ")})`, "", "| Clip | Length | Size | On the timeline | Audio decoded | Whisper loaded | Transcribed | Speed | Lines | Longest stall |", "|---|---|---|---|---|---|---|---|---|---|");
		for (const r of run.rows) {
			const m = r.marks;
			const dur = r.durationSec ? `${Math.floor(r.durationSec / 60)}:${String(Math.round(r.durationSec % 60)).padStart(2, "0")}` : "–";
			lines.push(`| ${r.file} (${r.width}×${r.height}) | ${dur} | ${r.sizeMB} MB | ${m.timeline ?? "–"} s | ${m.model ?? "–"} s | ${m.transcribe ?? "–"} s | ${r.error ? `❌ ${r.error}` : `${m.done} s (${r.transcribeSec} s of Whisper)`} | ${r.realtime ?? "–"}× real time | ${r.segments ?? "–"} | ${r.longestStallSec} s |`);
		}
		lines.push("");
	}
	return lines.join("\n");
}

process.on("exit", (code) => code === 0 && !fs.existsSync(path.join(OUT, "uploads.json")) && console.error("exited before writing results"));
await main();
