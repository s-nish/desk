// Keeps each terminal tab's saved conversation in step with the one its agent is
// really in. /resume, /clear and /new switch conversations inside a running agent;
// without this, reopening the tab would start the wrong one, or a new one.
// How the ids are found: src-tauri/src/live.rs.

import { ipc } from "./ipc";
import { useDesk } from "./store";
import type { TerminalTab } from "./types";

const EVERY_MS = 5000;

const find = (id: string) => useDesk.getState().tabs.find((t): t is TerminalTab => t.id === id && t.type === "terminal");

/** Has Codex end its terminal title with its conversation's id, after what it shows anyway. */
export const CODEX_TITLE_ARGS = ["-c", 'tui.terminal_title=["activity","project-name","thread-id"]'];
/** The id as Codex shows it: cut short, so only its start. */
const CODEX_ID = / \| ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{1,12})(?:\.\.\.|…)?$/;
/** The start of the id of the conversation each Codex tab is in. */
const shown = new Map<string, string>();

/** Notes the conversation in a Codex tab's title, and returns the title without it. */
export function readCodexTitle(tabId: string, title: string) {
  const id = CODEX_ID.exec(title);
  if (!id || find(tabId)?.tool !== "codex") return title;
  shown.set(tabId, id[1]);
  return title.slice(0, id.index);
}

/** Brings a tab up to date before its agent starts again, and forgets what the last one showed. */
export async function settleCodex(tab: TerminalTab) {
  await follow(tab).catch(() => {});
  shown.delete(tab.id);
}

/** Forgets the last conversation, for a tab that's starting a new one. */
export const forgetCodex = (tabId: string) => shown.delete(tabId);

async function follow(tab: TerminalTab) {
  if (tab.tool === "claude" && tab.launch) {
    const id = await ipc.claudeLiveSession(tab.launch);
    const now = find(tab.id);
    // Skip an answer about an agent that has since been restarted.
    if (id && now && now.launch === tab.launch && now.sessionId !== id) useDesk.getState().patchTab(tab.id, { sessionId: id });
  } else if (tab.tool === "codex") {
    const prefix = shown.get(tab.id);
    if (!prefix || tab.resume?.startsWith(prefix)) return;
    const dir = useDesk.getState().accounts.find((a) => a.id === tab.runAs?.codex)?.dir ?? null;
    const id = await ipc.codexLiveSession(dir, prefix);
    if (id && find(tab.id) && shown.get(tab.id) === prefix) useDesk.getState().patchTab(tab.id, { resume: id });
  }
}

let running: Promise<void> | null = null;

/** Checks every running agent tab once. */
export function syncLiveSessions(): Promise<void> {
  return (running ??= (async () => {
    const tabs = useDesk.getState().tabs.filter((t): t is TerminalTab => t.type === "terminal" && t.status === "running" && !t.sshId && !t.sandboxId);
    await Promise.all(tabs.map((t) => follow(t).catch(() => {})));
  })().finally(() => { running = null; }));
}

/** The same, before quitting. Shorter than the 1.5 s the main window gives the others to save. */
export function syncBeforeQuit() {
  return Promise.race([syncLiveSessions(), new Promise<void>((done) => setTimeout(done, 800))]);
}

export function watchLiveSessions() {
  const timer = setInterval(() => void syncLiveSessions(), EVERY_MS);
  return () => clearInterval(timer);
}
