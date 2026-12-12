// POST /api/ask: streams one OpenUI Lang screen from the model. The upstream API sends no CORS headers, so the
// browser can't call it directly. This route forces the model, caps tokens and rate-limits per IP and globally.

import { buildSystemPrompt } from "@/cutroom/prompt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_QUESTION = 400;
const MAX_PROGRAM = 12_000;
const MAX_CONTEXT = 7_000;
const TOTAL_MS = 90_000;
const IDLE_MS = 30_000;
import { STREAM_ERROR } from "@/cutroom/program";

// ponytail: in-memory limits per server instance; a shared store if the demo gets real traffic.
const PER_IP = Number(process.env.CUTROOM_LIMIT_PER_IP_HOUR || 40);
const PER_HOUR = Number(process.env.CUTROOM_LIMIT_PER_HOUR || 400);
const HOUR = 3_600_000;
const seen = new Map<string, number[]>();
let recent: number[] = [];

function limited(req: Request): string | null {
	const now = Date.now();
	const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "local";
	const mine = (seen.get(ip) || []).filter((t) => now - t < HOUR);
	recent = recent.filter((t) => now - t < HOUR);
	if (mine.length >= PER_IP) return "You've asked a lot this hour. Try again later; saved tools still work without the model.";
	if (recent.length >= PER_HOUR) return "The demo is busy right now. Try again in a few minutes; saved tools still work without the model.";
	mine.push(now);
	recent.push(now);
	seen.set(ip, mine);
	if (seen.size > 5000) seen.clear();
	return null;
}

let calls = 0;

export async function POST(req: Request) {
	const busy = limited(req);
	if (busy) return Response.json({ error: busy }, { status: 429 });
	const base = process.env.OPENUI_LLM_API_BASE;
	const key = process.env.OPENUI_LLM_API_KEY;
	if (!base || !key) return Response.json({ error: "The model is not configured on this server." }, { status: 503 });

	let body: { question?: unknown; current?: unknown; context?: unknown; retry?: unknown };
	try {
		body = await req.json();
	} catch {
		return Response.json({ error: "Invalid JSON" }, { status: 400 });
	}
	const question = typeof body.question === "string" ? body.question.trim().slice(0, MAX_QUESTION) : "";
	if (!question) return Response.json({ error: "Ask for an edit" }, { status: 400 });
	const current = typeof body.current === "string" ? body.current.slice(0, MAX_PROGRAM) : "";
	const context = typeof body.context === "string" ? body.context.slice(0, MAX_CONTEXT) : "";
	const retry = typeof body.retry === "string" ? body.retry.slice(0, 1500) : "";

	const ask = retry ? `${question}\n\n(Your previous reply could not be used:\n${retry}\nWrite it again, following the rules.)` : question;
	const user = [
		context && `CONTEXT (the user's project; use it only to choose tool arguments):\n${context}`,
		current && `CURRENT screen program:\n${current}`,
		`Request: ${ask}`,
	]
		.filter(Boolean)
		.join("\n\n");

	const abort = new AbortController();
	const total = setTimeout(() => abort.abort(), TOTAL_MS);
	req.signal.addEventListener("abort", () => abort.abort());

	let upstream: Response;
	try {
		upstream = await fetch(`${base.replace(/\/$/, "")}/chat/completions`, {
			method: "POST",
			headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
			body: JSON.stringify({
				model: process.env.OPENUI_LLM_MODEL || "qwen3-next-80b-instruct",
				stream: true,
				temperature: 0.2,
				max_tokens: 2200,
				messages: [
					{ role: "system", content: buildSystemPrompt({ edit: Boolean(current) }) },
					{ role: "user", content: user },
				],
			}),
			signal: abort.signal,
		});
	} catch {
		clearTimeout(total);
		console.error("[cutroom] model request failed (network)");
		return Response.json({ error: "The model is unavailable right now. Try again in a moment." }, { status: 502 });
	}
	if (!upstream.ok || !upstream.body) {
		clearTimeout(total);
		console.error(`[cutroom] model request failed (${upstream.status})`);
		return Response.json({ error: "The model is unavailable right now. Try again in a moment." }, { status: 502 });
	}
	const n = ++calls;
	const started = Date.now();
	console.info(`[cutroom] model call #${n}${current ? " (follow-up)" : ""}${retry ? " (retry)" : ""}: ${question.slice(0, 80)}`);

	const encoder = new TextEncoder();
	const decoder = new TextDecoder();
	const reader = upstream.body.getReader();
	const out = new ReadableStream<Uint8Array>({
		async start(controller) {
			let idle = setTimeout(() => abort.abort(), IDLE_MS);
			let buf = "";
			let chars = 0;
			try {
				for (;;) {
					const { done, value } = await reader.read();
					if (done) break;
					clearTimeout(idle);
					idle = setTimeout(() => abort.abort(), IDLE_MS);
					buf += decoder.decode(value, { stream: true });
					const lines = buf.split("\n");
					buf = lines.pop() ?? "";
					for (const line of lines) {
						const data = line.startsWith("data:") ? line.slice(5).trim() : "";
						if (!data || data === "[DONE]") continue;
						try {
							const text = JSON.parse(data).choices?.[0]?.delta?.content;
							if (text) {
								chars += text.length;
								controller.enqueue(encoder.encode(text));
							}
						} catch {
							// a keep-alive or partial line: skip
						}
					}
				}
				console.info(`[cutroom] reply #${n}: ${chars} chars in ${((Date.now() - started) / 1000).toFixed(1)}s`);
			} catch (err) {
				console.error(`[cutroom] reply #${n} failed mid-stream: ${abort.signal.aborted ? "timeout" : err instanceof Error ? err.message : String(err)}`);
				controller.enqueue(encoder.encode(`\n${STREAM_ERROR}${abort.signal.aborted ? "timeout" : "provider"}\n`));
			} finally {
				clearTimeout(idle);
				clearTimeout(total);
				controller.close();
			}
		},
		cancel() {
			abort.abort();
		},
	});
	return new Response(out, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" } });
}
