import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { ArrowLeft, ExternalLink, House, LoaderCircle, RotateCw, X } from "lucide-react";
import { useDesk } from "../store";
import { errorText, ipc } from "../ipc";

const HOME = "https://x.com/home";
/** Overlays drawn over the sidebar: the native page would cover them, so it steps aside. */
const OVERLAYS = ".modal-backdrop, .menu, .toast, .side-panel";

/** X's mark. */
export function XMark({ size = 13 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z" /></svg>;
}

export function toggleXFeed() {
  const s = useDesk.getState();
  s.setLayout({ xFeedOpen: !s.layout.xFeedOpen });
}

/** The X feed, a column on the right: x.com in its own native page, so signing in
 *  works as it does in Safari and stays signed in. Links in posts open in the default browser. */
export function XFeed() {
  const host = useRef<HTMLDivElement>(null);
  const [created, setCreated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Create the page once the placeholder has a place.
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    ipc.browserOpen(HOME, r.left, r.top, r.width, r.height, "x").then(() => setCreated(true), (e) => setError(errorText(e)));
    return () => { void ipc.browserClose("x").catch(() => {}); };
  }, []);

  useEffect(() => {
    const un = listen<{ url: string; loading: boolean }>("xfeed-state", (e) => setLoading(e.payload.loading));
    return () => { void un.then((f) => f()); };
  }, []);

  // The page follows the placeholder, and hides while anything is drawn over it.
  useLayoutEffect(() => {
    if (!created) return;
    let frame = 0;
    let last = "";
    const sync = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const el = host.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        const covered = Array.from(document.querySelectorAll(OVERLAYS)).some((o) => {
          const b = o.getBoundingClientRect();
          return b.right > r.left && b.left < r.right && b.bottom > r.top && b.top < r.bottom;
        });
        const visible = !covered && r.width > 0 && r.height > 0;
        const key = `${r.left},${r.top},${r.width},${r.height},${visible}`;
        if (key === last) return;
        last = key;
        void ipc.browserBounds(r.left, r.top, r.width, r.height, visible, "x").catch(() => {});
      });
    };
    sync();
    const sizes = new ResizeObserver(sync);
    if (host.current) sizes.observe(host.current);
    document.querySelectorAll(".app > .body > *").forEach((el) => sizes.observe(el));
    const overlays = new MutationObserver(sync);
    for (const el of document.querySelectorAll(".app, .toasts, body")) overlays.observe(el, { childList: true });
    // Columns opening and closing beside the feed move it.
    const columns = new MutationObserver(() => { document.querySelectorAll(".app > .body > *").forEach((el) => sizes.observe(el)); sync(); });
    const body = document.querySelector(".app > .body");
    if (body) columns.observe(body, { childList: true });
    window.addEventListener("resize", sync);
    return () => { cancelAnimationFrame(frame); sizes.disconnect(); overlays.disconnect(); columns.disconnect(); window.removeEventListener("resize", sync); };
  }, [created]);

  const go = (url: string) => {
    const r = host.current?.getBoundingClientRect();
    if (r) void ipc.browserOpen(url, r.left, r.top, r.width, r.height, "x").catch((e) => setError(errorText(e)));
  };

  return (
    <section className="x-feed" aria-label="X feed">
      <header className="x-feed-head">
        <span className="x-feed-title"><XMark size={12} />Feed{loading && <LoaderCircle size={12} className="is-spinning" />}</span>
        <span className="x-feed-gap" />
        <button className="icon-btn" aria-label="Back" title="Back" onClick={() => void ipc.browserCommand("back", "x")}><ArrowLeft size={13} /></button>
        <button className="icon-btn" aria-label="Home timeline" title="Home timeline" onClick={() => go(HOME)}><House size={13} /></button>
        <button className="icon-btn" aria-label="Reload" title="Reload" onClick={() => void ipc.browserCommand("reload", "x")}><RotateCw size={13} /></button>
        <button className="icon-btn" aria-label="Open X in your browser" title="Open X in your browser" onClick={() => void ipc.openExternal(HOME)}><ExternalLink size={13} /></button>
        <button className="icon-btn" aria-label="Close the X feed" title="Close the X feed" onClick={toggleXFeed}><X size={13} /></button>
      </header>
      <div ref={host} className="x-feed-page">
        {error ? <p className="x-feed-note">{error}</p> : <p className="x-feed-note">Loading X… Sign in here if it asks; you stay signed in.</p>}
      </div>
    </section>
  );
}
