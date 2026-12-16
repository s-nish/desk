// The `desk` command's requests (see src-tauri/src/deskcli.rs): today, crews.
// Handled once, in the main window.

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useDesk } from "./store";
import { handleCrewRequest } from "./crew";

type Request = Record<string, unknown>;

async function handle(req: Request): Promise<{ ok: boolean; text: string }> {
  if (req.cmd === "crew") return handleCrewRequest(req);
  return { ok: false, text: "Desk doesn't know that command. Try desk --help." };
}

/** Main window only: answers the `desk` command. */
export function watchDeskCli() {
  const whenLoaded = () => new Promise<void>((resolve) => {
    if (useDesk.getState().loaded) return resolve();
    const off = useDesk.subscribe((s) => { if (s.loaded) { off(); resolve(); } });
  });
  const off = listen<{ id: string; request: Request }>("desk-cli", async ({ payload }) => {
    await whenLoaded();
    let answer: { ok: boolean; text: string };
    try { answer = await handle(payload.request ?? {}); }
    catch (e) { answer = { ok: false, text: e instanceof Error ? e.message : String(e) }; }
    await invoke("desk_cli_reply", { id: payload.id, text: `${answer.ok ? "ok" : "error"}:${answer.text}` }).catch(() => {});
  });
  return () => { void off.then((f) => f()); };
}
