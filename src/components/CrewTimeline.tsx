import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronLeft, ChevronRight, Minus, Plus } from "lucide-react";
import { TOOL_LABEL, useDesk } from "../store";
import { openCrew, peekMember, setTimelineOpen, type Crew } from "../crew";
import { crewRuns, fallbackLog, span, squeeze, type MemberState, type TlBar, type TlRun } from "../crewCore";
import { petFor } from "../crewPets";
import { PetIcon } from "./CrewPet";
import { ToolLogo } from "./ToolLogo";

// A waterfall of one run: the lead's turns on top, each crew member on its own row below,
// time running left to right. One run per message from the user, so a long session never
// turns into one endless strip.

const ROW = 26;
const AXIS = 22;
/** Readable at the least; a run longer than fits scrolls. */
const MIN_PX_PER_S = 0.4;
/** A short run doesn't stretch into giant bars. */
const MAX_PX_PER_S = 24;
const ZOOMS = [0.25, 0.5, 1, 2, 4, 8];
const TICKS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200].map((s) => s * 1000);

const STATE_WORD: Record<MemberState, string> = { queued: "Queued", starting: "Starting", running: "Working", waiting: "Needs you", done: "Done", failed: "Failed", stopped: "Stopped", interrupted: "Interrupted" };

const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const tickLabel = (ms: number) => {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60), r = s % 60;
  if (m < 60) return r ? `${m}m${r}s` : `${m}m`;
  return `${Math.floor(m / 60)}h${m % 60 ? `${m % 60}m` : ""}`;
};

const reduced = () => useDesk.getState().preferences.reduceMotion || matchMedia("(prefers-reduced-motion: reduce)").matches;

interface Hover { x: number; y: number; title: string; lines: string[] }

export function CrewTimeline({ crew }: { crew: Crew }) {
  const open = !crew.timelineClosed;
  const log = useMemo(() => (crew.log?.length ? crew.log : fallbackLog(crew.members)), [crew.log, crew.members]);
  const [now, setNow] = useState(Date.now);
  const runs = useMemo(() => crewRuns(log, now), [log, now]);
  const [picked, setPicked] = useState<number | null>(null);
  const at = picked == null || picked >= runs.length ? runs.length - 1 : picked;
  const run = runs[at];
  const live = !!run?.live;
  // Live runs move every second, but only while you can see them.
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => { if (!document.hidden) setNow(Date.now()); }, 1000);
    return () => clearInterval(t);
  }, [live]);
  useEffect(() => { if (!live) setNow(Date.now()); }, [log, live]);

  if (!runs.length) return null;
  const working = crew.members.filter((m) => m.state === "running" || m.state === "starting").length;
  const waiting = crew.members.filter((m) => m.state === "waiting").length;
  const summary = [working ? `${working} working` : "", waiting ? `${waiting} need${waiting === 1 ? "s" : ""} you` : "", run ? span(run.last - run.start) : ""].filter(Boolean).join(" · ");

  return (
    <div className={"crew-tl" + (open ? " is-open" : "")}>
      <div className="crew-tl-head">
        <button className="crew-tl-toggle" aria-expanded={open} onClick={() => setTimelineOpen(crew.leadId, !open)}>
          <ChevronDown size={12} className="crew-tl-chevron" />
          <span>Timeline</span>
          {live && <i className="crew-tl-live" aria-label="Live" />}
          <small>{summary}</small>
        </button>
        {open && runs.length > 1 && (
          <span className="crew-tl-runs">
            <button className="icon-btn" aria-label="Previous run" disabled={at === 0} onClick={() => setPicked(at - 1)}><ChevronLeft size={13} /></button>
            <small>Run {at + 1}/{runs.length}</small>
            <button className="icon-btn" aria-label="Next run" disabled={at === runs.length - 1} onClick={() => setPicked(at + 1 === runs.length - 1 ? null : at + 1)}><ChevronRight size={13} /></button>
          </span>
        )}
      </div>
      {open && run && <RunView key={at} crew={crew} run={run} now={now} />}
    </div>
  );
}

function RunView({ crew, run, now }: { crew: Crew; run: TlRun; now: number }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [zoom, setZoom] = useState(2); // 1×
  const [hover, setHover] = useState<Hover | null>(null);
  const follow = useRef(run.live);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const end = run.live ? now : run.last;
  const scale = useMemo(() => {
    const spans: [number, number][] = [...run.lead, ...run.lanes.flatMap((l) => l.bars)].map((b) => [b.start, b.end ?? now]);
    for (const m of run.marks) spans.push([m.t, m.t]);
    return squeeze(spans, run.start, end);
  }, [run, now, end]);

  const fit = width > 0 ? (width - 16) / (scale.total / 1000) : MIN_PX_PER_S;
  const base = Math.min(MAX_PX_PER_S, Math.max(MIN_PX_PER_S, fit));
  const pxs = base * ZOOMS[zoom];
  const px = (t: number) => 8 + (scale.x(t) / 1000) * pxs;
  const contentW = Math.max(width, px(end) + 24);

  // Stay at the live edge unless you scrolled back.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && follow.current) el.scrollLeft = el.scrollWidth;
  }, [contentW]);
  const onScroll = () => {
    const el = scroller.current!;
    follow.current = el.scrollLeft + el.clientWidth >= el.scrollWidth - 12;
    setHover(null);
  };
  const [behind, setBehind] = useState(false);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const check = () => setBehind(run.live && el.scrollLeft + el.clientWidth < el.scrollWidth - 12);
    check();
    el.addEventListener("scroll", check);
    return () => el.removeEventListener("scroll", check);
  }, [run.live, contentW]);

  // Real-time ticks, only on stretches that aren't squeezed.
  const ticks = useMemo(() => {
    const iv = TICKS.find((ms) => (ms / 1000) * pxs >= 64) ?? TICKS[TICKS.length - 1];
    const out: { x: number; label: string }[] = [];
    for (const p of scale.pieces) {
      if (p.k !== 1) continue;
      for (let t = Math.ceil((p.t0 - run.start) / iv) * iv; run.start + t <= p.t1; t += iv) {
        const x = px(run.start + t);
        if (!out.length || x - out[out.length - 1].x >= 40) out.push({ x, label: tickLabel(t) });
      }
    }
    return out;
  }, [scale, pxs, run.start]);

  const rows = [{ name: "", tool: null as Crew["leadTool"] | null }, ...run.lanes.map((l) => ({ name: l.name, tool: crew.members.find((m) => m.name === l.name)?.tool ?? null }))];
  const rowY = (i: number) => AXIS + i * ROW + ROW / 2;
  const laneIndex = new Map(run.lanes.map((l, i) => [l.name, i + 1]));
  const pet = petFor(crew.icon, crew.id ?? crew.leadId);

  const show = (e: React.MouseEvent, name: string, b: TlBar) => {
    const m = crew.members.find((x) => x.name === name);
    const state = b.end == null ? b.segs[b.segs.length - 1]?.state : b.outcome;
    const waited = b.segs.filter((s) => s.state === "waiting").reduce((n, s) => n + ((s.end ?? now) - s.start), 0);
    const lines = [
      `${clock(b.start)} → ${b.end == null ? "now" : b.after ? "next run" : clock(b.end)} · ${span((b.end ?? now) - b.start)}`,
      ...(name ? [`${m ? `${TOOL_LABEL[m.tool]}${m.model ? ` · ${m.model}` : ""}${m.effort ? ` · ${m.effort}` : ""}` : ""}`, state ? STATE_WORD[state] + (waited > 1000 ? ` · waited on you ${span(waited)}` : "") : ""] : [b.end == null ? "Thinking" : "Turn finished"]),
      ...(b.before ? ["Started in an earlier run"] : []),
      ...(m?.task ? [m.task.split("\n")[0].slice(0, 140)] : []),
    ].filter(Boolean);
    setHover({ x: e.clientX, y: e.clientY, title: name || "Lead", lines });
  };

  const bar = (name: string, b: TlBar, i: number, row: number) => {
    const left = px(b.start);
    const w = Math.max(4, px(b.end ?? now) - left);
    const state = b.end == null ? b.segs[b.segs.length - 1]?.state : b.outcome;
    const cls = ["crew-tl-bar", name ? "is-member" : "is-lead", b.end == null ? "is-live" : "is-" + (b.outcome ?? "done"), b.before ? "is-before" : "", b.after ? "is-after" : "", state === "waiting" ? "is-asking" : "", reduced() ? "" : "can-move"].filter(Boolean).join(" ");
    const label = span((b.end ?? now) - b.start);
    return (
      <button
        key={`${name}-${i}`}
        className={cls}
        style={{ left, width: w, top: AXIS + row * ROW + 5 }}
        aria-label={`${name || "Lead"}: ${state ? STATE_WORD[state] : ""}, ${label}`}
        onMouseMove={(e) => show(e, name, b)}
        onMouseLeave={() => setHover(null)}
        onClick={() => (name ? peekMember(crew.leadId, name) : openCrew(crew.leadId))}
      >
        {b.segs.map((s, k) => {
          const sl = px(s.start) - left, sw = Math.max(1, px(s.end ?? now) - px(s.start));
          return <i key={k} className={"crew-tl-seg is-" + s.state} style={{ left: sl, width: sw }} />;
        })}
        {w > 38 && <span className="crew-tl-dur">{label}</span>}
      </button>
    );
  };

  return (
    <div className="crew-tl-run">
      {run.text && <p className="crew-tl-ask" title={run.text}><span>You</span><q>{run.text}</q><time title={new Date(run.start).toLocaleString()}>{new Date(run.start).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</time></p>}
      <div className="crew-tl-frame" style={{ height: AXIS + rows.length * ROW + 6 }}>
        <div className="crew-tl-labels">
          <div className="crew-tl-zoom" style={{ height: AXIS }}>
            <button className="icon-btn" aria-label="Zoom out" disabled={zoom === 0} onClick={() => setZoom((z) => z - 1)}><Minus size={11} /></button>
            <button className="icon-btn" aria-label="Zoom in" disabled={zoom === ZOOMS.length - 1} onClick={() => setZoom((z) => z + 1)}><Plus size={11} /></button>
          </div>
          {rows.map((r) => (
            <div key={r.name || "lead"} className={"crew-tl-label" + (r.name ? "" : " is-lead")} style={{ height: ROW }} title={r.name ? `${r.name}${r.tool ? ` · ${TOOL_LABEL[r.tool]}` : ""}` : `Lead · ${TOOL_LABEL[crew.leadTool]}`}>
              {r.name ? r.tool && <ToolLogo tool={r.tool} size={12} /> : <PetIcon pet={pet} size={14} />}
              <span>{r.name || "Lead"}</span>
            </div>
          ))}
        </div>
        <div
          ref={scroller}
          className="crew-tl-scroll"
          onScroll={onScroll}
          onWheel={(e) => {
            if (!e.metaKey && !e.ctrlKey) return;
            e.preventDefault();
            setZoom((z) => Math.max(0, Math.min(ZOOMS.length - 1, z + (e.deltaY < 0 ? 1 : -1))));
          }}
        >
          <div className="crew-tl-canvas" style={{ width: contentW }}>
            <div className="crew-tl-axis" style={{ height: AXIS }}>
              {ticks.map((t) => <span key={t.x} className="crew-tl-tick" style={{ left: t.x }}>{t.label}</span>)}
            </div>
            {ticks.map((t) => <i key={t.x} className="crew-tl-grid" style={{ left: t.x, top: AXIS }} />)}
            {rows.map((r, i) => <i key={r.name || "lead"} className={"crew-tl-row" + (i % 2 ? " is-odd" : "")} style={{ top: AXIS + i * ROW, height: ROW }} />)}
            {scale.breaks.map((b) => (
              <span key={b.at} className="crew-tl-break" style={{ left: 8 + (b.at / 1000) * pxs, width: (6 * pxs), top: 0 }} title={`Nothing happened for ${span(b.ms)}`}>
                <small>{span(b.ms)}</small>
              </span>
            ))}
            {/* Follow-ups the lead sent. */}
            {run.marks.filter((m) => m.k === "send").flatMap((m) => m.names.filter((n) => laneIndex.has(n)).map((n) => (
              <i key={`m${m.t}${n}`} className="crew-tl-send" style={{ left: px(m.t), top: rowY(laneIndex.get(n)!) }} title={`The lead sent ${n} a follow-up at ${clock(m.t)}`} />
            )))}
            {run.lead.map((b, i) => bar("", b, i, 0))}
            {run.lanes.map((l) => l.bars.map((b, i) => bar(l.name, b, i, laneIndex.get(l.name)!)))}
            {run.live && <i className="crew-tl-now" style={{ left: px(now), top: AXIS - 4 }} />}
          </div>
        </div>
        {behind && (
          <button className="crew-tl-jump" onClick={() => { const el = scroller.current; if (el) { follow.current = true; el.scrollTo({ left: el.scrollWidth, behavior: reduced() ? "auto" : "smooth" }); } }}>
            Now <ChevronRight size={11} />
          </button>
        )}
      </div>
      {hover && createPortal(
        <div className="crew-tl-card" style={{ left: Math.min(hover.x + 12, innerWidth - 260), top: Math.min(hover.y + 14, innerHeight - 120) }} role="tooltip">
          <strong>{hover.title}</strong>
          {hover.lines.map((l, i) => <span key={i} className={i === 0 ? "is-time" : undefined}>{l}</span>)}
        </div>,
        document.body,
      )}
    </div>
  );
}
