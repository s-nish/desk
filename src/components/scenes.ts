/**
 * Seasonal backdrops for the Ambient canvas, designed with Codex:
 * Christmas (lights, snow, pines, the last train home) and New Year (fireworks over a
 * midnight harbor, with a twelve-tick clock burst). Each scene is a pure function of
 * time over seeds made once per canvas size, so a still frame looks finished. Fades use
 * globalAlpha over a handful of fixed colors.
 */
import type { SceneFactory } from "./scenes/grid";

type Variant = "full" | "strip";
interface SceneColors { a: string; b: string; c: string; d: string; snow: string; light: boolean }
interface SceneState { w: number; h: number; seeds: Float32Array }
type Draw = (ctx: CanvasRenderingContext2D, s: SceneState, t: number, variant: Variant, colors: SceneColors) => void;

/** A stable pseudo-random number in 0..1 for an integer. */
function rnd(n: number) {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35) >>> 0; h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function makeState(w: number, h: number): SceneState {
  const seeds = new Float32Array(4096);
  for (let i = 0; i < seeds.length; i++) seeds[i] = rnd(i + 17);
  return { w, h, seeds };
}

const snap = (v: number, step: number) => Math.round(v / step) * step;

/** A soft round glow in an "r, g, b" color, drawn once and reused. */
const glows = new Map<string, HTMLCanvasElement>();
function glow(rgb: string) {
  let g = glows.get(rgb);
  if (g) return g;
  g = document.createElement("canvas");
  g.width = g.height = 32;
  const c = g.getContext("2d")!;
  const grad = c.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, `rgba(${rgb}, 1)`);
  grad.addColorStop(0.3, `rgba(${rgb}, .45)`);
  grad.addColorStop(1, `rgba(${rgb}, 0)`);
  c.fillStyle = grad;
  c.fillRect(0, 0, 32, 32);
  glows.set(rgb, g);
  return g;
}

// ───────────────────────────── Christmas ─────────────────────────────

/** Bulb colors, by --scene-a..d: red, gold, green, warm white. */
function bulbs(colors: SceneColors) { return [colors.a, colors.b, colors.c, colors.d]; }

/** A sagging wire of lights across the top, each bulb twinkling on its own beat. */
function lights(ctx: CanvasRenderingContext2D, s: SceneState, t: number, variant: Variant, colors: SceneColors) {
  const { w } = s;
  const strip = variant === "strip";
  const spans = strip ? Math.max(1, Math.round(w / 140)) : Math.max(2, Math.round(w / 360));
  const span = w / spans;
  const top = strip ? 3 : 8;
  const sag = strip ? 7 : Math.min(46, span * 0.12);
  const px = strip ? 2 : 3;
  const gap = strip ? 18 : 30;
  const palette = bulbs(colors);
  // The wire: a dotted catenary, faint.
  ctx.fillStyle = `rgb(${colors.light ? "60, 50, 40" : "200, 190, 170"})`;
  ctx.globalAlpha = colors.light ? 0.35 : 0.28;
  for (let x = 0; x < w; x += px) {
    const u = (x % span) / span;
    const y = top + sag * 4 * u * (1 - u);
    ctx.fillRect(x, snap(y, 1), px - 1, 1);
  }
  let n = 0;
  for (let x = gap / 2; x < w; x += gap, n++) {
    const u = (x % span) / span;
    const y = top + sag * 4 * u * (1 - u) + px;
    const color = palette[n % palette.length];
    // Each bulb has its own slow beat; now and then a chase runs down the string.
    const beat = 0.55 + 0.45 * Math.sin(t * (0.9 + s.seeds[n % 512] * 1.4) + s.seeds[(n + 99) % 512] * 6.28);
    const chase = Math.max(0, Math.cos((x / w) * 6.28 * 2 - t * 2.2)) ** 8;
    const on = Math.min(1, beat * 0.85 + chase * 0.6);
    ctx.fillStyle = `rgb(${color})`;
    // The bulb's light: a soft glow added onto the night.
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = (strip ? 0.45 : 0.7) * on;
    const gs = strip ? 12 : 26;
    ctx.drawImage(glow(color), x + px / 2 - gs / 2, y + px - gs / 2, gs, gs);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 0.25 + 0.75 * on;
    ctx.fillRect(snap(x, 1), snap(y, 1), px, px * 2 - 1);
    // A tiny cap.
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = `rgb(${colors.light ? "60, 50, 40" : "150, 140, 120"})`;
    ctx.fillRect(snap(x, 1), snap(y, 1) - 2, px, 1);
  }
  ctx.globalAlpha = 1;
}

/** Falling snow in three depths, near flakes bigger, faster and swaying more. */
function snowfall(ctx: CanvasRenderingContext2D, s: SceneState, t: number, variant: Variant, colors: SceneColors) {
  const { w, h, seeds } = s;
  const strip = variant === "strip";
  const area = w * h;
  const layers = strip ? [[1, 6, 0.35], [2, 10, 0.55]] : [[2, 14, 0.35], [3, 24, 0.55], [4, 38, 0.8]];
  ctx.fillStyle = `rgb(${colors.snow})`;
  let i = 0;
  for (const [size, speed, alpha] of layers) {
    const count = Math.min(380, Math.round(area / (strip ? 900 : size === 4 ? 26000 : size === 3 ? 12000 : 7000)));
    for (let k = 0; k < count; k++, i += 4) {
      const x0 = seeds[i % 4096] * w, y0 = seeds[(i + 1) % 4096] * (h + 40);
      const sway = (6 + seeds[(i + 2) % 4096] * 14) * (size / 3);
      const fall = speed * (0.75 + seeds[(i + 3) % 4096] * 0.5);
      const y = ((y0 + fall * t) % (h + 40)) - 20;
      const x = (x0 + Math.sin(t * 0.6 + seeds[(i + 2) % 4096] * 6.28) * sway + w) % w;
      // Calmer over the middle of Home, where the greeting sits.
      const mid = strip ? 1 : 0.2 + 0.8 * Math.min(1, Math.abs(x / w - 0.5) * 2.2 + Math.max(0, y / h - 0.62) * 2.5);
      ctx.globalAlpha = alpha * mid * (colors.light ? 0.75 : 1);
      ctx.fillRect(snap(x, 1), snap(y, 1), size, size);
    }
  }
  ctx.globalAlpha = 1;
}

/** Pines rising out of the snow toward the edges. */
function pines(ctx: CanvasRenderingContext2D, s: SceneState, t: number, variant: Variant, colors: SceneColors) {
  const { w, h } = s;
  const strip = variant === "strip";
  const cell = strip ? 3 : 5, step = cell + (strip ? 1 : 2);
  const groundTop = h - (strip ? 6 : Math.min(60, h * 0.08));
  // Pines: three stacked pixel tiers, tallest at the far edges, none in the middle.
  if (!strip) {
    const trees = Math.max(4, Math.round(w / 120));
    for (let k = 0; k < trees; k++) {
      const u = (k + 0.5) / trees;
      const edge = Math.abs(u - 0.5) * 2;
      if (edge < 0.5) continue;
      const cx = snap(u * w + (rnd(k + 400) - 0.5) * 30, step);
      const tier = 3 + Math.round(edge * 2 + rnd(k + 500) * 2); // rows per tier
      const base = groundTop + step * 2;
      let y = base - step * (tier * 3 + 1);
      // The star, gently pulsing, with a dithered cross of light.
      ctx.fillStyle = `rgb(${colors.b})`;
      const glow = 0.6 + 0.4 * Math.sin(t * 1.3 + k * 1.7);
      ctx.globalAlpha = 0.9 * glow;
      ctx.fillRect(cx, y - step, cell, cell);
      ctx.globalAlpha = 0.3 * glow;
      ctx.fillRect(cx - step, y - step, cell, cell); ctx.fillRect(cx + step, y - step, cell, cell); ctx.fillRect(cx, y - step * 2, cell, cell);
      for (let tr = 0; tr < 3; tr++) {
        for (let j = 0; j < tier; j++, y += step) {
          const half = j + tr;
          for (let c = -half; c <= half; c++) {
            const last = j === tier - 1;
            // Snow lies along the bottom row of each tier; a few baubles hang inside.
            const snowy = last && (Math.abs(c) >= half - 1 || rnd(k * 71 + tr * 13 + c) < 0.35);
            const bauble = !last && Math.abs(c) < half && rnd(k * 997 + tr * 101 + j * 7 + c) < 0.035;
            if (bauble) {
              ctx.fillStyle = `rgb(${rnd(k + c + j) < 0.5 ? colors.a : colors.b})`;
              ctx.globalAlpha = 0.55 + 0.35 * Math.sin(t * 2 + c + j);
            } else if (snowy) {
              ctx.fillStyle = `rgb(${colors.snow})`;
              ctx.globalAlpha = colors.light ? 0.55 : 0.6;
            } else {
              ctx.fillStyle = `rgb(${colors.c})`;
              ctx.globalAlpha = (colors.light ? 0.3 : 0.42) * (0.75 + 0.25 * ((c + j) & 1));
            }
            ctx.fillRect(cx + c * step, y, cell, cell);
          }
        }
      }
      // The trunk.
      ctx.fillStyle = `rgb(${colors.light ? "90, 60, 40" : "120, 85, 60"})`;
      ctx.globalAlpha = 0.5;
      ctx.fillRect(cx, y, cell, cell);
    }
  }
  ctx.globalAlpha = 1;
}

/** The last train home: a little engine and lit carriages crossing behind the drift
 *  every minute or so, a puff of steam trailing. Easy to miss; nice to catch. */
function train(ctx: CanvasRenderingContext2D, s: SceneState, t: number, variant: Variant, colors: SceneColors) {
  if (variant === "strip") return;
  const { w, h } = s;
  const cell = 5, step = 7;
  const groundTop = h - Math.min(60, h * 0.08);
  const cars = 4, carLen = 7; // in cells
  const len = (cars * (carLen + 1) + 6) * step;
  const lap = (w + len) / 34 + 25; // seconds per crossing, with a pause between
  const x0 = snap(((t % lap) * 34) - len, step);
  if (x0 > w) return;
  // Rides just above the drift's crest; the snow hides the wheels.
  const rail = snap(groundTop - 4, step);
  const car = "92, 30, 38", engine = "30, 74, 58";
  // Carriages, then the engine leading on the right.
  for (let k = 0; k < cars; k++) {
    const cx = x0 + k * (carLen + 1) * step;
    ctx.fillStyle = `rgb(${car})`;
    ctx.globalAlpha = 0.9;
    ctx.fillRect(cx, rail - step * 3, carLen * step - 2, step * 3 - 2);
    // A dusting of snow on the roof.
    ctx.fillStyle = `rgb(${colors.snow})`;
    ctx.globalAlpha = 0.45;
    ctx.fillRect(cx, rail - step * 3 - 2, carLen * step - 2, 2);
    // Lit windows, each with a soft spill of light below.
    ctx.fillStyle = `rgb(${colors.b})`;
    for (let wnd = 1; wnd < carLen - 1; wnd += 2) {
      const on = rnd(k * 31 + wnd) < 0.85;
      if (!on) continue;
      ctx.globalAlpha = 0.85;
      ctx.fillRect(cx + wnd * step, rail - step * 2 - 1, cell, cell - 1);
      ctx.globalAlpha = 0.12;
      ctx.fillRect(cx + wnd * step - 2, rail - step + 1, cell + 4, step);
    }
  }
  const ex = x0 + cars * (carLen + 1) * step;
  ctx.fillStyle = `rgb(${engine})`;
  ctx.globalAlpha = 0.95;
  ctx.fillRect(ex, rail - step * 3, step * 5 - 2, step * 3 - 2);
  ctx.fillRect(ex + step, rail - step * 4, step - 2, step); // chimney
  ctx.fillRect(ex + step * 3, rail - step * 4, step * 2 - 2, step); // cab
  // The headlamp, and its beam on the snow ahead.
  ctx.fillStyle = `rgb(${colors.d})`;
  ctx.globalAlpha = 0.95;
  ctx.fillRect(ex + step * 5 - 2, rail - step * 2, 3, 3);
  for (let k = 1; k < 7; k++) {
    ctx.globalAlpha = 0.1 * (1 - k / 7);
    ctx.fillRect(ex + step * 5 + k * step, rail - step * 2 - k, step, 2 + k * 2);
  }
  // Steam: puffs that rise, spread and fade behind the chimney.
  ctx.fillStyle = `rgb(${colors.snow})`;
  for (let k = 0; k < 7; k++) {
    const age = ((t * 1.4 + k / 7) % 1);
    const px = ex + step - age * 90, py = rail - step * 5 - age * 34;
    ctx.globalAlpha = 0.3 * (1 - age);
    const r = 2 + Math.round(age * 3);
    ctx.fillRect(snap(px, 3), snap(py, 3), r * 2, r * 2);
  }
  ctx.globalAlpha = 1;
}

/** The drift: rolling hills of snow, brightest on the crest, stippled below. */
function bank(ctx: CanvasRenderingContext2D, s: SceneState, t: number, variant: Variant, colors: SceneColors) {
  const { w, h } = s;
  const strip = variant === "strip";
  const cell = strip ? 3 : 5, step = cell + (strip ? 1 : 2);
  const cols = Math.ceil(w / step);
  const groundTop = h - (strip ? 6 : Math.min(60, h * 0.08));
  ctx.fillStyle = `rgb(${colors.snow})`;
  for (let c = 0; c < cols; c++) {
    const x = c * step;
    const hill = (strip ? 2 : 9) * Math.sin(c * 0.09 + 1.2) + (strip ? 1 : 4) * Math.sin(c * 0.23 + 0.4) + (strip ? 0 : 6) * Math.sin(c * 0.051);
    const top = snap(groundTop - hill, step);
    for (let y = top, r = 0; y < h; y += step, r++) {
      const d = r === 0 ? 1 : Math.max(0.04, 0.55 - r * 0.09);
      const keep = r === 0 || rnd(c * 977 + r * 31) < d + 0.1;
      if (!keep) continue;
      ctx.globalAlpha = (colors.light ? 0.4 : 0.42) * d + (r === 0 ? 0.15 * Math.max(0, Math.sin(t * 0.8 + c * 0.3)) ** 12 : 0);
      ctx.fillRect(x, y, cell, cell);
    }
  }
  ctx.globalAlpha = 1;
}

const christmas: Draw = (ctx, s, t, variant, colors) => {
  pines(ctx, s, t, variant, colors);
  train(ctx, s, t, variant, colors);
  bank(ctx, s, t, variant, colors);
  snowfall(ctx, s, t, variant, colors);
  lights(ctx, s, t, variant, colors);
};

// ───────────────────────────── New Year ─────────────────────────────

const PERIOD = 0.8; // seconds between launches
/** Where the harbor's water starts, as a share of the height. */
const WATER = 0.9;
const LIFE = 3.4; // a launch's whole life: rise, burst, fall

/** A pixel skyline along the bottom, its windows lit one by one. */
function skyline(ctx: CanvasRenderingContext2D, s: SceneState, t: number, variant: Variant, colors: SceneColors) {
  if (variant === "strip") return;
  const { w, h } = s;
  const cell = 4, step = 6;
  let x = 0, k = 0;
  while (x < w) {
    const bw = step * (3 + Math.floor(rnd(k + 900) * 5));
    const u = (x + bw / 2) / w;
    const edge = Math.abs(u - 0.5) * 2;
    const bh = snap((20 + rnd(k + 950) * 70) * (0.35 + edge * 0.9), step);
    const shore = snap(h * WATER, step);
    const top = shore - bh;
    ctx.fillStyle = `rgb(${colors.light ? "30, 30, 50" : "120, 140, 190"})`;
    ctx.globalAlpha = colors.light ? 0.12 : 0.13;
    ctx.fillRect(x, top, bw - 2, bh);
    // Its reflection: a darker, broken copy that wobbles in the water.
    ctx.globalAlpha = colors.light ? 0.05 : 0.06;
    for (let ry = shore + 2; ry < Math.min(h, shore + bh * 0.6); ry += 3) ctx.fillRect(x + Math.round(Math.sin(ry * 0.7 + t * 1.3) * 2), ry, bw - 2, 2);
    // Windows: a few lit, slowly changing.
    ctx.fillStyle = `rgb(${colors.a})`;
    for (let wy = top + step; wy < shore - step; wy += step) {
      for (let wx = x + 3; wx < x + bw - step; wx += step) {
        const id = k * 4099 + wy * 13 + wx;
        const lit = rnd(id + Math.floor(t / 7 + rnd(id) * 7)) < 0.16;
        if (!lit) continue;
        ctx.globalAlpha = colors.light ? 0.35 : 0.45;
        ctx.fillRect(wx, wy, cell - 2, cell - 2);
      }
    }
    x += bw; k++;
  }
  // The waterline: a faint shimmering edge across the harbor.
  const shore = snap(h * WATER, step);
  ctx.fillStyle = `rgb(${colors.c})`;
  for (let wx = 0; wx < w; wx += step) {
    ctx.globalAlpha = 0.05 + 0.08 * Math.max(0, Math.sin(wx * 0.05 + t * 0.9)) ** 3;
    ctx.fillRect(wx, shore, step - 2, 1);
  }
  ctx.globalAlpha = 1;
}

/** Fireworks: rockets climb from the edges and burst into peonies, rings and gold willows. */
function fireworks(ctx: CanvasRenderingContext2D, s: SceneState, t: number, variant: Variant, colors: SceneColors) {
  const { w, h } = s;
  const strip = variant === "strip";
  const palette = [colors.a, colors.b, colors.c, colors.d, "125, 255, 106", "255, 70, 95", "255, 150, 60"];
  const px = strip ? 2 : 3;
  ctx.globalCompositeOperation = "lighter";
  // The last night of the year (and the first morning) gets a fuller sky.
  const now = new Date();
  const eve = (now.getMonth() === 11 && now.getDate() === 31) || (now.getMonth() === 0 && now.getDate() === 1);
  const period = PERIOD * (eve ? 0.6 : 1) * (strip ? 1.6 : 1);
  const first = Math.floor((t - LIFE) / period);
  for (let i = Math.max(0, first); i <= Math.floor(t / period); i++) {
    const age = t - i * period;
    if (age < 0 || age > LIFE) continue;
    const r1 = rnd(i * 7 + 1), r2 = rnd(i * 7 + 2), r3 = rnd(i * 7 + 3), r4 = rnd(i * 7 + 4);
    // Home's content sits top left: bursts go up the right side, or low under the content.
    const right = r1 < 0.7;
    const side = right ? 0.72 + (r1 / 0.7) * 0.25 : 0.12 + ((r1 - 0.7) / 0.3) * 0.5;
    const bx = snap((strip ? r1 : side) * w, px);
    const by = strip ? h * (0.3 + r2 * 0.35) : h * (right ? 0.12 + r2 * 0.4 : 0.74 + r2 * 0.06);
    const rise = strip ? 0.35 : 0.95;
    const color = palette[Math.floor(r3 * palette.length)];
    // Peony, ring, gold willow, and the clock: an ice-blue ring with twelve gold ticks.
    const kind = strip ? (r4 < 0.5 ? 0 : 3) : r4 < 0.32 ? 0 : r4 < 0.52 ? 1 : r4 < 0.76 ? 2 : 3;
    if (age < rise) {
      // The rocket: a bright head and a short fading tail.
      const p = age / rise, ease = 1 - (1 - p) ** 2;
      const y = h - (h - by) * ease;
      ctx.fillStyle = `rgb(${colors.b})`;
      for (let k = 0; k < 4; k++) {
        ctx.globalAlpha = 0.8 - k * 0.2;
        ctx.fillRect(bx + (k % 2 ? 0 : 0), snap(y + k * px * 2, px), px - 1, px - 1);
      }
      continue;
    }
    const a = age - rise;
    const life = LIFE - rise;
    // Full brightness, then a fade over the last stretch (willows linger longer).
    const fade = Math.max(0, Math.min(1, (life - a) / (life * (kind === 2 ? 0.6 : 0.45))));
    const n = strip ? (kind === 3 ? 12 : 16) : kind === 1 ? 56 : kind === 3 ? 48 : 72;
    // Low bursts, under Home's content, stay small.
    const speed = (strip ? 34 : right ? 170 + r2 * 90 : 110) * (kind === 1 || kind === 3 ? 1.1 : 1);
    const drag = 1.35, grav = (strip ? 10 : kind === 2 ? 58 : 26);
    ctx.fillStyle = `rgb(${colors.d})`;
    // The flash at the moment of the burst.
    if (a < 0.5 && !strip) {
      // A dithered bloom that opens and fades with the burst.
      const rad = 10 + a * 90, bloom = 0.22 * (1 - a / 0.5);
      for (let k = 0; k < 40; k++) {
        const ang = k * 2.39996, d = Math.sqrt((k + 0.5) / 40) * rad;
        ctx.globalAlpha = bloom * 1.6 * (1 - d / rad * 0.6);
        ctx.fillRect(snap(bx + Math.cos(ang) * d, px), snap(by + Math.sin(ang) * d, px), px - 1, px - 1);
      }
    }
    const core = palette[(Math.floor(r3 * palette.length) + 2) % palette.length];
    for (let k = 0; k < n; k++) {
      const inner = kind === 0 && !strip && k % 3 === 0;
      const tick = kind === 3 && k % (n / 12) === 0;
      ctx.fillStyle = `rgb(${tick ? colors.a : kind === 3 ? colors.c : inner ? core : kind === 2 ? colors.b : color})`;
      // The clock stands upright: its first tick points at twelve.
      const ang = kind === 3 ? (k / n) * 6.283 - 1.5708 : (k / n) * 6.283 + r3 * 6.283;
      const v = speed * (inner ? 0.45 : kind === 1 || kind === 3 ? 1 : 0.6 + 0.4 * rnd(i * 131 + k));
      if (tick) {
        // A tick: a short gold dash along its ray, the clock's twelve hours.
        const at = a, dist = (v * (1 - Math.exp(-drag * at))) / drag, drop = 0.5 * (grav * 0.4) * at * at;
        for (let d = 0; d < (strip ? 2 : 5); d++) {
          ctx.globalAlpha = fade * (1 - d * 0.14);
          ctx.fillRect(snap(bx + Math.cos(ang) * (dist - d * px), px), snap(by + Math.sin(ang) * (dist - d * px) + drop, px), px, px);
        }
        continue;
      }
      // Positions over time, with drag and gravity, and two trail samples behind.
      for (let tr = 0; tr < (kind === 2 ? 4 : 3); tr++) {
        const at = Math.max(0, a - tr * (kind === 2 ? 0.09 : 0.05));
        const dist = (v * (1 - Math.exp(-drag * at))) / drag;
        const x = bx + Math.cos(ang) * dist;
        const y = by + Math.sin(ang) * dist + 0.5 * grav * at * at;
        // Glitter: some sparks blink near the end.
        const glint = a > life * 0.5 && rnd(i * 977 + k * 13 + Math.floor(t * 12)) < 0.35 ? 0 : 1;
        ctx.globalAlpha = fade * glint * (tr === 0 ? 1 : 0.45 / tr) * (colors.light ? 0.75 : 0.95);
        if (ctx.globalAlpha > 0.02) ctx.fillRect(snap(x, px), snap(y, px), px - (tr ? 1 : 0), px - (tr ? 1 : 0));
        if (tr === 0 && !strip && glint && k % 2 === 0) {
          ctx.globalAlpha = fade * 0.35;
          ctx.drawImage(glow(inner ? core : kind === 2 ? colors.b : color), x - 7, y - 7, 14, 14);
        }
      }
    }
    if (strip) continue;
    // Its light on the water: broken bands that widen toward the viewer.
    const shore = h * WATER;
    ctx.fillStyle = `rgb(${kind === 2 || kind === 3 ? colors.a : color})`;
    for (let j = 0, y = shore + 3; y < h; j++, y += 3) {
      const width = 6 + j * 5, shift = Math.sin(j * 1.7 + t * 2.1) * (2 + j);
      ctx.globalAlpha = fade * 0.22 * (1 - j * 0.08);
      if (ctx.globalAlpha <= 0.02) break;
      for (let seg = -width; seg < width; seg += 6) {
        if (rnd(i * 53 + j * 7 + seg + Math.floor(t * 6)) < 0.4) continue;
        ctx.fillRect(snap(bx + seg + shift, 1), y, 4, 1);
      }
    }
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
}

/** Slow gold and silver confetti, flipping as it falls. */
function confetti(ctx: CanvasRenderingContext2D, s: SceneState, t: number, variant: Variant, colors: SceneColors) {
  const { w, h, seeds } = s;
  const strip = variant === "strip";
  const count = Math.min(140, Math.round((w * h) / (strip ? 1600 : 14000)));
  for (let k = 0; k < count; k++) {
    const i = (k * 5 + 2000) % 4096;
    const x0 = seeds[i] * w, y0 = seeds[i + 1] * (h + 30);
    const fall = (strip ? 5 : 16) * (0.6 + seeds[i + 2] * 0.8);
    const y = ((y0 + fall * t) % (h + 30)) - 15;
    const x = (x0 + Math.sin(t * 0.9 + seeds[i + 3] * 6.28) * 10 + w) % w;
    const flip = Math.sin(t * (2 + seeds[i + 4] * 3) + k) > 0;
    const mid = strip ? 1 : 0.3 + 0.7 * Math.min(1, Math.abs(x / w - 0.5) * 2.4);
    ctx.fillStyle = `rgb(${seeds[i + 4] < 0.65 ? colors.b : colors.d})`;
    ctx.globalAlpha = (colors.light ? 0.5 : 0.55) * mid;
    if (flip) ctx.fillRect(snap(x, 1), snap(y, 1), 3, 1); else ctx.fillRect(snap(x, 1), snap(y, 1), 1, 3);
  }
  ctx.globalAlpha = 1;
}

const newYear: Draw = (ctx, s, t, variant, colors) => {
  skyline(ctx, s, t, variant, colors);
  fireworks(ctx, s, t, variant, colors);
  confetti(ctx, s, t, variant, colors);
};

// The palettes behind each scene, tuned to the themes' tokens.
const CHRISTMAS: SceneColors = { a: "255, 60, 75", b: "255, 205, 90", c: "64, 190, 112", d: "255, 244, 220", snow: "240, 248, 255", light: false };
const NEW_YEAR: SceneColors = { a: "255, 200, 61", b: "255, 236, 170", c: "59, 240, 255", d: "255, 95, 160", snow: "246, 247, 255", light: false };

const factory = (draw: Draw, colors: SceneColors): SceneFactory => (ctx, w, h, variant) => {
  const state = makeState(w, h);
  return (t) => draw(ctx, state, t, variant, colors);
};

export const SCENES: Readonly<Partial<Record<string, SceneFactory>>> = {
  snow: factory(christmas, CHRISTMAS),
  fireworks: factory(newYear, NEW_YEAR),
};
