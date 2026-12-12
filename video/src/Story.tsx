// The Cutroom story video: a calm product film over a deep blue-black backdrop, in Cutroom's
// blue. One thing at a time; sentence cards whose words resolve out of a blur; the real Cutroom
// footage (CDP screencast of the running app, never mocked up) as cropped floating cards with soft
// shadows and a slow push-in; beats joined by cross-blurs. The pointer is drawn by the film where
// the real clicks went (video/capture logs them). Adapted from openui-excel's video/src/Story.tsx.
// Beat order, segments and crops: timeline.json; clips, events and start times: public/props.json
// (video/prep.py).
import React from 'react';
import {AbsoluteFill, Easing, OffthreadVideo, Sequence, continueRender, delayRender, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';

// The live address for the end card (e.g. the Amplify URL); empty hides the line.
const SITE_URL = 'main.dwwyop1fzt7ok.amplifyapp.com';

export const FPS = 30;
export const W = 1920;
export const H = 1080;
const fr = (s: number) => Math.round(s * FPS);
const CLAMP = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;
const OUT = Easing.bezier(0.16, 1, 0.3, 1);
const IN = Easing.bezier(0.5, 0, 0.75, 0);
const INOUT = Easing.bezier(0.45, 0, 0.25, 1);

// ---------------------------------------------------------------- palette (Cutroom blue on night)
const C = {
	canvas: '#0b0d12',
	ink: '#eef2f8',
	muted: '#8790a2',
	accent: '#5b9bff',
	glow: '70,130,255',
	warm: '120,90,255',
};
const SANS = 'Inter, sans-serif';
const MONO = '"JetBrains Mono", monospace';

// ---------------------------------------------------------------- props (video/prep.py)
type Rect = [number, number, number, number];
type Clip = {src: string; w: number; h: number; dur: number; rect: Rect};
type Ev = {t: number; type: string; raw: number; end?: number; from?: {x: number; y: number}; to?: {x: number; y: number}; x?: number; y?: number; label?: string; id?: string};
type Beat = {at: number; dur: number; segs?: [number, number, number][]; clips?: Record<string, Clip>; events?: Ev[]; mouse?: {x: number; y: number}; card?: boolean};
export type Props = {beats: Record<string, Beat>; order: string[]; duration: number; vo: Record<string, number>};

// ---------------------------------------------------------------- fonts
const FONTS: [string, string, string][] = [
	['Inter', 'fonts/inter-latin-400-normal.woff2', '400'],
	['Inter', 'fonts/inter-latin-500-normal.woff2', '500'],
	['Inter', 'fonts/inter-latin-600-normal.woff2', '600'],
	['Inter', 'fonts/inter-latin-700-normal.woff2', '700'],
	['JetBrains Mono', 'fonts/jetbrains-mono-latin-400-normal.woff2', '400'],
	['JetBrains Mono', 'fonts/jetbrains-mono-latin-500-normal.woff2', '500'],
];
let fontsLoading: Promise<void> | null = null;
const useFonts = () => {
	const [handle] = React.useState(() => delayRender('fonts'));
	React.useEffect(() => {
		fontsLoading =
			fontsLoading ??
			Promise.all(
				FONTS.map(([family, file, weight]) =>
					new FontFace(family, `url(${staticFile(file)})`, {weight}).load().then((f) => {
						document.fonts.add(f);
					}),
				),
			).then(() => undefined);
		fontsLoading.then(() => continueRender(handle));
	}, [handle]);
};

// ---------------------------------------------------------------- motion helpers
const blurInOut = (f: number, a: number, b: number, o: {inDur?: number; outDur?: number; blur?: number; rise?: number} = {}) => {
	const {inDur = 12, outDur = 10, blur = 18, rise = 10} = o;
	const pin = interpolate(f, [a, a + inDur], [0, 1], {...CLAMP, easing: OUT});
	const pout = interpolate(f, [b - outDur, b], [0, 1], {...CLAMP, easing: IN});
	return {
		opacity: Math.min(pin * 1.5, 1) * (1 - pout),
		filter: `blur(${(blur * (1 - pin) + blur * pout).toFixed(2)}px)`,
		transform: `translateY(${(rise * (1 - pin)).toFixed(2)}px)`,
	};
};
const springIn = (f: number, at: number, fps: number, damping = 14) => spring({frame: f - at, fps, config: {damping, stiffness: 120, mass: 0.9}});
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// ---------------------------------------------------------------- background
// Night blue, faint timeline ticks drifting left (a ruler seen from far away) and two soft glows.
const Backdrop: React.FC = () => {
	const f = useCurrentFrame();
	const t = f / FPS;
	const line = 'rgba(160,185,255,0.05)';
	return (
		<AbsoluteFill style={{background: C.canvas}}>
			<AbsoluteFill
				style={{
					background: [
						`radial-gradient(48% 60% at ${14 + Math.sin(t / 7) * 5}% ${102 + Math.cos(t / 9) * 3}%, rgba(${C.glow},0.20), rgba(${C.glow},0) 72%)`,
						`radial-gradient(42% 52% at ${88 + Math.sin(t / 9) * 4}% ${-4 + Math.sin(t / 6) * 3}%, rgba(${C.warm},0.16), rgba(${C.warm},0) 70%)`,
						`radial-gradient(32% 40% at 55% 50%, rgba(120,150,220,0.06), rgba(120,150,220,0) 70%)`,
					].join(','),
				}}
			/>
			<AbsoluteFill
				style={{
					inset: -240,
					transform: `translate(${(-t * 6).toFixed(2)}px, ${(Math.sin(t / 6) * 6).toFixed(2)}px)`,
					backgroundImage: `linear-gradient(90deg, ${line} 1px, transparent 1px), linear-gradient(90deg, rgba(160,185,255,0.028) 1px, transparent 1px)`,
					backgroundSize: '160px 100%, 32px 100%',
					maskImage: 'radial-gradient(70% 60% at 50% 50%, black 20%, transparent 100%)',
				}}
			/>
		</AbsoluteFill>
	);
};

// ---------------------------------------------------------------- sentence cards
type Word = {w: string; accent?: boolean};
const parse = (line: string): Word[] => line.split(' ').map((w) => (w.startsWith('*') ? {w: w.slice(1), accent: true} : {w}));
const Words: React.FC<{lines: string[]; starts: number[]; end: number; size: number; weight?: number; stagger?: number; color?: string}> = ({lines, starts, end, size, weight = 600, stagger = 4, color = C.ink}) => {
	const f = useCurrentFrame();
	let k = 0;
	const total = lines.reduce((n, l) => n + parse(l).length, 0);
	return (
		<div style={{fontFamily: SANS, fontWeight: weight, fontSize: size, letterSpacing: '-0.035em', lineHeight: 1.12, color, textAlign: 'center'}}>
			{lines.map((l, li) => (
				<div key={li} style={{whiteSpace: 'nowrap'}}>
					{parse(l).map((wd, wi, arr) => {
						const i = k++;
						const st = blurInOut(f, starts[li] + wi * stagger, end - (total - i) * 1.5, {inDur: 11, outDur: 9, blur: 18, rise: 0});
						return (
							<span key={wi} style={{display: 'inline-block', marginRight: wi < arr.length - 1 ? '0.26em' : 0, color: wd.accent ? C.accent : undefined, ...st}}>
								{wd.w}
							</span>
						);
					})}
				</div>
			))}
		</div>
	);
};

// ---------------------------------------------------------------- floating cards
const SHADOW = '0 0 0 1px rgba(255,255,255,0.09), 0 2px 6px rgba(0,0,0,0.35), 0 18px 48px rgba(0,0,0,0.45), 0 50px 120px rgba(0,0,0,0.5), 0 0 90px rgba(70,130,255,0.10)';
type Box = {cx: number; cy: number; w: number};
const Float: React.FC<{f: number; enter: number; exit: number; box: Box; h: number; push?: number; radius?: number; z?: number; origin?: string; children: React.ReactNode}> = ({
	f,
	enter,
	exit,
	box,
	h,
	push = 0.045,
	radius = 18,
	z = 1,
	origin = '50% 50%',
	children,
}) => {
	const {fps} = useVideoConfig();
	if (f < enter - 2 || f > exit + 1) return null;
	const sp = springIn(f, enter, fps, 15);
	const out = interpolate(f, [exit - 10, exit], [0, 1], {...CLAMP, easing: IN});
	const p = interpolate(f, [enter, exit], [0, 1], {...CLAMP, easing: Easing.inOut(Easing.sin)});
	const blur = 16 * (1 - interpolate(f, [enter, enter + 12], [0, 1], {...CLAMP, easing: OUT})) + 16 * out;
	const drift = Math.sin((f - enter) / 55) * 4;
	const s = (0.94 + 0.06 * sp) * (1 + push * p) * (1 - 0.03 * out);
	return (
		<div
			style={{
				position: 'absolute',
				left: box.cx - box.w / 2,
				top: box.cy - h / 2 + drift,
				width: box.w,
				height: h,
				zIndex: z,
				borderRadius: radius,
				overflow: 'hidden',
				background: '#141518',
				boxShadow: SHADOW,
				opacity: Math.min(1, sp * 1.7) * (1 - out),
				transform: `translateY(${((1 - sp) * 40).toFixed(2)}px) scale(${s.toFixed(4)})`,
				transformOrigin: origin,
				filter: blur > 0.2 ? `blur(${blur.toFixed(2)}px)` : undefined,
			}}
		>
			{children}
		</div>
	);
};

// The pointer where the real clicks went: glides on the logged path (in beat time), presses with
// a small blue ring. `r` is the shown region in capture CSS px, `k` display px per CSS px.
const pointerAt = (B: Beat, t: number) => {
	let pos = B.mouse ?? {x: -100, y: -100};
	for (const e of B.events ?? []) {
		if (e.type !== 'glide' || e.t > t) continue;
		const end = e.end ?? e.t + (e.dur ?? 0.5);
		const p = end > e.t ? Math.min(1, (t - e.t) / (end - e.t)) : 1;
		const q = INOUT(p);
		pos = {x: e.from!.x + (e.to!.x - e.from!.x) * q, y: e.from!.y + (e.to!.y - e.from!.y) * q};
	}
	return pos;
};
const Pointer: React.FC<{B: Beat; r: Rect; k: number}> = ({B, r, k}) => {
	const f = useCurrentFrame();
	const t = f / FPS - B.at;
	if (t < 0 || t > B.dur + 0.1) return null;
	const pos = pointerAt(B, t);
	const x = (pos.x - r[0]) * k;
	const y = (pos.y - r[1]) * k;
	const press = (B.events ?? []).filter((e) => e.type === 'press' && e.t <= t && t - e.t < 0.6).pop();
	const pt = press ? t - press.t : 1;
	const squish = press ? 1 - 0.14 * Math.sin(Math.min(1, pt / 0.22) * Math.PI) : 1;
	return (
		<div style={{position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', pointerEvents: 'none'}}>
			{press ? (
				<div
					style={{
						position: 'absolute',
						left: x - 26,
						top: y - 26,
						width: 52,
						height: 52,
						borderRadius: 26,
						border: `3px solid ${C.accent}`,
						opacity: 0.9 * (1 - pt / 0.6),
						transform: `scale(${(0.4 + pt * 1.4).toFixed(3)})`,
					}}
				/>
			) : null}
			<svg width={34} height={40} viewBox="0 0 17 20" style={{position: 'absolute', left: x - 3, top: y - 2, transform: `scale(${squish.toFixed(3)})`, transformOrigin: '3px 2px', filter: 'drop-shadow(0 2px 5px rgba(0,0,0,0.6))'}}>
				<path d="M1.5 1.2 L1.5 15.6 L5.1 12.2 L7.6 18.2 L10.2 17.1 L7.7 11.3 L12.6 11.3 Z" fill="#ffffff" stroke="#0b0d12" strokeWidth="1.1" strokeLinejoin="round" />
			</svg>
		</div>
	);
};

// A card's clip for one beat, shown `boxW` wide, with the pointer on top. The clip starts at the
// beat's start; a card that spans joined beats lists one Shot per beat.
const Shot: React.FC<{B: Beat; card: string; boxW: number; pointer?: boolean}> = ({B, card, boxW, pointer = true}) => {
	const clip = B.clips?.[card];
	if (!clip) return null;
	const r = clip.rect;
	const k = boxW / r[2];
	return (
		<>
			<Sequence from={fr(B.at)} durationInFrames={Math.max(1, Math.round(clip.dur * FPS))} layout="none">
				<OffthreadVideo src={staticFile(clip.src)} muted style={{position: 'absolute', left: 0, top: 0, width: boxW, height: (r[3] * boxW) / r[2], maxWidth: 'none'}} />
			</Sequence>
			{pointer ? <Pointer B={B} r={r} k={k} /> : null}
		</>
	);
};
const hOf = (B: Beat, card: string, w: number) => {
	const r = B.clips![card].rect;
	return (r[3] * w) / r[2];
};

// Beat time of an event, by type and label or mark id; raw capture time mapped through the segments.
const tOf = (B: Beat, type: string, key: string, nth = 0) => (B.events ?? []).filter((e) => e.type === type && (e.label === key || e.id === key))[nth]?.t ?? 0;
const mapRaw = (B: Beat, raw: number) => {
	let acc = 0;
	for (const [a, b, r] of B.segs ?? []) {
		if (raw < a) return acc;
		if (raw <= b) return acc + (raw - a) / r;
		acc += (b - a) / r;
	}
	return acc;
};
const fb = (B: Beat, t: number) => fr(B.at + t);
const end = (B: Beat) => fr(B.at + B.dur);
const swap = (f: number, at: number) => interpolate(f, [at - 2, at + 16], [0, 1], {...CLAMP, easing: INOUT});
const mixBox = (a: Box, b: Box, t: number): Box => ({cx: lerp(a.cx, b.cx, t), cy: lerp(a.cy, b.cy, t), w: lerp(a.w, b.w, t)});

const Tag: React.FC<{a: number; b: number; text?: string}> = ({a, b, text = 'Live model · sped up'}) => {
	const f = useCurrentFrame();
	if (f < a - 2 || f > b + 2) return null;
	return (
		<div style={{position: 'absolute', left: 56, bottom: 44, fontFamily: MONO, fontSize: 19, color: C.muted, display: 'flex', alignItems: 'center', gap: 12, ...blurInOut(f, a, b, {blur: 8, rise: 0, inDur: 14, outDur: 10})}}>
			<span style={{width: 8, height: 8, borderRadius: 4, background: C.accent, opacity: 0.9}} />
			{text}
		</div>
	);
};

// ---------------------------------------------------------------- beats
const Hook: React.FC<{B: Beat}> = ({B}) => {
	const a = fb(B, 0);
	return (
		<AbsoluteFill style={{alignItems: 'center', justifyContent: 'center'}}>
			<Words lines={['What if every edit', 'came with its own *tool?']} starts={[a + 8, a + 24]} end={end(B)} size={104} />
		</AbsoluteFill>
	);
};

// An Ask beat: the prompt is typed in the prompt card over the real timeline; from the press of
// Enter the generated screen takes over and the timeline steps aside. `rest` lists the cards'
// boxes after the swap; `cont` is a joined beat whose clips continue in the same cards.
type Layout = {prompt: Box; tlA: Box; tl: Box; ask: Box};
const AskBeat: React.FC<{B: Beat; cont?: Beat; L: Layout; askPush?: number; extra?: React.ReactNode}> = ({B, cont, L, askPush = 0.03, extra}) => {
	const f = useCurrentFrame();
	const a = fb(B, 0);
	const b = cont ? end(cont) : end(B);
	const send = fb(B, mapRaw(B, (B.events ?? []).find((e) => e.type === 'key')?.raw ?? 0));
	const hasPrompt = !!B.clips?.prompt && send > a + 3;
	const t = hasPrompt ? swap(f, send + 4) : 1;
	const tl = mixBox(L.tlA, L.tl, t);
	return (
		<>
			{hasPrompt ? (
				<Float f={f} enter={a + 2} exit={send + 14} box={L.prompt} h={hOf(B, 'prompt', L.prompt.w)} z={3} push={0.02} radius={16}>
					<Shot B={B} card="prompt" boxW={L.prompt.w} />
				</Float>
			) : null}
			<Float f={f} enter={a} exit={b} box={tl} h={hOf(B, 'tl', tl.w)} push={0.02} radius={14}>
				<Shot B={B} card="tl" boxW={tl.w} pointer={false} />
				{cont ? <Shot B={cont} card="tl" boxW={tl.w} pointer={false} /> : null}
			</Float>
			<Float f={f} enter={hasPrompt ? send + 2 : a} exit={b} box={L.ask} h={hOf(B, 'ask', L.ask.w)} z={2} push={askPush} origin="50% 30%">
				<Shot B={B} card="ask" boxW={L.ask.w} />
				{cont ? <Shot B={cont} card="ask" boxW={L.ask.w} /> : null}
			</Float>
			{extra}
		</>
	);
};

const PROMPT: Box = {cx: W / 2, cy: 430, w: 1100};
const TL_A: Box = {cx: W / 2, cy: 640, w: 1180};

// 1. "Tighten it": the cuts land, the dial merges them back and brings them again.
const Tighten: React.FC<{B: Beat}> = ({B}) => <AskBeat B={B} L={{prompt: PROMPT, tlA: TL_A, tl: {cx: 720, cy: 875, w: 1180}, ask: {cx: 1380, cy: 420, w: 900}}} />;

// 2. Best take, then a click on the other take re-cuts the timeline.
const Takes: React.FC<{B: Beat; P: Beat}> = ({B, P}) => <AskBeat B={B} cont={P} L={{prompt: PROMPT, tlA: TL_A, tl: {cx: W / 2, cy: 870, w: 1180}, ask: {cx: W / 2, cy: 405, w: 1020}}} />;

// 3. Chapters: marker 2 dragged to where the answer starts, then copied; the toast pops in.
const Chapters: React.FC<{B: Beat; D: Beat}> = ({B, D}) => {
	const f = useCurrentFrame();
	const copy = fb(D, tOf(D, 'press', 'copy')) + 8;
	return (
		<AskBeat
			B={B}
			cont={D}
			L={{prompt: PROMPT, tlA: TL_A, tl: {cx: 520, cy: 470, w: 900}, ask: {cx: 1400, cy: 540, w: 860}}}
			extra={
				<Float f={f} enter={copy} exit={end(D)} box={{cx: 520, cy: 700, w: 500}} h={hOf(D, 'toast', 500)} z={4} push={0.03} radius={16}>
					<Shot B={D} card="toast" boxW={500} pointer={false} />
				</Float>
			}
		/>
	);
};

// 4. The vertical teaser lands shot by shot; the 9:16 preview joins once it has a frame; the
// follow-up "make it 20 seconds" is typed in the prompt card over the same layout.
const Teaser: React.FC<{B: Beat; F: Beat}> = ({B, F}) => {
	const f = useCurrentFrame();
	const vert = fb(B, mapRaw(B, 11.9));
	const fsend = fb(F, mapRaw(F, (F.events ?? []).find((e) => e.type === 'key')?.raw ?? 0));
	return (
		<AskBeat
			B={B}
			cont={F}
			L={{prompt: PROMPT, tlA: TL_A, tl: {cx: 1100, cy: 895, w: 1180}, ask: {cx: 1430, cy: 390, w: 820}}}
			extra={
				<>
					<Float f={f} enter={vert} exit={end(F)} box={{cx: 420, cy: 470, w: 400}} h={hOf(B, 'vert', 400)} z={2} push={0.04}>
						<Shot B={B} card="vert" boxW={400} pointer={false} />
						<Shot B={F} card="vert" boxW={400} pointer={false} />
					</Float>
					<Float f={f} enter={fb(F, 0)} exit={fsend + 14} box={{cx: 1100, cy: 720, w: 1100}} h={hOf(F, 'prompt', 1100)} z={5} push={0.02} radius={16}>
						<Shot B={F} card="prompt" boxW={1100} />
					</Float>
				</>
			}
		/>
	);
};

// 5. Save as tool: the footer, the name typed.
const Save: React.FC<{B: Beat}> = ({B}) => {
	const f = useCurrentFrame();
	return (
		<Float f={f} enter={fb(B, 0)} exit={end(B)} box={{cx: W / 2, cy: H / 2, w: 1300}} h={hOf(B, 'foot', 1300)} push={0.05}>
			<Shot B={B} card="foot" boxW={1300} />
		</Float>
	);
};

// 6. The saved tool on another video: Tools sidebar, the 9:16 result, "no model call".
const Tool: React.FC<{B: Beat}> = ({B}) => {
	const f = useCurrentFrame();
	const a = fb(B, 0);
	const run = fb(B, tOf(B, 'press', 'run'));
	return (
		<>
			<Float f={f} enter={a} exit={end(B)} box={{cx: 560, cy: H / 2, w: 560}} h={hOf(B, 'tools', 560)} push={0.035}>
				<Shot B={B} card="tools" boxW={560} />
			</Float>
			<Float f={f} enter={run + 10} exit={end(B)} box={{cx: 1180, cy: 500, w: 400}} h={hOf(B, 'vert', 400)} z={2} push={0.04}>
				<Shot B={B} card="vert" boxW={400} pointer={false} />
			</Float>
			<Float f={f} enter={run + 16} exit={end(B)} box={{cx: 1560, cy: 900, w: 560}} h={hOf(B, 'head', 560)} z={3} push={0.02} radius={14}>
				<Shot B={B} card="head" boxW={560} pointer={false} />
			</Float>
		</>
	);
};

const Sentence: React.FC<{B: Beat; lines: string[]}> = ({B, lines}) => (
	<AbsoluteFill style={{alignItems: 'center', justifyContent: 'center'}}>
		<Words lines={lines} starts={lines.map((_, i) => fb(B, 0) + 6 + i * 14)} end={end(B)} size={96} />
	</AbsoluteFill>
);

const Logo: React.FC<{B: Beat}> = ({B}) => {
	const f = useCurrentFrame();
	const a = fb(B, 0);
	const b = end(B);
	const line = interpolate(f, [a + 18, a + 44], [0, 1], {...CLAMP, easing: OUT});
	const fade = interpolate(f, [b - 18, b], [0, 1], {...CLAMP, easing: IN});
	return (
		<AbsoluteFill style={{alignItems: 'center', justifyContent: 'center', opacity: 1 - fade}}>
			<div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', marginTop: -30}}>
				<Words lines={['*Cutroom']} starts={[a + 4]} end={b + 30} size={140} weight={700} stagger={3} />
				<div style={{height: 5, width: 460 * line, background: C.accent, borderRadius: 3, marginTop: 14, opacity: 0.9}} />
				<div style={{marginTop: 34}}>
					<Words lines={['Every request becomes its own editing tool.']} starts={[a + 20]} end={b + 30} size={46} weight={500} stagger={2} />
				</div>
				{SITE_URL ? <div style={{marginTop: 58, fontFamily: MONO, fontSize: 30, color: C.accent, ...blurInOut(f, a + 36, b + 30, {blur: 10})}}>{SITE_URL}</div> : null}
				<div style={{marginTop: 26, fontFamily: MONO, fontSize: 20, color: C.muted, ...blurInOut(f, a + 46, b + 30, {blur: 10})}}>
					Built with OpenUI · Built on OpenCut (MIT) · Sample: NASA/Goddard (public domain)
				</div>
			</div>
		</AbsoluteFill>
	);
};

// ---------------------------------------------------------------- the film
const within = (f: number, a: Beat, b: Beat = a) => f >= fb(a, 0) - 2 && f <= end(b) + 2;
export const Story: React.FC<Props> = (P) => {
	useFonts();
	const f = useCurrentFrame();
	const B = P.beats;
	if (!B) return <AbsoluteFill style={{background: C.canvas}} />;
	const wait = (b: Beat) => {
		const key = (b.events ?? []).find((e) => e.type === 'mark' && e.id === 'done');
		return key ? <Tag a={fb(b, 0) + 10} b={fb(b, key.t) + 6} /> : null;
	};
	return (
		<AbsoluteFill style={{background: C.canvas}}>
			<Backdrop />
			{within(f, B.hook) ? <Hook B={B.hook} /> : null}
			{within(f, B.tighten) ? <Tighten B={B.tighten} /> : null}
			{within(f, B.takes, B.pick) ? <Takes B={B.takes} P={B.pick} /> : null}
			{within(f, B.chapters, B.chapdrag) ? <Chapters B={B.chapters} D={B.chapdrag} /> : null}
			{within(f, B.teaser, B.follow) ? <Teaser B={B.teaser} F={B.follow} /> : null}
			{within(f, B.savecard) ? <Sentence B={B.savecard} lines={['Like the screen?', 'Save it as a *tool.']} /> : null}
			{within(f, B.save) ? <Save B={B.save} /> : null}
			{within(f, B.tool) ? <Tool B={B.tool} /> : null}
			{within(f, B.logo) ? <Logo B={B.logo} /> : null}
			{wait(B.tighten)}
			{wait(B.takes)}
			{wait(B.chapters)}
			{wait(B.teaser)}
			{wait(B.follow)}
			<Tag a={fb(B.tool, 0) + 10} b={end(B.tool)} text="Saved tool · no model call" />
		</AbsoluteFill>
	);
};
