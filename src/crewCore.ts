// Crews, the pure part: one lead chat starts and steers other chats (its crew)
// through the `desk crew` command. Everything here is plain data in and text out,
// so tests/crew.mjs can run it without Desk. The wiring is in crew.ts.

import type { Agent } from "./types";

/** How much a crew may do without asking the user. */
export type CrewPermission = "full" | "auto" | "ask" | "readonly";

/** Jobs the user can give a fixed agent. Anything not set is the lead's choice. */
export type CrewRole = "coder" | "reviewer";
export const CREW_ROLES: CrewRole[] = ["coder", "reviewer"];

/** The agent, account, model and effort for a job. Empty model or effort means the agent's own default. */
export interface CrewSeat {
  tool: Agent;
  accountId: string;
  model: string;
  effort: string;
}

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
  role?: CrewRole;
  /** The user set this role's agent: its model and effort apply even when empty (the agent's default). */
  pinned?: boolean;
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
  /** Stays the same across restarts, unlike leadId. Crews saved by older versions have none. */
  id?: string;
  /** The lead's chat id, or "saved:…" while its chat isn't open after a restart. */
  leadId: string;
  /** The lead's chat title, kept for when that chat isn't open. */
  title?: string;
  /** Its character (a Pet id). Saved crews without one get it when they're read. */
  icon?: string;
  /** What the lead runs on (its tool is leadTool), to open it the same way again. */
  lead?: { accountId: string; model: string; effort: string };
  /** When the lead last started or finished a turn. */
  updatedAt?: number;
  /** Proves a `desk crew` request came from the lead. Given only to the lead's process. */
  token: string;
  /** The project the crew works in (its root, not a worktree). */
  projectId: string;
  /** Account ids crew may use; empty means any. */
  allowed: string[];
  maxParallel: number;
  permission: CrewPermission;
  /** false: crew all work in the project folder itself (no Git needed). Older crews have none: worktrees. */
  worktrees?: boolean;
  /** Shown at the top of the sidebar. */
  pinned?: boolean;
  /** Pick by usage: crew go on the accounts with the most 5-hour room, and the lead keeps off
   *  its own (pickWorker). Older crews have none: off. */
  byUsage?: boolean;
  /** What happened when, for the timeline. Crews from before it have none. */
  log?: CrewEvent[];
  /** The timeline is folded away (it keeps recording). */
  timelineClosed?: boolean;
  /** Member groups (running, done, stopped…) folded on the board. */
  closedGroups?: string[];
  /** Agents the user picked for a job. Crews saved before roles have none. */
  roles?: Partial<Record<CrewRole, CrewSeat>>;
  members: CrewMember[];
  /** Set until the user's first message: there's no conversation yet, so opening it again
   *  starts a new chat with the same setup. */
  fresh?: boolean;
  /** The lead's own one-line status for the user (`desk crew report`). */
  status: string;
  /** Lead's tool and session, so it is found again when reopened. */
  leadTool: Agent;
  leadSession: string | null;
  createdAt: number;
}

export const MAX_MEMBERS = 20;
export const MAX_PARALLEL = 8;

/** What a crew is up to, in a few words, for the sidebar. `thinking` is the lead mid-turn. */
export function crewLine(crew: Crew, thinking: boolean): string {
  const named = (list: CrewMember[], one: string, many: string) =>
    list.length === 1 ? `${list[0].name} ${one}` : list.length === 2 ? `${list[0].name} and ${list[1].name} ${many}` : `${list.length} crew ${many}`;
  const is = (...states: MemberState[]) => crew.members.filter((m) => states.includes(m.state));
  const waiting = is("waiting"), working = is("starting", "running"), failed = is("failed"), interrupted = is("interrupted");
  if (waiting.length) return named(waiting, "needs you", "need you");
  if (working.length) return named(working, "is working", "are working");
  if (thinking) return "Lead is thinking";
  if (crew.fresh) return "Not started yet";
  if (interrupted.length) return named(interrupted, "was interrupted", "were interrupted");
  if (failed.length) return named(failed, "failed", "failed");
  return crew.status || (crew.members.length && crew.members.every((m) => m.state === "done") ? "All done" : "Ready");
}

/** When anything last happened in a crew. */
export const crewUpdated = (crew: Crew) => Math.max(crew.createdAt, crew.updatedAt ?? 0, ...crew.members.map((m) => m.updatedAt));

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

export const CREW_PERMISSION_LABEL: Record<CrewPermission, string> = { full: "Full access", ask: "Ask", auto: "Auto-edit", readonly: "Read-only" };

/** Mode the lead's own chat starts in: the crew's permission. A read-only crew's lead
 *  still has to run `desk crew`, so it gets the usual starting mode. */
export function leadMode(tool: Agent, permission: CrewPermission): string {
  return memberMode(tool, permission === "readonly" ? "ask" : permission, false);
}

/** What a mode picked on the lead means for its crew, or null for nothing. A read-only crew
 *  stays that way: its members have no worktree of their own to change. */
export function permissionFromLead(mode: string, current: CrewPermission): CrewPermission | null {
  if (current === "readonly") return null;
  switch (mode) {
    case "bypassPermissions": case "danger-full-access": return "full";
    case "acceptEdits": return "auto";
    case "default": return "ask";
    // Codex's sandbox covers both Ask and Auto-edit.
    case "workspace-write": return current === "full" ? "ask" : current;
    default: return null;
  }
}

/** Who a spawn gets. A role the user set wins over whatever flags the lead passed;
 *  otherwise the lead's own choice. A string is the reason it can't start. */
export function resolveSeat(
  roles: Crew["roles"],
  asked: { role: string; agent: string; account: string; model: string; effort: string },
): { role?: CrewRole; seat?: CrewSeat; agent: string; account: string; model: string; effort: string } | string {
  const { role: wanted, ...own } = asked;
  if (!wanted) return own.agent ? own : "Pick an --agent (desk crew agents lists them), or a --role.";
  const role = CREW_ROLES.find((r) => r === wanted.toLowerCase());
  if (!role) return `Unknown role "${wanted}". Use one of: ${CREW_ROLES.join(", ")}.`;
  const seat = roles?.[role];
  if (seat) return { role, seat, agent: seat.tool, account: seat.accountId, model: seat.model, effort: seat.effort };
  return own.agent ? { role, ...own } : `The user left the ${role} to you: add an --agent (desk crew agents lists them).`;
}

/** The model and effort a member's chat is opened with. Pinned choices apply even when
 *  empty; otherwise an empty one leaves the account's default alone. */
export function memberChoice(m: Pick<CrewMember, "model" | "effort" | "pinned">): { model?: string; effort?: string } {
  return { ...(m.model || m.pinned ? { model: m.model } : {}), ...(m.effort || m.pinned ? { effort: m.effort } : {}) };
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
export function leadInstructions(opts: { maxParallel: number; permission: CrewPermission; agents: string; roles?: Partial<Record<CrewRole, string>>; shared?: boolean; byUsage?: boolean }) {
  const set = CREW_ROLES.filter((r) => opts.roles?.[r]);
  const shared = !!opts.shared;
  return [
    "You are a crew lead inside Desk, a macOS app for coding agents. You plan and delegate; your crew does the work.",
    "Your crew are other coding agents (Claude Code, Codex, Gemini CLI and others) that Desk runs with the user's own accounts.",
    "Control them only with the `desk crew` shell command:",
    "  desk crew agents | desk crew spawn --name <short-name> --agent <agent> [--role coder|reviewer] [--account <name>] [--model <id>] [--effort <level>] [--readonly] -- \"<task>\"",
    "  desk crew send <name> -- \"<message>\" | desk crew list | desk crew read <name> [--full] | desk crew stop <name> | desk crew report \"<one line>\"",
    "Desk already greeted the user for you, so don't introduce yourself again. If they say hello, ask a question or think out loud, just answer, without spawning anyone. If what they want is unclear, ask one short question first. Spawn crew only once there's work to do.",
    "How to work:",
    shared
      ? "1. Read enough of the project to plan. Every crew member works in the same project folder (no separate worktrees or branches), so give parallel crew tasks that touch different files, and run dependent work one after another."
      : "1. Read enough of the project to plan. Split the goal into independent tasks; each crew member gets its own git worktree and branch, so tasks must not depend on each other's unmerged edits.",
    shared
      ? `2. Spawn crew with complete, self-contained tasks (what to change, which files are theirs, and how to verify). At most ${opts.maxParallel} run at once; more are queued.`
      : `2. Spawn crew with complete, self-contained tasks (what to change, how to verify, and to commit on its branch when done). At most ${opts.maxParallel} run at once; more are queued.`,
    "3. Pick agents on purpose: e.g. one for implementation, a different one for tests or review. Use --readonly for audits and research.",
    ...(opts.byUsage ? [`Mind usage limits: each account shows how much of its 5-hour limit is left. Give the biggest jobs to the accounts with the most room, and keep crew off your own account and any under ${LOW_ROOM}% unless nothing else fits. Leave out --account and Desk picks the one with most room. desk crew agents shows the current numbers.`] : []),
    ...(set.length ? [
      `The user chose who does these jobs: ${set.map((r) => `${r} = ${opts.roles![r]}`).join("; ")}.`,
      `Always spawn those jobs with ${set.map((r) => `--role ${r}`).join(" or ")} and without --agent, --account, --model or --effort: Desk fills them in.${set.includes("coder") ? " Every implementation task is a coder." : ""}${set.includes("reviewer") ? " When an implementation finishes, spawn a reviewer to review its branch before you call it ready; name the branch in its task." : ""}`,
    ] : []),
    "4. After spawning, END YOUR TURN. Do not poll or sleep. Desk wakes you with a <crew-report> message when crew finish, fail, or need the user.",
    shared ? "5. On a report: check results (desk crew read, and the files they changed), send follow-ups or spawn fixes, or finish." : "5. On a report: check results (desk crew read, git diff on their branches), send follow-ups or spawn fixes, or finish.",
    shared ? "6. Never push. When work is ready, tell the user what changed and where." : "6. Never merge branches or push yourself. When work is ready, tell the user which branches to review and merge.",
    "7. Keep the user's attention for what needs them. After each turn run desk crew report with a one-line status, and end with a short summary: done, in progress, needs you.",
    opts.permission === "full" ? (shared ? "Crew run without asking, in the project folder." : "Crew run without asking, each in its own worktree.") : opts.permission === "ask" ? "Crew ask the user before edits or commands; a crew member waiting on the user shows as waiting." : opts.permission === "auto" ? (shared ? "Crew edit the project folder without asking." : "Crew edit their own worktree without asking.") : "Crew are read-only: they can read and report, not change files.",
    ...(opts.permission === "readonly" ? [] : ["The user can change this at any time in Desk, so go by how the crew shows up, not only by this."]),
    `Agents and accounts available: ${opts.agents}`,
  ].join("\n");
}

/** Which queued members may start now. */
export function startable(members: CrewMember[], maxParallel: number) {
  const running = members.filter((m) => busy(m.state)).length;
  const free = Math.max(0, maxParallel - running);
  return members.filter((m) => m.state === "queued").slice(0, free);
}

// Spreading work by usage: the lead talks little and mostly waits, so it goes on the account
// with the least 5-hour room that can still carry it; the crew, who do the heavy work, get the rest.

/** An account and how much of its 5-hour limit is left (null: Desk doesn't know). */
export interface Room { id: string; kind: Agent; left: number | null }

/** Percent left an account needs to lead a crew. */
export const LEAD_FLOOR = 20;
/** Below this, crew go elsewhere when they can. */
export const LOW_ROOM = 15;
/** Unknown room counts as this much. */
const UNKNOWN = 50;
const roomOf = (r: Room) => r.left ?? UNKNOWN;

/** The lead's account: Claude Code or Codex if there are any (they follow the crew rules
 *  best), the one with the least room still above LEAD_FLOOR; if none is, the one with most. */
export function pickLead(rooms: Room[]): Room | undefined {
  const strong = rooms.filter((r) => r.kind === "claude" || r.kind === "codex");
  const pool = strong.length ? strong : rooms;
  const kindRank = (r: Room) => (r.kind === "claude" ? 0 : 1);
  const able = pool.filter((r) => roomOf(r) >= LEAD_FLOOR);
  if (able.length) return [...able].sort((a, b) => roomOf(a) - roomOf(b) || kindRank(a) - kindRank(b))[0];
  return [...pool].sort((a, b) => roomOf(b) - roomOf(a) || kindRank(a) - kindRank(b))[0];
}

/** A crew member's account when the lead didn't name one: the most room, counting the crew
 *  already busy on each, and the lead's own account only when nothing else is left. */
export function pickWorker(rooms: Room[], leadAccount?: string, busyOn: Record<string, number> = {}): Room | undefined {
  const score = (r: Room) => roomOf(r) - 10 * (busyOn[r.id] ?? 0);
  const others = rooms.filter((r) => r.id !== leadAccount);
  const pool = others.some((r) => roomOf(r) >= LOW_ROOM) || !rooms.some((r) => r.id === leadAccount) ? others : rooms;
  return [...(pool.length ? pool : rooms)].sort((a, b) => score(b) - score(a))[0];
}

// The timeline: a log of what happened when, cut into runs (one per message from the user)
// and drawn as a waterfall. Everything here is pure so tests/crew.mjs can check it.

export type CrewEvent =
  /** The user wrote to the lead: a new run starts. */
  | { t: number; k: "ask"; text: string }
  /** The lead's turn started (on) or ended. */
  | { t: number; k: "lead"; on: boolean }
  | { t: number; k: "member"; name: string; state: MemberState }
  /** The lead sent a member a follow-up. */
  | { t: number; k: "send"; name: string }
  /** Desk woke the lead with news from these members. */
  | { t: number; k: "report"; names: string[] };

export const LOG_MAX = 800;

/** A message on one line, short enough for the timeline's header. */
export const oneLineText = (text: string) => clip(text.replace(/\s+/g, " "), 140);

/** The log with one more event, oldest dropped past LOG_MAX. */
export function logged(log: CrewEvent[] | undefined, e: CrewEvent): CrewEvent[] {
  const next = [...(log ?? []), e];
  return next.length > LOG_MAX ? next.slice(-LOG_MAX) : next;
}

/** Whether the log has the lead mid-turn. */
export function leadTurnOpen(log: CrewEvent[] | undefined): boolean {
  for (let i = (log?.length ?? 0) - 1; i >= 0; i--) { const e = log![i]; if (e.k === "lead") return e.on; }
  return false;
}

/** After a restart nothing is running: open turns and work end where the log stops. */
export function closeLog(log: CrewEvent[] | undefined): CrewEvent[] | undefined {
  if (!log?.length) return log;
  const t = log[log.length - 1].t;
  const out = [...log];
  const lastLead = [...log].reverse().find((e) => e.k === "lead");
  if (lastLead?.k === "lead" && lastLead.on) out.push({ t, k: "lead", on: false });
  const states = new Map<string, MemberState>();
  for (const e of log) if (e.k === "member") states.set(e.name, e.state);
  for (const [name, state] of states) if (state === "queued" || busy(state)) out.push({ t, k: "member", name, state: "interrupted" });
  return out;
}

/** A log for crews made before there was one, from what their members remember. */
export function fallbackLog(members: Pick<CrewMember, "name" | "state" | "startedAt" | "updatedAt">[]): CrewEvent[] {
  const out: CrewEvent[] = [];
  for (const m of members) {
    out.push({ t: m.startedAt, k: "member", name: m.name, state: settled(m.state) ? "running" : m.state });
    if (settled(m.state)) out.push({ t: Math.max(m.startedAt, m.updatedAt), k: "member", name: m.name, state: m.state });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** A stretch in one state. end null: still going. */
export interface TlSeg { start: number; end: number | null; state: MemberState }
/** One unbroken piece of work: a lead turn, or a member from start to finish. */
export interface TlBar {
  start: number;
  end: number | null;
  segs: TlSeg[];
  /** How it ended, when it ended in this run. */
  outcome?: MemberState;
  /** Started in an earlier run. */
  before?: boolean;
  /** Goes on into the next run. */
  after?: boolean;
}
export interface TlLane { name: string; bars: TlBar[]; spawnedAt?: number }
export interface TlMark { t: number; k: "send" | "report"; names: string[] }
export interface TlRun {
  start: number;
  /** When the next run starts; null for the latest. */
  end: number | null;
  text: string;
  lead: TlBar[];
  lanes: TlLane[];
  marks: TlMark[];
  /** Something is still going. */
  live: boolean;
  /** The last moment anything happened (now, while live). */
  last: number;
}

const active = (s: MemberState) => s === "queued" || busy(s);

/** Every bar in the whole log, per member ("" is the lead). */
function allBars(log: CrewEvent[]): Map<string, TlBar[]> {
  const bars = new Map<string, TlBar[]>();
  const open = new Map<string, TlBar>();
  const add = (name: string, b: TlBar) => bars.set(name, [...(bars.get(name) ?? []), b]);
  for (const e of log) {
    if (e.k === "lead") {
      const cur = open.get("");
      if (e.on && !cur) { const b: TlBar = { start: e.t, end: null, segs: [{ start: e.t, end: null, state: "running" }] }; open.set("", b); add("", b); }
      if (!e.on && cur) { cur.end = e.t; cur.segs[0].end = e.t; cur.outcome = "done"; open.delete(""); }
    } else if (e.k === "member") {
      const cur = open.get(e.name);
      const last = cur?.segs[cur.segs.length - 1];
      if (last && last.state === e.state) continue;
      if (last) last.end = e.t;
      if (active(e.state)) {
        if (cur) cur.segs.push({ start: e.t, end: null, state: e.state });
        else { const b: TlBar = { start: e.t, end: null, segs: [{ start: e.t, end: null, state: e.state }] }; open.set(e.name, b); add(e.name, b); }
      } else if (cur) { cur.end = e.t; cur.outcome = e.state; open.delete(e.name); }
    }
  }
  return bars;
}

/** Part of a bar inside [from, to). */
function clipBar(b: TlBar, from: number, to: number | null): TlBar | null {
  const end = b.end ?? Infinity;
  if (b.start >= (to ?? Infinity) || end <= from) return null;
  if (b.start === end && (b.start < from || (to != null && b.start >= to))) return null;
  const before = b.start < from;
  const after = to != null && end > to;
  const segs = b.segs
    .map((s) => ({ ...s, start: Math.max(s.start, from), end: after ? Math.min(s.end ?? Infinity, to!) : s.end }))
    .filter((s) => (s.end ?? Infinity) > s.start || s.end === s.start);
  return { start: Math.max(b.start, from), end: after ? to : b.end, segs, ...(after ? {} : b.outcome ? { outcome: b.outcome } : {}), ...(before ? { before } : {}), ...(after ? { after } : {}) };
}

/** The log as runs: one per message from the user, oldest first. */
export function crewRuns(log: CrewEvent[], now: number): TlRun[] {
  if (!log.length) return [];
  const asks = log.filter((e): e is Extract<CrewEvent, { k: "ask" }> => e.k === "ask");
  const starts = asks.map((a) => ({ t: a.t, text: a.text }));
  // Work from before the first message (older logs) gets a run of its own.
  if (!starts.length || log[0].t < starts[0].t) starts.unshift({ t: log[0].t, text: "" });
  const bars = allBars(log);
  return starts.map((s, i) => {
    const end = i + 1 < starts.length ? starts[i + 1].t : null;
    const inRun = (t: number) => t >= s.t && (end == null || t < end);
    const lead = (bars.get("") ?? []).map((b) => clipBar(b, s.t, end)).filter((b): b is TlBar => !!b);
    const lanes: TlLane[] = [];
    for (const [name, list] of bars) {
      if (!name) continue;
      const mine = list.map((b) => clipBar(b, s.t, end)).filter((b): b is TlBar => !!b);
      if (!mine.length) continue;
      const spawn = log.find((e) => e.k === "member" && e.name === name && inRun(e.t));
      lanes.push({ name, bars: mine, ...(spawn && !mine[0].before ? { spawnedAt: mine[0].start } : {}) });
    }
    lanes.sort((a, b) => a.bars[0].start - b.bars[0].start);
    const marks: TlMark[] = log.filter((e) => (e.k === "send" || e.k === "report") && inRun(e.t))
      .map((e) => e.k === "send" ? { t: e.t, k: "send" as const, names: [e.name] } : { t: e.t, k: "report" as const, names: (e as { names: string[] }).names });
    const every = [...lead, ...lanes.flatMap((l) => l.bars)];
    const live = every.some((b) => b.end == null);
    const times = [s.t, ...every.map((b) => b.end ?? now), ...marks.map((m) => m.t)];
    return { start: s.t, end, text: s.text, lead, lanes, marks, live, last: live ? now : Math.max(...times) };
  });
}

/** Time on the timeline: quiet gaps longer than `gap` shrink to `squeezed`, so a run that
 *  waited on the user for an hour still fits. x(t) is in squeezed milliseconds from the start. */
export interface TlScale { total: number; x(t: number): number; breaks: { at: number; ms: number }[]; pieces: { t0: number; t1: number; c0: number; k: number }[] }

export function squeeze(spans: [number, number][], start: number, end: number, gap = 120_000, squeezed = 6_000): TlScale {
  const merged: [number, number][] = [];
  for (const [a, b] of spans.map(([a, b]) => [Math.max(a, start), Math.min(Math.max(a, b), end)] as [number, number]).filter(([a, b]) => b >= a).sort((p, q) => p[0] - q[0])) {
    const last = merged[merged.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  const pieces: TlScale["pieces"] = [];
  const breaks: TlScale["breaks"] = [];
  let c = 0, t = start;
  const plain = (to: number) => { if (to > t) { pieces.push({ t0: t, t1: to, c0: c, k: 1 }); c += to - t; t = to; } };
  for (const [a, b] of merged) {
    if (a - t > gap) {
      breaks.push({ at: c, ms: a - t });
      pieces.push({ t0: t, t1: a, c0: c, k: squeezed / (a - t) });
      c += squeezed; t = a;
    } else plain(a);
    plain(b);
  }
  if (end - t > gap) { breaks.push({ at: c, ms: end - t }); pieces.push({ t0: t, t1: end, c0: c, k: squeezed / (end - t) }); c += squeezed; t = end; }
  else plain(end);
  const x = (time: number) => {
    if (time <= start) return 0;
    for (const p of pieces) if (time <= p.t1) return p.c0 + (time - p.t0) * p.k;
    return c;
  };
  return { total: Math.max(c, 1), x, breaks, pieces };
}

/** "45s", "3m 05s", "1h 12m". */
export function span(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
  return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}m`;
}
