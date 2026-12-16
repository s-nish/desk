// The models and efforts an account offers, for Settings and the crew setup.

import { useEffect } from "react";
import { CLAUDE_EFFORTS, CLAUDE_MODELS, loadCodexModelsFor, optionsKey, useChats } from "./chat";
import { isAcpAgent } from "./acp";
import type { Account } from "./types";

export interface Choice { id: string; label: string; hint?: string }

export const EFFORT_LABEL: Record<string, string> = { low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Max", ultra: "Ultra", minimal: "Minimal", none: "None" };
const named = (ids: readonly string[]): Choice[] => ids.map((id) => ({ id, label: EFFORT_LABEL[id] ?? id }));

/** What an account offers now. The efforts are the ones for `model`, where they differ by model. */
export function choicesFor(account: Account, model: string): { models: Choice[]; efforts: Choice[]; needsLoad: boolean } {
  const { kind, dir } = account;
  const s = useChats.getState();
  if (kind === "claude") {
    return { models: CLAUDE_MODELS.filter((m) => m.id).map((m) => ({ id: m.id, label: m.label, hint: m.description })), efforts: named(CLAUDE_EFFORTS), needsLoad: false };
  }
  if (kind === "codex") {
    const list = s.codexModels[dir ?? ""] ?? [];
    return { models: list.map((m) => ({ id: m.id, label: m.label })), efforts: named(list.find((m) => m.id === model)?.efforts ?? ["low", "medium", "high", "xhigh"]), needsLoad: false };
  }
  // ACP agents only say once started, so this is what they said last time.
  const acp = isAcpAgent(kind) ? s.acpOptions[optionsKey(kind, dir)] : undefined;
  const from = (category: string) => (acp?.find((o) => o.category === category)?.choices ?? []).map((c) => ({ id: c.value, label: c.name }));
  return { models: from("model"), efforts: from("thought_level"), needsLoad: isAcpAgent(kind) && !acp };
}

/** Keeps a component up to date with the catalogs, and reads Codex's (a small local file). */
export function useModelCatalogs(accounts: Account[]) {
  useChats((s) => s.codexModels);
  useChats((s) => s.acpOptions);
  const dirs = JSON.stringify(accounts.filter((a) => a.kind === "codex").map((a) => a.dir));
  useEffect(() => {
    for (const dir of JSON.parse(dirs) as (string | null)[]) void loadCodexModelsFor(dir);
  }, [dirs]);
}
