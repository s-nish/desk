import { useEffect, useRef } from "react";
import { useDesk } from "../store";
import { resolvedTheme } from "../appearance";

/**
 * Christmas: a light snowfall over the whole window. Small, soft flakes in three
 * depths that drift and sway; sparse enough that text stays easy to read. Clicks pass
 * through. Off with animations or reduced motion, and paused while the window is hidden.
 */
export function Snowfall() {
  const theme = useDesk((s) => s.preferences.theme);
  const animated = useDesk((s) => s.preferences.animatedBackground);
  const reduce = useDesk((s) => s.preferences.reduceMotion);
  const ref = useRef<HTMLCanvasElement>(null);
  const on = resolvedTheme() === "christmas" && animated && !reduce;

  useEffect(() => {
    const canvas = ref.current;
    if (!on || !canvas || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let raf = 0, last = 0, w = 0, h = 0;
    let flakes = new Float32Array(0); // x, y, size, speed, phase per flake

    const size = () => {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      w = innerWidth; h = innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.min(260, Math.round((w * h) / 7000));
      flakes = new Float32Array(n * 5);
      for (let i = 0; i < n; i++) {
        const depth = Math.random();
        flakes.set([Math.random() * w, Math.random() * h, depth < 0.55 ? 1.5 : depth < 0.88 ? 2.5 : 3.5, 14 + depth * 46, Math.random() * 6.28], i * 5);
      }
    };

    const frame = (time: number) => {
      raf = requestAnimationFrame(frame);
      if (document.hidden || time - last < 1000 / 30) return;
      const dt = Math.min(0.1, (time - (last || time)) / 1000);
      last = time;
      const t = time / 1000;
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = "#f2f8ff";
      for (let i = 0; i < flakes.length; i += 5) {
        const s = flakes[i + 2];
        flakes[i + 1] += flakes[i + 3] * dt;
        if (flakes[i + 1] > h + 4) { flakes[i + 1] = -4; flakes[i] = Math.random() * w; }
        const x = flakes[i] + Math.sin(t * 0.7 + flakes[i + 4]) * (6 + s * 3);
        ctx.globalAlpha = s < 2 ? 0.35 : s < 3 ? 0.5 : 0.7;
        ctx.fillRect(Math.round(x), Math.round(flakes[i + 1]), Math.round(s), Math.round(s));
      }
      ctx.globalAlpha = 1;
    };

    size();
    addEventListener("resize", size);
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); removeEventListener("resize", size); };
  }, [on, theme]);

  if (!on) return null;
  return <canvas ref={ref} className="snowfall" aria-hidden="true" />;
}
