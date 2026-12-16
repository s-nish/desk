/** A seasonal scene, made once per canvas size; it draws one frame for a time in seconds. */
export type Scene = (t: number) => void;

export type SceneFactory = (
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  variant: "full" | "strip",
  colors: { wave: string; spark: string; alpha: number },
) => Scene;

// 4×4 ordered (Bayer) dither thresholds, 0..1.
export const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
