"use client";

// Generic layout, text, input and collection parts. Styled with the editor's own UI kit and tokens.

import { type StateField, useIsStreaming, useStateField, useTriggerAction } from "@openuidev/react-lang";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button as UIButton } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider as UISlider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/utils/ui";
import { dockSize, useDock } from "./dock-context";

type R = { props: Record<string, any>; renderNode: (v: unknown) => ReactNode };

const fmtNum = (v: unknown) => {
	if (typeof v === "number") return Number.isInteger(v) ? String(v) : v.toFixed(Math.abs(v) < 10 ? 1 : 0);
	if (v == null || v === "") return "–";
	return String(v);
};
const str = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : typeof v === "number" ? fmtNum(v) : "");

/** A $state write after the hand stops (live controls re-run Queries; don't flood them). */
function useDebouncedField<T>(field: StateField<T>, ms = 140) {
	const [local, setLocal] = useState<T>(field.value);
	const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const dragging = useRef(false);
	// keyed by content: array/object values arrive as new references on every render
	const key = JSON.stringify(field.value ?? null);
	useEffect(() => {
		if (!dragging.current) setLocal(JSON.parse(key) as T);
	}, [key]);
	const set = (v: T) => {
		setLocal(v);
		dragging.current = true;
		if (timer.current) clearTimeout(timer.current);
		timer.current = setTimeout(() => {
			dragging.current = false;
			field.setValue(v);
		}, ms);
	};
	return [local, set] as const;
}

export function SurfaceView({ props, renderNode }: R) {
	const dock = useDock();
	if (dock) return <DockedSurface props={props} renderNode={renderNode} slot={dock.slot} />;
	return (
		<div className="flex flex-col gap-4">
			<header className="flex flex-col gap-0.5">
				<h2 className="text-base font-semibold leading-tight">{props.title}</h2>
				{str(props.subtitle) && <p className="text-muted-foreground text-xs">{str(props.subtitle)}</p>}
			</header>
			<div className="flex flex-col gap-4">{renderNode(props.children)}</div>
		</div>
	);
}

// In the dock under the preview: the title and the edit's summary go in the dock bar; controls (stats, dials,
// switches) stack in a narrow column on the left; players, lists and strips get the rest of the width.
function DockedSurface({ props, renderNode, slot }: R & { slot: HTMLElement | null }) {
	const kids: unknown[] = (Array.isArray(props.children) ? props.children : [props.children]).filter(Boolean);
	const sized = kids.map((k, i) => ({ k, i, size: dockSize(k) }));
	const narrow = sized.filter((x) => x.size === "narrow");
	const main = sized.filter((x) => x.size !== "narrow");
	const header = (
		<div className="flex min-w-0 items-baseline gap-2">
			<h2 className="shrink-0 text-sm font-semibold leading-tight">{props.title}</h2>
			{str(props.subtitle) && <p className="text-muted-foreground min-w-0 truncate text-xs" title={str(props.subtitle)}>{str(props.subtitle)}</p>}
		</div>
	);
	const mainGrid = (
		<div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,320px),1fr))] items-start gap-4">
			{main.map((x) => (
				<div key={x.i} className={cn("min-w-0", x.size === "full" && "col-span-full")}>
					{renderNode(x.k)}
				</div>
			))}
		</div>
	);
	return (
		<>
			{slot ? createPortal(header, slot) : header}
			{!main.length ? (
				<div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,240px),1fr))] items-start gap-4">
					{narrow.map((x) => (
						<div key={x.i} className="min-w-0">
							{renderNode(x.k)}
						</div>
					))}
				</div>
			) : !narrow.length ? (
				mainGrid
			) : (
				<div className="flex flex-col gap-4 @3xl:grid @3xl:grid-cols-[minmax(240px,300px)_minmax(0,1fr)] @3xl:items-start">
					<div className="flex min-w-0 flex-col gap-4">
						{narrow.map((x) => (
							<div key={x.i} className="min-w-0">
								{renderNode(x.k)}
							</div>
						))}
					</div>
					{mainGrid}
				</div>
			)}
		</>
	);
}

export function StackView({ props, renderNode }: R) {
	const gap = { sm: "gap-2", md: "gap-3", lg: "gap-5" }[props.gap as string] ?? "gap-3";
	return <div className={cn("flex flex-col", gap)}>{renderNode(props.children)}</div>;
}

export function RowView({ props, renderNode }: R) {
	const align = { start: "items-start", center: "items-center", between: "items-center justify-between", stretch: "items-stretch" }[props.align as string] ?? "items-stretch";
	// a row of stats stays one row down to ~80px a stat (the dock's control column is narrow)
	const kids: unknown[] = Array.isArray(props.children) ? props.children : [];
	const stats = kids.length > 1 && kids.every((k) => (k as { typeName?: string })?.typeName === "Stat");
	return <div className={cn("flex flex-wrap gap-3 [&>*]:min-w-0 [&>*]:flex-1 [&>.w-fit]:flex-none [&>.w-fit]:basis-auto", stats ? "gap-2 [&>*]:basis-[80px]" : "[&>*]:basis-[140px]", align)}>{renderNode(props.children)}</div>;
}

export function CardView({ props, renderNode }: R) {
	return (
		<div
			className={cn(
				"bg-card flex flex-col gap-2.5 rounded-md border p-3",
				props.tone === "accent" && "border-primary/40 bg-primary/5",
				props.tone === "muted" && "bg-accent/40",
			)}
		>
			{props.title && <div className="text-xs font-semibold">{props.title}</div>}
			{renderNode(props.children)}
		</div>
	);
}

export function SectionView({ props, renderNode }: R) {
	return (
		<section className="flex flex-col gap-2">
			<div className="flex items-baseline justify-between gap-2">
				<h3 className="text-muted-foreground text-[11px] font-semibold tracking-wide uppercase">{props.title}</h3>
				{str(props.hint) && <span className="text-muted-foreground text-[11px]">{str(props.hint)}</span>}
			</div>
			{renderNode(props.children)}
		</section>
	);
}

export function TabsView({ props, renderNode }: R) {
	const tabs = (Array.isArray(props.tabs) ? props.tabs : []).filter((t: any) => t?.props);
	const [active, setActive] = useState(0);
	const cur = tabs[Math.min(active, tabs.length - 1)];
	return (
		<div className="flex flex-col gap-3">
			<div className="bg-accent flex gap-1 rounded-md p-1" role="tablist">
				{tabs.map((t: any, i: number) => (
					<button
						key={`${t.props.label}-${i}`}
						type="button"
						role="tab"
						aria-selected={i === active}
						onClick={() => setActive(i)}
						className={cn("flex-1 rounded-sm px-2 py-1 text-xs font-medium transition-colors", i === active ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground")}
					>
						{t.props.label}
					</button>
				))}
			</div>
			{cur && <div className="flex flex-col gap-4">{renderNode(cur.props.children)}</div>}
		</div>
	);
}

export function TabView({ props, renderNode }: R) {
	return <div className="flex flex-col gap-4">{renderNode(props.children)}</div>;
}

export function TitleView({ props }: R) {
	return <h3 className="text-sm font-semibold">{str(props.text)}</h3>;
}

export function TextView({ props }: R) {
	const text = str(props.content);
	if (props.tone === "mono")
		return <pre className="bg-accent/60 max-h-56 overflow-auto rounded-sm p-2.5 font-mono text-xs leading-relaxed whitespace-pre-wrap">{text || " "}</pre>;
	if (props.tone === "lead")
		return (
			<p title={text} className="line-clamp-3 text-sm leading-snug font-medium">
				{text}
			</p>
		);
	return <p className={cn("text-sm", props.tone === "muted" && "text-muted-foreground text-xs")}>{text}</p>;
}

const TONES: Record<string, string> = {
	good: "bg-constructive/15 text-constructive border-constructive/30",
	warn: "bg-caution/15 text-caution border-caution/30",
	bad: "bg-destructive/15 text-destructive border-destructive/30",
	accent: "bg-primary/15 text-primary border-primary/30",
};

export function TagView({ props }: R) {
	const label = str(props.label);
	if (!label) return null;
	return <span className={cn("inline-flex w-fit items-center rounded-sm border px-1.5 py-0.5 text-[11px] font-medium", TONES[str(props.tone)] ?? "bg-accent text-foreground border-transparent")}>{label}</span>;
}

export function StatView({ props }: R) {
	return (
		<div className="bg-accent/50 flex flex-col gap-0.5 rounded-md px-3 py-2">
			<span className="text-muted-foreground text-[11px]">{props.label}</span>
			<span className="text-lg font-semibold tabular-nums leading-tight">
				{fmtNum(props.value)}
				{props.unit && props.value != null && props.value !== "" && <span className="text-muted-foreground ml-0.5 text-xs font-normal">{props.unit}</span>}
			</span>
			{str(props.hint) && <span className="text-muted-foreground text-[11px]">{str(props.hint)}</span>}
		</div>
	);
}

export function ButtonView({ props }: R) {
	const trigger = useTriggerAction();
	const streaming = useIsStreaming();
	const [busy, setBusy] = useState(false);
	const variant = props.variant === "primary" ? "default" : props.variant === "ghost" ? "ghost" : "outline";
	return (
		<UIButton
			type="button"
			size="sm"
			variant={variant}
			disabled={streaming || busy}
			className={cn("w-fit", props.variant === "primary" && "bg-primary text-primary-foreground hover:bg-primary/90")}
			onClick={async () => {
				setBusy(true);
				try {
					await trigger(props.label, undefined, props.action as never);
				} finally {
					setBusy(false);
				}
			}}
		>
			{props.label}
		</UIButton>
	);
}

export function DialView({ props }: R) {
	const field = useStateField<number>("dial", props.value);
	const [v, setV] = useDebouncedField(field);
	const min = Number(props.min ?? 0);
	const max = Number(props.max ?? 1);
	const step = Number(props.step ?? (max - min) / 100);
	const val = typeof v === "number" ? v : Number(v ?? min) || min;
	const frac = Math.max(0, Math.min(1, (val - min) / (max - min || 1)));
	const start = useRef<{ y: number; v: number } | null>(null);
	const clamp = (x: number) => Math.round(Math.max(min, Math.min(max, x)) / step) * step;
	const angle = -135 + frac * 270;
	const arc = (a0: number, a1: number) => {
		const p = (a: number) => [32 + 24 * Math.sin((a * Math.PI) / 180), 32 - 24 * Math.cos((a * Math.PI) / 180)];
		const [x0, y0] = p(a0);
		const [x1, y1] = p(a1);
		return `M ${x0} ${y0} A 24 24 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1} ${y1}`;
	};
	return (
		<div className="flex items-center gap-3">
			<svg
				role="slider"
				aria-label={props.label}
				aria-valuemin={min}
				aria-valuemax={max}
				aria-valuenow={val}
				tabIndex={0}
				viewBox="0 0 64 64"
				className="size-16 shrink-0 cursor-ns-resize touch-none select-none focus-visible:outline-1"
				onPointerDown={(e) => {
					(e.target as Element).setPointerCapture(e.pointerId);
					start.current = { y: e.clientY, v: val };
				}}
				onPointerMove={(e) => {
					if (!start.current) return;
					setV(Number(clamp(start.current.v + ((start.current.y - e.clientY) / 120) * (max - min)).toFixed(4)));
				}}
				onPointerUp={() => {
					start.current = null;
				}}
				onWheel={(e) => setV(Number(clamp(val + (e.deltaY < 0 ? step : -step)).toFixed(4)))}
				onKeyDown={(e) => {
					if (e.key === "ArrowUp" || e.key === "ArrowRight") setV(Number(clamp(val + step).toFixed(4)));
					if (e.key === "ArrowDown" || e.key === "ArrowLeft") setV(Number(clamp(val - step).toFixed(4)));
				}}
			>
				<path d={arc(-135, 135)} className="stroke-accent" strokeWidth="5" fill="none" strokeLinecap="round" />
				{frac > 0.005 && <path d={arc(-135, angle)} className="stroke-primary" strokeWidth="5" fill="none" strokeLinecap="round" />}
				<circle cx="32" cy="32" r="15" className="fill-accent stroke-border" />
				<line x1="32" y1="32" x2={32 + 12 * Math.sin((angle * Math.PI) / 180)} y2={32 - 12 * Math.cos((angle * Math.PI) / 180)} className="stroke-foreground" strokeWidth="2.5" strokeLinecap="round" />
			</svg>
			<div className="flex min-w-0 flex-col">
				<span className="text-muted-foreground text-[11px] leading-tight">{props.label}</span>
				<span className="text-lg font-semibold tabular-nums">
					{Number(val.toFixed(2))}
					{props.unit && <span className="text-muted-foreground ml-0.5 text-xs font-normal">{props.unit}</span>}
				</span>
			</div>
		</div>
	);
}

export function SliderView({ props }: R) {
	const field = useStateField<number>("slider", props.value);
	const [v, setV] = useDebouncedField(field);
	const val = typeof v === "number" ? v : Number(props.min ?? 0);
	return (
		<div className="flex flex-col gap-1.5">
			<div className="flex justify-between text-[11px]">
				<span className="text-muted-foreground">{props.label}</span>
				<span className="tabular-nums">
					{Number(val.toFixed(2))}
					{props.unit}
				</span>
			</div>
			<UISlider value={[val]} min={props.min} max={props.max} step={props.step ?? (props.max - props.min) / 100} onValueChange={([x]) => setV(x)} aria-label={props.label} />
		</div>
	);
}

export function ToggleView({ props }: R) {
	const field = useStateField<boolean>("toggle", props.value);
	return (
		<label className="flex items-center gap-2 text-sm">
			<Switch checked={!!field.value} onCheckedChange={(c) => field.setValue(c)} />
			{props.label}
		</label>
	);
}

export function SegmentedView({ props }: R) {
	const field = useStateField<string>("segmented", props.value);
	const options: string[] = Array.isArray(props.options) ? props.options : [];
	return (
		<div className="flex flex-col gap-1">
			{props.label && <span className="text-muted-foreground text-[11px]">{props.label}</span>}
			<div className="bg-accent flex w-fit gap-0.5 rounded-md p-0.5" role="radiogroup" aria-label={props.label}>
				{options.map((o) => (
					<button
						key={o}
						type="button"
						role="radio"
						aria-checked={field.value === o}
						onClick={() => field.setValue(o)}
						className={cn("rounded-sm px-2.5 py-1 text-xs font-medium tabular-nums", field.value === o ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground")}
					>
						{o}
					</button>
				))}
			</div>
		</div>
	);
}

export function TextFieldView({ props }: R) {
	const field = useStateField<string>("text", props.value);
	const [v, setV] = useDebouncedField(field, 300);
	return (
		<label className="flex flex-col gap-1">
			{props.label && <span className="text-muted-foreground text-[11px]">{props.label}</span>}
			<Input value={v ?? ""} placeholder={props.placeholder} onChange={(e) => setV(e.target.value)} className="h-8" />
		</label>
	);
}

export function TextListView({ props }: R) {
	const field = useStateField<string[]>("lines", props.values);
	const initial = (Array.isArray(props.initial) ? props.initial : []).map(str);
	const labels = (Array.isArray(props.labels) ? props.labels : []).map(str);
	const cur = Array.isArray(field.value) && field.value.length ? field.value : initial;
	const [local, setLocal] = useDebouncedField<string[]>({ ...field, value: cur } as StateField<string[]>, 350);
	const rows = Math.max(local.length, labels.length);
	return (
		<div className="flex flex-col gap-1.5">
			{Array.from({ length: rows }, (_, i) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: rows are positional
				<div key={i} className="flex items-center gap-2">
					{labels[i] !== undefined && <span className="text-muted-foreground w-10 shrink-0 font-mono text-[11px] tabular-nums">{labels[i]}</span>}
					<Input
						containerClassName="flex-1"
						className="h-7 text-sm"
						value={local[i] ?? ""}
						placeholder={`Chapter ${i + 1}`}
						onChange={(e) => {
							const next = Array.from({ length: rows }, (_, k) => local[k] ?? "");
							next[i] = e.target.value;
							setLocal(next);
						}}
					/>
				</div>
			))}
		</div>
	);
}

export function SelectView({ props }: R) {
	const field = useStateField<string>("select", props.value);
	const options: string[] = Array.isArray(props.options) ? props.options : [];
	return (
		<label className="flex flex-col gap-1">
			{props.label && <span className="text-muted-foreground text-[11px]">{props.label}</span>}
			<select value={field.value ?? ""} onChange={(e) => field.setValue(e.target.value)} className="bg-background h-8 rounded-md border px-2 text-sm">
				{options.map((o) => (
					<option key={o}>{o}</option>
				))}
			</select>
		</label>
	);
}

type Item = { id?: unknown; label?: unknown; restored?: unknown };

export function ChipListView({ props }: R) {
	const field = useStateField<string[]>("chips", props.selected);
	const items: Item[] = Array.isArray(props.items) ? props.items : [];
	const sel = new Set(Array.isArray(field.value) ? field.value.map(String) : []);
	if (!items.length) return <p className="text-muted-foreground text-xs">Nothing here yet.</p>;
	return (
		<div className="flex flex-col gap-1.5">
			<div className="flex flex-wrap gap-1.5">
				{items.map((it, i) => {
					const id = String(it.id ?? i);
					const on = sel.has(id);
					return (
						<button
							key={id}
							type="button"
							aria-pressed={on}
							onClick={() => field.setValue(on ? [...sel].filter((x) => x !== id) : [...sel, id])}
							className={cn(
								"inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-[11px] tabular-nums transition-colors",
								on ? "text-muted-foreground border-dashed bg-transparent line-through" : "bg-destructive/10 border-destructive/30 text-foreground hover:bg-destructive/20",
							)}
							title={on ? "Restored. Tap to cut again" : "Cut. Tap to restore"}
						>
							<span aria-hidden>{on ? "↺" : "✂"}</span>
							{str(it.label) || id}
						</button>
					);
				})}
			</div>
			{props.hint && <span className="text-muted-foreground text-[11px]">{props.hint}</span>}
		</div>
	);
}

export function CardGridView({ props, renderNode }: R) {
	const dock = useDock();
	// the model picks a column count for a narrow panel; in the dock the cards fill its width instead
	const cols = dock && Number(props.columns) < 4 ? 0 : Number(props.columns);
	return (
		<div className="grid gap-3" style={{ gridTemplateColumns: cols > 0 ? `repeat(${cols}, minmax(0, 1fr))` : `repeat(auto-fill, minmax(${dock ? 210 : 170}px, 1fr))` }}>
			{renderNode(props.children)}
		</div>
	);
}

export function PickView({ props, renderNode }: R) {
	const field = useStateField<unknown>("pick", props.selected);
	const value = props.value == null ? "" : String(props.value);
	const cur = field.value;
	const isArr = Array.isArray(cur);
	const empty = cur == null || cur === "" || (isArr && !(cur as unknown[]).length);
	// multi-select ["all"]: every card is on until the first click, which turns it into the full list (fallback) minus one
	const all = isArr && (cur as unknown[]).map(String).includes("all");
	const on = isArr ? all || (cur as unknown[]).map(String).includes(value) : cur != null && String(cur) === value;
	const fallbackOn = !isArr && empty && props.fallback != null && String(props.fallback) === value;
	const toggle = () => {
		if (isArr) {
			const list = all ? (Array.isArray(props.fallback) ? props.fallback.map(String) : []) : (cur as unknown[]).map(String);
			field.setValue(on ? list.filter((x: string) => x !== value) : [...list, value]);
		} else field.setValue(value);
	};
	return (
		// biome-ignore lint/a11y/useSemanticElements: wraps arbitrary blocks, including players
		<div
			role="button"
			tabIndex={0}
			aria-pressed={on || fallbackOn}
			onClick={toggle}
			onKeyDown={(e) => {
				if (e.key === "Enter" || e.key === " ") {
					e.preventDefault();
					toggle();
				}
			}}
			className={cn(
				"relative cursor-pointer rounded-md outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-ring [&>div]:h-full",
				on || fallbackOn ? "ring-primary ring-2 ring-offset-2 ring-offset-background" : "hover:ring-border hover:ring-1",
			)}
		>
			{on || fallbackOn ? (
				<span className="bg-primary text-primary-foreground absolute -top-2 right-2 z-10 rounded-sm px-1.5 text-[10px] font-semibold">{isArr ? "✓ Clip" : "Selected"}</span>
			) : (
				isArr && <span className="bg-background text-muted-foreground absolute -top-2 right-2 z-10 rounded-sm border px-1.5 text-[10px] font-semibold">+ Make clip</span>
			)}
			{renderNode(props.children)}
		</div>
	);
}

export function SortableListView({ props, renderNode }: R) {
	const field = useStateField<string[]>("order", props.order);
	const kids: unknown[] = Array.isArray(props.children) ? props.children : [];
	const ids: string[] = (Array.isArray(props.ids) ? props.ids : []).map(String);
	const order = Array.isArray(field.value) && field.value.length ? field.value.filter((id) => ids.includes(id)) : [];
	const shown = [...order, ...ids.filter((id) => !order.includes(id))];
	const [drag, setDrag] = useState<string | null>(null);
	const [over, setOver] = useState<string | null>(null);
	// in the dock the shots run left to right like a storyboard; in a narrow panel they stack
	const across = !!useDock();
	const back = across ? ["ArrowLeft", "ArrowUp"] : ["ArrowUp"];
	const fwd = across ? ["ArrowRight", "ArrowDown"] : ["ArrowDown"];
	return (
		<ol className={across ? "flex gap-3 overflow-x-auto px-1 pt-1 pb-2" : "flex flex-col gap-2"}>
			{shown.map((id, pos) => {
				const idx = ids.indexOf(id);
				return (
					<li
						key={id}
						draggable
						onDragStart={(e) => {
							setDrag(id);
							e.dataTransfer.effectAllowed = "move";
						}}
						onDragOver={(e) => {
							e.preventDefault();
							setOver(id);
						}}
						onDragEnd={() => {
							setDrag(null);
							setOver(null);
						}}
						onDrop={(e) => {
							e.preventDefault();
							if (!drag || drag === id) return;
							const next = shown.filter((x) => x !== drag);
							next.splice(next.indexOf(id), 0, drag);
							field.setValue(next);
							setDrag(null);
							setOver(null);
						}}
						className={cn(
							"group relative flex gap-2 cutroom-land",
							across && "w-[250px] shrink-0 flex-col gap-1",
							drag === id && "opacity-40",
							over === id && drag !== id && (across ? "before:bg-primary before:absolute before:top-0 before:bottom-0 before:-left-2 before:w-0.5" : "before:bg-primary before:absolute before:-top-1.5 before:right-0 before:left-0 before:h-0.5"),
						)}
						// the landing animation runs once, when a shot's row mounts; staggered like the timeline landing
						style={{ animationDelay: `${pos * 380}ms` }}
					>
						<button
							type="button"
							className={cn(
								"text-muted-foreground focus-visible:ring-ring flex shrink-0 cursor-grab items-center rounded-sm text-xs outline-none select-none focus-visible:ring-1",
								across ? "h-5 w-fit gap-1.5 px-1" : "w-5 flex-col pt-3",
							)}
							aria-label={`Shot ${pos + 1}: drag, or press ${across ? "Left/Right" : "Up/Down"} to move`}
							onKeyDown={(e) => {
								if (!back.includes(e.key) && !fwd.includes(e.key)) return;
								e.preventDefault();
								const to = pos + (back.includes(e.key) ? -1 : 1);
								if (to < 0 || to >= shown.length) return;
								const next = [...shown];
								[next[pos], next[to]] = [next[to], next[pos]];
								field.setValue(next);
							}}
						>
							<span className="font-semibold tabular-nums">{pos + 1}</span>
							<span aria-hidden className="opacity-50 group-hover:opacity-100">⋮⋮</span>
						</button>
						<div className="min-w-0 flex-1">{renderNode(kids[idx])}</div>
					</li>
				);
			})}
		</ol>
	);
}

export function ProgressView({ props }: R) {
	const value = Number(props.value) || 0;
	const max = Number(props.max) || 1;
	const over = value > max + 0.5;
	return (
		<div className="flex flex-col gap-1">
			<div className="flex justify-between text-[11px]">
				<span className="text-muted-foreground">{str(props.label)}</span>
				<span className={cn("tabular-nums font-medium", over && "text-destructive")}>
					{value.toFixed(1)}s / {fmtNum(max)}s
				</span>
			</div>
			<div className="bg-accent h-2 overflow-hidden rounded-full">
				<div className={cn("h-full rounded-full transition-[width] duration-300", over ? "bg-destructive" : "bg-primary")} style={{ width: `${Math.min(100, (value / max) * 100)}%` }} />
			</div>
		</div>
	);
}

export function EmptyView({ props }: R) {
	return <p className="text-muted-foreground rounded-md border border-dashed p-4 text-center text-xs">{str(props.text)}</p>;
}

export function NoteView({ props }: R) {
	const text = str(props.text);
	if (!text) return null;
	return (
		<p
			className={cn(
				"rounded-md border px-3 py-2 text-xs",
				props.tone === "warn" ? "border-caution/30 bg-caution/10" : props.tone === "success" ? "border-constructive/30 bg-constructive/10" : "border-primary/25 bg-primary/5",
			)}
		>
			{text}
		</p>
	);
}
