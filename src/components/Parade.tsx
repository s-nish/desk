import { useEffect, useRef } from "react";
import { useDesk } from "../store";
import { resolvedTheme } from "../appearance";

/**
 * Seasonal flourishes on the chat composer's top edge, for the Christmas and New Year
 * themes: Santa's sleigh and reindeer ski along the input bar and lift off into the sky;
 * fireworks pop over it. A run plays now and then and whenever a message is sent
 * (the "desk-sent" event). Between runs nothing draws. Off with animations or reduced motion.
 */

const SEASONAL = new Set(["christmas", "new-year"]);
const H = 160; // canvas height above the composer
const PX = 3; // sprite pixel size

// Pixel sprites, facing right. "." is empty.
const DEER = [
  [
    "..........a..a..",
    "..........aaaa..",
    "...........aa...",
    "...........bbb..",
    "..........bbkbn.",
    "..........bbbb..",
    ".bbbbbbbbbbbb...",
    "wbbbbbbbbbbbb...",
    ".bbbbbbbbbbb....",
    "..d..d...d..d...",
    ".d....d.d....d.s",
    "sssssssssssssss.",
  ],
  [
    "..........a..a..",
    "..........aaaa..",
    "...........aa...",
    "...........bbb..",
    "..........bbkbn.",
    "..........bbbb..",
    ".bbbbbbbbbbbb...",
    "wbbbbbbbbbbbb...",
    ".bbbbbbbbbbb....",
    "...dd.....dd....",
    "...dd.....dd...s",
    "sssssssssssssss.",
  ],
];
const SLEIGH = [
  "......w.................",
  ".....rr.................",
  "....rrrr................",
  "...wwwwww...............",
  "....pkpp................",
  "..t.wwww................",
  ".tttwwwrr...............",
  ".tttrrrrrrrr............",
  "ggggggggggggggggggg...gg",
  "RRRRRRRRRRRRRRRRRRRg.gRg",
  ".RRRRRRRRRRRRRRRRRRRRRR.",
  "..RRRRRRRRRRRRRRRRRRRR..",
  "...k......k......k...k.s",
  "sssssssssssssssssssssss.",
];
const COLORS: Record<string, string> = {
  r: "#e8202f", w: "#ffffff", p: "#ffcfa8", k: "#191919", t: "#9a6532", g: "#ffcf3a",
  R: "#d0142c", s: "#d8e4ef", b: "#9a6339", d: "#5f3b1f", a: "#e6c08f", n: "#3a2414",
};
const FIREWORK = ["#ff3b5c", "#ffd23f", "#3bf0ff", "#7dff6a", "#ff8a3d", "#ff6fb5", "#ffffff"];

function sprite(ctx: CanvasRenderingContext2D, rows: string[], x: number, y: number, nose?: string) {
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    for (let c = 0; c < row.length; c++) {
      const ch = row[c];
      if (ch === ".") continue;
      ctx.fillStyle = ch === "n" && nose ? nose : COLORS[ch];
      ctx.fillRect(Math.round(x + c * PX), Math.round(y + r * PX), PX, PX);
    }
  }
}

/** A soft round glow, drawn once per color and reused. */
const glows = new Map<string, HTMLCanvasElement>();
function glow(color: string) {
  let g = glows.get(color);
  if (g) return g;
  g = document.createElement("canvas");
  g.width = g.height = 32;
  const c = g.getContext("2d")!;
  const grad = c.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, color);
  grad.addColorStop(0.25, color + "99");
  grad.addColorStop(1, color + "00");
  c.fillStyle = grad;
  c.fillRect(0, 0, 32, 32);
  glows.set(color, g);
  return g;
}

interface Particle { x: number; y: number; vx: number; vy: number; life: number; age: number; color: string; size: number; kind: number }

export function Parade({ chatId }: { chatId: string }) {
  const theme = useDesk((s) => s.preferences.theme);
  const animated = useDesk((s) => s.preferences.animatedBackground);
  const reduce = useDesk((s) => s.preferences.reduceMotion);
  const ref = useRef<HTMLCanvasElement>(null);
  const season = SEASONAL.has(resolvedTheme()) ? resolvedTheme() : null;
  const on = !!season && animated && !reduce;

  useEffect(() => {
    const canvas = ref.current;
    if (!on || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    if (media.matches) return;
    let raf = 0, timer = 0, start = 0, last = 0, running = false;
    let w = 0;
    const parts: Particle[] = [];
    const rockets: { x: number; y: number; ty: number; vy: number; color: string; at: number; fired: boolean }[] = [];

    const size = () => {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      w = canvas.clientWidth;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const burst = (x: number, y: number, big: boolean) => {
      const a = FIREWORK[Math.floor(Math.random() * FIREWORK.length)];
      const b = FIREWORK[Math.floor(Math.random() * FIREWORK.length)];
      const n = big ? 64 : 44;
      const speed = big ? 130 : 95;
      for (let i = 0; i < n; i++) {
        const ang = (i / n) * Math.PI * 2 + Math.random() * 0.2;
        const v = speed * (0.55 + Math.random() * 0.45);
        parts.push({ x, y, vx: Math.cos(ang) * v, vy: Math.sin(ang) * v, life: 1.1 + Math.random() * 0.9, age: 0, color: i % 3 ? a : b, size: 2, kind: 0 });
      }
      // A white flash at the heart of it.
      parts.push({ x, y, vx: 0, vy: 0, life: 0.25, age: 0, color: "#ffffff", size: 10, kind: 2 });
    };

    const volley = (count: number) => {
      const now = performance.now() / 1000 - start;
      for (let i = 0; i < count; i++) {
        rockets.push({ x: w * (0.12 + Math.random() * 0.76), y: H - 4, ty: 45 + Math.random() * 55, vy: -(190 + Math.random() * 60), color: FIREWORK[Math.floor(Math.random() * FIREWORK.length)], at: now + i * 0.32 + Math.random() * 0.15, fired: false });
      }
    };

    // Christmas: one crossing of the sleigh, from off the left edge, lifting off near the right.
    const team = 4, gapDeer = 52, sleighW = SLEIGH[0].length * PX;
    const teamW = sleighW + 26 + team * gapDeer;
    const crossing = 7.5;
    let runKind: "santa" | "fireworks" = season === "christmas" ? "santa" : "fireworks";

    const drawSanta = (t: number, dt: number) => {
      const p = t / crossing;
      if (p > 1) return false;
      const ground = H - 4 - SLEIGH.length * PX + PX; // sleigh's top, skis on the border
      const lead = -teamW + p * (w + teamW + 120); // the team's right edge
      const lift = (x: number) => { const u = (x - w * 0.68) / (w * 0.32); return u > 0 ? u * u * 95 : 0; };
      const frame = Math.floor(t / 0.16) % 2;
      // Reins: a gold line from the sleigh to the lead reindeer.
      const sx = lead - teamW;
      const sy = ground - lift(sx + sleighW) + Math.sin(t * 9) * 0.8;
      ctx.fillStyle = "#ffcf3a";
      const reinFrom = sx + 11 * PX, reinTo = lead - 4;
      for (let x = reinFrom; x < reinTo; x += 3) {
        const y = sy + 7 * PX - lift(x) + lift(sx + sleighW) - 2 + Math.sin(x * 0.05 + t * 6) * 1.2;
        ctx.fillRect(Math.round(x), Math.round(y), 2, 1);
      }
      // Reindeer, the lead one with a glowing red nose.
      for (let i = 0; i < team; i++) {
        const dx = sx + sleighW + 26 + i * gapDeer;
        const bob = Math.abs(Math.sin(t * 10 + i * 0.9)) * -2.5;
        const dy = H - 4 - DEER[0].length * PX + PX - lift(dx + 16) + bob;
        const rudolph = i === team - 1;
        if (rudolph) {
          ctx.globalCompositeOperation = "lighter";
          ctx.globalAlpha = 0.55 + 0.45 * Math.sin(t * 7);
          ctx.drawImage(glow("#ff2a2a"), dx + 14 * PX - 16, dy + 4 * PX - 18, 36, 36);
          ctx.globalAlpha = 1;
          ctx.globalCompositeOperation = "source-over";
        }
        sprite(ctx, DEER[(frame + i) % 2], dx, dy, rudolph ? "#ff3030" : undefined);
        // Snow kicked up behind the skis while on the ground.
        if (lift(dx) < 2 && Math.random() < 0.9) parts.push({ x: dx + 2, y: H - 6, vx: -40 - Math.random() * 60, vy: -30 - Math.random() * 50, life: 0.6 + Math.random() * 0.4, age: 0, color: "#ffffff", size: 2, kind: 1 });
      }
      sprite(ctx, SLEIGH, sx, sy);
      if (lift(sx) < 2) for (let k = 0; k < 2; k++) parts.push({ x: sx + 4, y: H - 6, vx: -50 - Math.random() * 70, vy: -25 - Math.random() * 60, life: 0.7 + Math.random() * 0.5, age: 0, color: "#ffffff", size: 2, kind: 1 });
      // Magic: gold glints trailing the sleigh, more once it's flying.
      const flying = lift(sx + sleighW) > 4;
      for (let k = 0; k < (flying ? 4 : 1); k++) parts.push({ x: sx + Math.random() * 10, y: sy + 16 + Math.random() * 10, vx: -20 - Math.random() * 30, vy: (Math.random() - 0.5) * 20, life: 0.8 + Math.random() * 0.6, age: 0, color: Math.random() < 0.7 ? "#ffd23f" : "#ffffff", size: 2, kind: 3 });
      void dt;
      return true;
    };

    const frame = (time: number) => {
      raf = requestAnimationFrame(frame);
      if (document.hidden) return;
      const dt = Math.min(0.05, (time - (last || time)) / 1000);
      if (time - last < 1000 / 40) return;
      last = time;
      const t = time / 1000 - start;
      ctx.clearRect(0, 0, w, H);
      let alive = false;
      if (runKind === "santa") alive = drawSanta(t, dt);
      // Rockets climb, then burst.
      for (const r of rockets) {
        if (r.fired || t < r.at) { if (!r.fired) alive = true; continue; }
        alive = true;
        r.y += r.vy * dt;
        r.vy += 60 * dt;
        ctx.fillStyle = r.color;
        ctx.fillRect(Math.round(r.x), Math.round(r.y), 2, 4);
        parts.push({ x: r.x + 1, y: r.y + 4, vx: (Math.random() - 0.5) * 10, vy: 20, life: 0.35, age: 0, color: "#ffd9a0", size: 1, kind: 1 });
        if (r.y <= r.ty) { r.fired = true; burst(r.x, r.y, Math.random() < 0.5); }
      }
      // Particles: drift, fall and fade, glowing where they're bright.
      ctx.globalCompositeOperation = "lighter";
      for (let i = parts.length - 1; i >= 0; i--) {
        const q = parts[i];
        q.age += dt;
        if (q.age >= q.life) { parts.splice(i, 1); continue; }
        alive = true;
        const drag = q.kind === 0 ? 0.92 : 0.97;
        q.vx *= drag ** (dt * 60);
        q.vy = q.vy * drag ** (dt * 60) + (q.kind === 0 ? 70 : q.kind === 1 ? 160 : 10) * dt;
        q.x += q.vx * dt;
        q.y += q.vy * dt;
        const f = 1 - q.age / q.life;
        if (q.kind === 2) {
          ctx.globalAlpha = f * 0.55;
          ctx.drawImage(glow(q.color), q.x - 16, q.y - 16, 32, 32);
          continue;
        }
        if (q.kind === 0 || q.kind === 3) {
          ctx.globalAlpha = f * 0.45;
          ctx.drawImage(glow(q.color), q.x - 6, q.y - 6, 12, 12);
        }
        // Crackle: sparks flicker as they die.
        ctx.globalAlpha = q.kind === 0 && f < 0.4 && Math.random() < 0.4 ? 0 : Math.min(1, f * 1.4);
        ctx.fillStyle = q.color;
        ctx.fillRect(Math.round(q.x), Math.round(q.y), q.size, q.size);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      if (!alive) stop();
    };

    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
      running = false;
      rockets.length = 0;
      ctx.clearRect(0, 0, w, H);
      schedule();
    };

    const play = (big: boolean) => {
      clearTimeout(timer);
      size();
      if (running && runKind === "santa") return; // let a crossing finish
      start = performance.now() / 1000;
      last = 0;
      runKind = season === "christmas" ? "santa" : "fireworks";
      if (runKind === "fireworks") { rockets.length = 0; volley(big ? 6 : 1 + Math.floor(Math.random() * 3)); }
      running = true;
      if (!raf) raf = requestAnimationFrame(frame);
    };

    // Now and then on its own: soon after opening, then every half minute or so.
    const schedule = (first = false) => {
      clearTimeout(timer);
      // Fireworks keep going in small volleys; Santa comes by every half minute or so.
      const wait = season === "new-year" ? 1500 + Math.random() * 3500 : 20000 + Math.random() * 15000;
      timer = window.setTimeout(() => play(false), first ? 1800 : wait);
    };

    const sent = (e: Event) => { if ((e as CustomEvent<string>).detail === chatId) play(true); };
    window.addEventListener("desk-sent", sent);
    const resize = new ResizeObserver(size);
    resize.observe(canvas);
    schedule(true);
    return () => { cancelAnimationFrame(raf); clearTimeout(timer); window.removeEventListener("desk-sent", sent); resize.disconnect(); };
  }, [on, season, chatId, theme]);

  if (!on) return null;
  return <canvas ref={ref} className="composer-parade" aria-hidden="true" />;
}
