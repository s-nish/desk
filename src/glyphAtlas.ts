import type { Terminal } from "@xterm/xterm";
import type { WebglAddon } from "@xterm/addon-webgl";

interface Internals {
  _renderer?: {
    _charAtlas?: unknown;
    _glyphRenderer?: { value?: { setAtlas?: (atlas: unknown) => void } };
  };
}

/** Works around garbled letters in @xterm/addon-webgl 0.19 (xterm.js #5883, fixed in 0.20).
 *  Terminals share images of drawn letters. When those fill up, four are merged into one,
 *  which can reuse a version number the renderer has already seen, so it keeps drawing from
 *  the old image. After a merge, this makes it load every image again and redraw.
 *  It relies on private fields and does nothing if they change. Remove it with 0.20. */
export function reloadGlyphsAfterMerge(term: Terminal, webgl: WebglAddon) {
  let queued = false;
  // Only merges remove images, four at a time, and possibly while drawing: wait until that's done.
  webgl.onRemoveTextureAtlasCanvas(() => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      const renderer = (webgl as unknown as Internals)._renderer;
      const glyphs = renderer?._glyphRenderer?.value;
      if (!renderer?._charAtlas || typeof glyphs?.setAtlas !== "function") return;
      glyphs.setAtlas(renderer._charAtlas);
      term.refresh(0, term.rows - 1);
    });
  });
}
