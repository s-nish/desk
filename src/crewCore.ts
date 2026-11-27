// Crews, the pure part: one lead chat starts and steers other chats (its crew)
// through the `desk crew` command. Everything here is plain data in and text out,
// so tests/crew.mjs can run it without Desk. The wiring is in crew.ts.

import type { Agent } from "./types";

/** How much a crew may do without asking the user. */
export type CrewPermission = "full" | "auto" | "ask" | "readonly";

/** Where a crew member is, as the lead and the board see it. */
export type MemberState = "queued" | "starting" | "running" | "waiting" | "done" | "failed" | "stopped" | "interrupted";

export interface CrewMember {
  name: string;
  /** Its chat in Desk, once started (queued members have none yet). */
  chatId: string | null;
  tool: Agent;
  accountId: string;
  model: string;
  effort: string;
  readonly: boolean;
  /** The task it was given, kept until it starts (queued) and for the board. */
  task: string;
  state: MemberState;
  /** Worktree branch, once it has one. */
  branch: string | null;
  /** Session id to resume after a restart. */
  sessionId: string | null;
  cwd: string | null;
  projectId: string | null;
  startedAt: number;
  updatedAt: number;
}

export interface Crew {
  /** The lead's chat id. */
  leadId: string;
  /** Proves a `desk crew` request came from the lead. Given only to the lead's process. */
  token: string;
  /** The project the crew works in (its root, not a worktree). */
  projectId: string;
  /** Account ids crew may use; empty means any. */
  allowed: string[];
  maxParallel: number;
  permission: CrewPermission;
  members: CrewMember[];
  /** The lead's own one-line status for the user (`desk crew report`). */
  status: string;
  /** Lead's tool and session, so it is found again when reopened. */
  leadTool: Agent;
  leadSession: string | null;
  createdAt: number;
}

export const MAX_MEMBERS = 20;
export const MAX_PARALLEL = 8;

/** Crew names: short, lowercase, letters, digits and dashes. Also used as file names. */
export function cleanName(raw: string): string | null {
  const name = raw.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32);
  return name ? name : null;
}

export const busy = (s: MemberState) => s === "starting" || s === "running" || s === "waiting";
export const settled = (s: MemberState) => !busy(s) && s !== "queued";

/** Mode the crew member's chat runs in. "auto" edits its own worktree without asking. */
export function memberMode(tool: Agent, permission: CrewPermission, readonly: boolean): string {
  const ro = readonly || permission === "readonly";
  if (tool === "claude") return ro ? "plan" : permission === "full" ? "bypassPermissions" : permission === "auto" ? "acceptEdits" : "default";
  if (tool === "codex") return ro ? "read-only" : permission === "full" ? "danger-full-access" : "workspace-write";
  return ""; // ACP agents: their own default mode, always in a worktree (crew.ts refuses them read-only).
}

interface ChatLike {
  status: "idle" | "starting" | "running";
  items: { kind: string; text?: string; tone?: string; state?: string }[];
}

/** A crew member's state from its chat. */
export function stateOf(chat: ChatLike | undefined, prev: MemberState): MemberState {
  if (!chat) return prev === "queued" ? "queued" : busy(prev) ? "interrupted" : prev;
  if (chat.items.some((i) => i.kind === "approval" && i.state === "pending")) return "waiting";
  if (chat.status === "starting") return "starting";
  if (chat.status === "running") return "running";
  if (!chat.items.some((i) => i.kind === "user")) return prev;
  // Reopened after it was cut off: still unfinished until it runs again.
  if (prev === "interrupted") return prev;
  const last = chat.items[chat.items.length - 1];
  if (last?.kind === "notice" && last.tone === "error") return "failed";
  if (last?.kind === "notice" && last.text === "Stopped.") return "stopped";
  return "done";
}

/** The last thing a chat's agent said. */
export function lastAnswer(items: ChatLike["items"]): string {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.kind === "assistant" && it.text?.trim()) return it.text.trim();
    if (it.kind === "notice" && it.tone === "error" && it.text) return `Error: ${it.text}`;
  }
  return "";
}

export function clip(text: string, max: number) {
  const t = text.trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

const STATE_WORD: Record<MemberState, string> = {
  queued: "queued (waiting for a free slot)",
  starting: "starting",
  running: "working",
  waiting: "waiting on the user to approve something",
  done: "finished",
  failed: "failed",
  stopped: "stopped",
  interrupted: "interrupted (Desk restarted; desk crew send resumes it)",
};

export interface MemberView {
  member: CrewMember;
  answer: string;
  changes?: string;
  /** What it is waiting on, for "waiting". */
  asking?: string;
}

/** One line per crew member, for `desk crew list`. */
export function listText(views: MemberView[], label: (tool: Agent) => string) {
  if (!views.length) return "No crew yet. Start one: desk crew spawn --name <name> --agent <agent> -- \"<task>\"";
  return views.map(({ member: m, changes }) =>
    `${m.name.padEnd(16)} ${label(m.tool).padEnd(13)} ${STATE_WORD[m.state].split(" (")[0].padEnd(10)} ${m.branch ?? "-"}${changes ? `  ${changes}` : ""}`,
  ).join("\n");
}

/** The message that wakes the lead: what changed, then where everyone is. */
export function reportText(changed: MemberView[], all: MemberView[], label: (tool: Agent) => string) {
  const lines = ["<crew-report>"];
  for (const v of changed) {
    const m = v.member;
    lines.push(`## ${m.name} (${label(m.tool)}) ${STATE_WORD[m.state]}${m.branch ? ` on ${m.branch}` : ""}${v.changes ? `, ${v.changes}` : ""}`);
    if (v.asking) lines.push(`Asking: ${clip(v.asking, 200)}`);
    if (v.answer) lines.push(clip(v.answer, 600));
  }
  const counts = new Map<string, number>();
  for (const v of all) counts.set(v.member.state, (counts.get(v.member.state) ?? 0) + 1);
  lines.push("", `Crew: ${[...counts].map(([s, n]) => `${n} ${s}`).join(", ")}. Full answers: desk crew read <name>.`);
  lines.push("</crew-report>");
  return lines.join("\n");
}

/** What the lead is told, on top of the user's goal. */
export function leadInstructions(opts: { maxParallel: number; permission: CrewPermission; agents: string }) {
  return [
    "You are a crew lead inside Desk, a macOS app for coding agents. You plan and delegate; your crew does the work.",
    "Your crew are other coding agents (Claude Code, Codex, Gemini CLI and others) that Desk runs with the user's own accounts.",
    "Control them only with the `desk crew` shell command:",
    "  desk crew agents | desk crew spawn --name <short-name> --agent <agent> [--account <name>] [--model <id>] [--readonly] -- \"<task>\"",
    "  desk crew send <name> -- \"<message>\" | desk crew list | desk crew read <name> [--full] | desk crew stop <name> | desk crew report \"<one line>\"",
    "How to work:",
    "1. Read enough of the project to plan. Split the goal into independent tasks; each crew member gets its own git worktree and branch, so tasks must not depend on each other's unmerged edits.",
    `2. Spawn crew with complete, self-contained tasks (what to change, how to verify, and to commit on its branch when done). At most ${opts.maxParallel} run at once; more are queued.`,
    "3. Pick agents on purpose: e.g. one for implementation, a different one for tests or review. Use --readonly for audits and research.",
    "4. After spawning, END YOUR TURN. Do not poll or sleep. Desk wakes you with a <crew-report> message when crew finish, fail, or need the user.",
    "5. On a report: check results (desk crew read, git diff on their branches), send follow-ups or spawn fixes, or finish.",
    "6. Never merge branches or push yourself. When work is ready, tell the user which branches to review and merge.",
    "7. Keep the user's attention for what needs them. After each turn run desk crew report with a one-line status, and end with a short summary: done, in progress, needs you.",
    opts.permission === "full" ? "Crew run without asking, each in its own worktree." : opts.permission === "ask" ? "Crew ask the user before edits or commands; a crew member waiting on the user shows as waiting." : opts.permission === "auto" ? "Crew edit their own worktree without asking." : "Crew are read-only: they can read and report, not change files.",
    `Agents and accounts available: ${opts.agents}`,
  ].join("\n");
}

/** Which queued members may start now. */
export function startable(members: CrewMember[], maxParallel: number) {
  const running = members.filter((m) => busy(m.state)).length;
  const free = Math.max(0, maxParallel - running);
  return members.filter((m) => m.state === "queued").slice(0, free);
}
