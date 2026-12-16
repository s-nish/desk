import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useDesk } from "../store";

export interface EffortStep { id: string; label: string }

const CELL = 3, GAP = 1, PITCH = CELL + GAP;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

function reducedMotion() {
  return useDesk.getState().preferences.reduceMotion || matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** The theme's accent, read at draw time so a theme change shows on the next frame. */
function accent(el: Element) {
  const s = getComputedStyle(el);
  return (s.getPropertyValue("--ui-accent") || s.getPropertyValue("--accent")).trim() || "#3b82f6";
}

/** A dithered pixel fill up to `width`: solid at the left, thinning toward the thumb, with a slow wave rolling through it. */
function usePixelFill(canvas: React.RefObject<HTMLCanvasElement | null>, width: number, disco: boolean, ultra = false) {
  const target = useRef(width);
  target.current = width;
  const party = useRef(disco);
  party.current = disco;
  const hyper = useRef(ultra);
  hyper.current = ultra;
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    let shown = target.current, raf = 0, last = 0;
    const still = reducedMotion();
    const draw = (now: number) => {
      raf = still ? 0 : requestAnimationFrame(draw);
      if (!still && now - last < 1000 / 30) return;
      last = now;
      shown = still ? target.current : shown + (target.current - shown) * 0.22;
      const dpr = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      // Ultra: the disco, faster and packed solid to the thumb.
      const color = accent(c), t = still ? 0 : (now / 1000) * (hyper.current ? 1.9 : 1), disco = party.current;
      if (disco) {
        // Max: disco. Every pixel its own colour, the rainbow sliding along.
        const g = ctx.createLinearGradient(0, 0, Math.max(1, shown), 0);
        for (let k = 0; k <= 6; k++) g.addColorStop(k / 6, `hsl(${(k * 60 + t * 90) % 360} 90% 55%)`);
        ctx.fillStyle = g;
      } else ctx.fillStyle = color;
      ctx.globalAlpha = disco ? 0.35 : 0.28;
      ctx.fillRect(0, 0, shown, h);
      const cols = Math.ceil(shown / PITCH), rows = Math.floor((h + GAP) / PITCH);
      const y0 = (h - (rows * PITCH - GAP)) / 2;
      for (let col = 0; col < cols; col++) {
        const along = cols > 1 ? col / (cols - 1) : 1;
        // Dense at the left, thinning toward the thumb, breathing with a wave that travels right.
        const level = (hyper.current ? 1.25 - along * 0.35 : 1.05 - along * 0.75) + 0.16 * Math.sin(t * 2.4 - col * 0.32);
        for (let row = 0; row < rows; row++) {
          const b = BAYER[(row % 4) * 4 + (col % 4)];
          if (b > (disco ? level + 0.2 * Math.sin(t * 6 + col * 1.3 + row * 2.1) : level)) continue;
          if (disco) ctx.fillStyle = `hsl(${(col * 9 + row * 37 + t * 160) % 360} 95% ${58 + 12 * Math.sin(t * 5 + col + row)}%)`;
          const glint = 0.5 + 0.5 * Math.sin(t * 3.1 + col * 0.9 + row * 1.7);
          ctx.globalAlpha = 0.55 + 0.45 * glint * (1 - b);
          ctx.fillRect(col * PITCH, y0 + row * PITCH, CELL, CELL);
        }
      }
      ctx.globalAlpha = 1;
    };
    raf = requestAnimationFrame(draw);
    const onHide = () => { if (document.hidden) cancelAnimationFrame(raf); else if (!still) raf = requestAnimationFrame(draw); };
    document.addEventListener("visibilitychange", onHide);
    return () => { cancelAnimationFrame(raf); document.removeEventListener("visibilitychange", onHide); };
  }, [canvas]);
}

const TRACK_PAD = 3, THUMB = 22;

function EffortSlider({ steps, value, onChange }: { steps: EffortStep[]; value: number; onChange(i: number): void }) {
  const track = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const [drag, setDrag] = useState<number | null>(null);
  const at = drag ?? value;
  useLayoutEffect(() => {
    const el = track.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const span = Math.max(0, width - TRACK_PAD * 2 - THUMB);
  const xOf = (i: number) => TRACK_PAD + (steps.length > 1 ? (span * i) / (steps.length - 1) : 0);
  const ultra = steps[at]?.id === "ultra";
  const disco = steps[at]?.id === "max" || ultra;
  usePixelFill(canvas, width ? xOf(at) + THUMB / 2 : 0, disco, ultra);
  const indexAt = (clientX: number) => {
    const r = track.current!.getBoundingClientRect();
    const f = (clientX - r.left - TRACK_PAD - THUMB / 2) / Math.max(1, span);
    return Math.max(0, Math.min(steps.length - 1, Math.round(f * (steps.length - 1))));
  };
  return (
    <div
      ref={track}
      className={"effort-track" + (disco ? " is-disco" : "") + (ultra ? " is-ultra" : "")}
      role="slider"
      tabIndex={0}
      aria-label="Effort"
      aria-valuemin={0}
      aria-valuemax={steps.length - 1}
      aria-valuenow={at}
      aria-valuetext={steps[at]?.label}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDrag(indexAt(e.clientX)); }}
      onPointerMove={(e) => { if (drag !== null) setDrag(indexAt(e.clientX)); }}
      onPointerUp={(e) => { if (drag === null) return; const i = indexAt(e.clientX); setDrag(null); onChange(i); }}
      onPointerCancel={() => setDrag(null)}
      onKeyDown={(e) => {
        const next = e.key === "ArrowRight" || e.key === "ArrowUp" ? value + 1 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? value - 1 : e.key === "Home" ? 0 : e.key === "End" ? steps.length - 1 : null;
        if (next === null) return;
        e.preventDefault();
        onChange(Math.max(0, Math.min(steps.length - 1, next)));
      }}
    >
      <canvas ref={canvas} className="effort-pixels" aria-hidden="true" />
      {steps.map((s, i) => i > at && <i key={s.id || "auto"} className="effort-tick" style={{ left: xOf(i) + THUMB / 2 }} />)}
      <span className={"effort-thumb" + (drag !== null ? " is-dragging" : "")} style={{ transform: `translateX(${xOf(at)}px)` }} />
    </div>
  );
}

export interface ModelChoice { id: string; label: string; description?: string }

/** Model and effort together: the model list, then effort as a pixel slider. A popover above the chip that opened it. */
export function ModelEffortPopover({ anchor, models, model, onModel, steps, value, onChange, onClose }: {
  anchor: Element; models: ModelChoice[]; model: string; onModel(id: string): void;
  steps: EffortStep[]; value: string; onChange(id: string): void; onClose(): void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const index = Math.max(0, steps.findIndex((s) => s.id === value));
  useLayoutEffect(() => {
    const r = anchor.getBoundingClientRect(), el = ref.current!;
    const w = el.offsetWidth, h = el.offsetHeight;
    const left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w));
    const top = r.top - h - 8 >= 8 ? r.top - h - 8 : r.bottom + 8;
    setPos({ left, top });
  }, [anchor, models.length, steps.length]);
  useEffect(() => {
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node) && !anchor.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    addEventListener("pointerdown", down, true);
    addEventListener("keydown", key, true);
    return () => { removeEventListener("pointerdown", down, true); removeEventListener("keydown", key, true); };
  }, [anchor, onClose]);
  useEffect(() => { ref.current?.querySelector<HTMLElement>(".effort-track, .me-model.is-on, .me-model")?.focus(); }, []);
  return createPortal(
    <div ref={ref} className="effort-pop" role="dialog" aria-label="Model and effort" style={pos ? { left: pos.left, top: pos.top } : { visibility: "hidden" }}>
      {models.length > 0 && <>
        <div className="effort-head"><span>Model</span></div>
        <div className="me-models" role="radiogroup" aria-label="Model">
          {models.map((m) => (
            <button key={m.id || "default"} type="button" role="radio" aria-checked={m.id === model} className={"me-model" + (m.id === model ? " is-on" : "")} title={m.description} onClick={() => onModel(m.id)}>
              <span className="me-radio" aria-hidden="true" /><span className="me-model-text"><span>{m.label}</span>{m.description && <small>{m.description}</small>}</span>
            </button>
          ))}
        </div>
      </>}
      {steps.length > 1 && <>
        <div className={"effort-head" + (models.length ? " is-split" : "")}><span>Effort</span><b className={steps[index]?.id === "ultra" ? "is-disco is-ultra" : steps[index]?.id === "max" ? "is-disco" : undefined}>{steps[index]?.label}</b></div>
        <EffortSlider steps={steps} value={index} onChange={(i) => onChange(steps[i].id)} />
      </>}
    </div>,
    document.body,
  );
}

/** The chip's small meter: one pixel per effort level, lit up to the chosen one. Rainbow at Max. */
export function EffortBars({ steps, value }: { steps: EffortStep[]; value: string }) {
  const levels = steps.filter((s) => s.id);
  const at = levels.findIndex((s) => s.id === value);
  if (!levels.length) return null;
  return (
    <span className={"effort-bars" + (value === "max" || value === "ultra" ? " is-disco" : "") + (value === "ultra" ? " is-ultra" : "") + (at < 0 ? " is-default" : "")} aria-hidden="true">
      {levels.map((s, i) => <i key={s.id} className={i <= at ? "on" : undefined} style={{ height: 5 + Math.round((7 * i) / Math.max(1, levels.length - 1)) }} />)}
    </span>
  );
}
