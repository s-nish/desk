// Letters stay right when the terminal's drawn-letter images are merged (src/glyphAtlas.ts).
// Needs the dev server. Runs without the workaround too: if that stops garbling (say, after
// an xterm upgrade), this fails, and the workaround can go.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';

const url = process.env.DESK_TEST_URL || 'http://localhost:1420';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });

/** Fills the shared images with colored letters from both terminals, checking each one's unchanged heading after every merge. */
async function garbled(withFix) {
  const page = await browser.newPage({ viewport: { width: 1300, height: 620 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const box = (id) => `<div id=${id} style="width:640px;height:600px;flex:none"></div>`;
  await page.route('**/glyph-test', (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><body style="margin:0;background:#000;display:flex;gap:10px">${box('a')}${box('b')}` }));
  await page.goto(`${url}/glyph-test`);
  await page.addStyleTag({ path: 'node_modules/@xterm/xterm/css/xterm.css' });
  await page.evaluate(async (withFix) => {
    const { Terminal } = await import('/node_modules/@xterm/xterm/lib/xterm.mjs');
    const { WebglAddon } = await import('/node_modules/@xterm/addon-webgl/lib/addon-webgl.mjs');
    const { reloadGlyphsAfterMerge } = await import('/src/glyphAtlas.ts');
    window.terms = {};
    window.merges = 0;
    for (const id of ['a', 'b']) {
      const term = new Terminal({ fontFamily: 'Menlo, monospace', fontSize: 13, lineHeight: 1.4, cols: 78, rows: 26, allowProposedApi: true, minimumContrastRatio: 7 });
      term.open(document.getElementById(id));
      const webgl = new WebglAddon();
      term.loadAddon(webgl);
      if (withFix) reloadGlyphsAfterMerge(term, webgl);
      if (id === 'a') webgl.onRemoveTextureAtlasCanvas(() => window.merges++);
      window.terms[id] = term;
      await new Promise((f) => term.write('\x1b[?25lThe quick brown fox jumps over the lazy dog 0123456789\r\n\x1b[32mgreen words\x1b[0m and \x1b[1mbold text\x1b[0m', f));
    }
    await new Promise((f) => setTimeout(f, 1500));
  }, withFix);
  const heading = (x) => page.screenshot({ clip: { x, y: 0, width: 630, height: 40 } });
  const spots = [0, 650];
  const right = [await heading(0), await heading(650)];
  let seen = 0, checks = 0, bad = 0;
  for (let n = 0; n < 160; n++) {
    const merges = await page.evaluate(async (n) => {
      let s = '';
      for (let row = 5; row <= 24; row++) {
        s += `\x1b[${row};1H`;
        for (let c = 0; c < 76; c++) {
          const k = n * 1520 + (row - 5) * 76 + c;
          s += `\x1b[38;2;${120 + (k * 7) % 136};${120 + (k >> 4) % 136};${120 + (k >> 9) % 136}m${String.fromCharCode(33 + k % 93)}`;
        }
      }
      await new Promise((f) => window.terms[n % 2 ? 'b' : 'a'].write(`${s}\x1b[0m`, f));
      await new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f)));
      return window.merges;
    }, n);
    if (merges === seen) continue;
    seen = merges;
    for (const [i, x] of spots.entries()) { checks++; if (!(await heading(x)).equals(right[i])) bad++; }
  }
  assert.deepEqual(errors, []);
  await page.close();
  return { checks, bad };
}

try {
  const before = await garbled(false), after = await garbled(true);
  assert.ok(before.checks > 10, 'the images were merged');
  assert.ok(before.bad > 0, 'xterm no longer garbles by itself: remove src/glyphAtlas.ts');
  assert.ok(after.checks > 10);
  assert.equal(after.bad, 0, 'headings stay right after every merge');
  console.log(`glyphs: all checks passed (${before.bad} of ${before.checks} garbled without the workaround, ${after.bad} of ${after.checks} with it)`);
} finally {
  await browser.close();
}
