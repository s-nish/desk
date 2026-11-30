// Crews: a lead chat (any agent) starts and steers other chats, its crew, with the
// `desk crew` shell command (src-tauri/resources/desk-cli, requests over the file
// drop in deskcli.rs). Desk does the work here, in the main window:
//
//  - spawn makes a background chat in its own worktree and sends it the task;
//  - crew that finish or fail are batched into one <crew-report> message that wakes
//    the lead through the chat queue, so the lead never polls or idles on tokens;
//  - only the lead's process gets DESK_CREW_TOKEN, and every request must carry it.
//
// The pure part (states, report text, instructions) is crewCore.ts.

import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { NEW_CREW, chatExtras, claudeHistory, codexHistory, enqueue, newBackgroundChat, newChat, send, sendNext, stop, useChats, type Chat } from "./chat";
import { AGENTS, TOOL_LABEL, limitKey, projectAccount, uid, useDesk } from "./store";
import { rootProject, untrustedPath } from "./actions";
import { isAcpAgent } from "./acp";
import { ipc } from "./ipc";
import {
  MAX_MEMBERS, MAX_PARALLEL, busy, cleanName, clip, lastAnswer, leadInstructions, listText, memberChoice, memberMode, reportText, resolveSeat, settled, startable, stateOf,
  type Crew, type CrewMember, type CrewPermission, type CrewRole, type MemberView,
} from "./crewCore";
import type { Account, Agent } from "./types";

export type { Crew, CrewMember, CrewPermission, CrewRole, CrewSeat } from "./crewCore";

const STORE_KEY = "desk-crews";
const label = (tool: Agent) => TOOL_LABEL[tool];

export const useCrews = create<{ crews: Record<string, Crew> }>(() => ({ crews: readSaved() }));

/** The crew member shown in the board's peek, by chat id (the board shows the list when none). */
export const useCrewPeek = create<{ chatId: string | null }>(() => ({ chatId: null }));

/** A member's chat, reopened from its saved session when it isn't open (Desk restarted,
 *  or an older build closed it). Null when there's nothing to reopen. */
export function memberChat(leadId: string, name: string): string | null {
  const crew = useCrews.getState().crews[leadId];
  const m = crew?.members.find((x) => x.name === name);
  if (!crew || !m) return null;
  if (m.chatId && useChats.getState().chats[m.chatId]) return m.chatId;
  const account = useDesk.getState().accounts.find((a) => a.id === m.accountId);
  const project = useDesk.getState().projects.find((p) => p.id === (m.projectId ?? crew.projectId));
  if (!account || !project || !m.sessionId) return null;
  const chatId = newBackgroundChat(project.id, m.tool, account, {
    title: m.name, crew: { role: "member", leadId: crew.leadId, name: m.name }, mode: memberMode(m.tool, crew.permission, m.readonly),
    ...memberChoice(m),
    sessionId: m.sessionId, saved: true, cwd: m.cwd ?? project.path, worktree: false, loading: m.tool === "claude" || m.tool === "codex",
  });
  if (!chatId) return null;
  patchCrew(leadId, (c) => ({ members: c.members.map((x) => (x.name === name ? { ...x, chatId } : x)) }));
  if (m.tool === "claude" || m.tool === "codex") {
    void ipc.chatHistory(m.tool, account.dir, m.cwd ?? project.path, m.sessionId).then((h) => {
      useChats.getState().patch(chatId, { items: m.tool === "claude" ? claudeHistory(h.records) : codexHistory(h.records), truncated: h.truncated, loading: false });
    }).catch(() => useChats.getState().patch(chatId, { loading: false }));
  }
  return chatId;
}

/** Picks an interrupted member back up where it stopped. */
export function resumeMember(leadId: string, name: string) {
  const chatId = memberChat(leadId, name);
  if (!chatId) { useDesk.getState().toast(`${name} has no saved conversation to resume.`); return; }
  const chat = useChats.getState().chats[chatId];
  if (chat && chat.status === "idle") void send(chatId, "Continue where you left off, then report what you did.");
}

/** Peeks at a member by name, reopening its chat first if needed. */
export function peekMember(leadId: string, name: string) {
  const chatId = memberChat(leadId, name);
  if (chatId) peek(chatId);
  else useDesk.getState().toast(`${name} hasn't started yet.`);
}

/** Shows a crew member's chat beside whatever is on screen, without opening a tab. */
export function peek(chatId: string | null) {
  useCrewPeek.setState({ chatId });
  if (chatId) useDesk.getState().setLayout({ filesOpen: true, panel: "crew" });
}

function readSaved(): Record<string, Crew> {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) ?? "{}") as Record<string, Crew>;
    // Chats don't outlive Desk, so nothing from last time is running now. Leads are found
    // again by their session when reopened (bind); until then they have no chat.
    for (const crew of Object.values(saved)) {
      crew.token = "";
      for (const m of crew.members) if (busy(m.state)) m.state = "interrupted";
      for (const m of crew.members) m.chatId = null;
    }
    return Object.fromEntries(Object.values(saved).map((c) => [`saved:${c.leadTool}:${c.leadSession}`, { ...c, leadId: `saved:${c.leadTool}:${c.leadSession}` }]));
  } catch {
    return {};
  }
}

const crews = () => useCrews.getState().crews;
const chats = () => useChats.getState().chats;
const desk = () => useDesk.getState();

function patchCrew(leadId: string, fn: (c: Crew) => Partial<Crew>) {
  useCrews.setState((s) => {
    const crew = s.crews[leadId];
    return crew ? { crews: { ...s.crews, [leadId]: { ...crew, ...fn(crew) } } } : s;
  });
}

function patchMember(leadId: string, name: string, patch: Partial<CrewMember>) {
  patchCrew(leadId, (c) => ({ members: c.members.map((m) => (m.name === name ? { ...m, ...patch, updatedAt: Date.now() } : m)) }));
}

const newToken = () => `${uid()}${uid()}`.replace(/-/g, "");

/** The crew a chat leads, if any. */
export function crewOf(leadId: string | null | undefined): Crew | undefined {
  return leadId ? crews()[leadId] : undefined;
}

// What the lead's agent gets

let cliHome: Promise<string | null> | null = null;
const deskCliHome = () => (cliHome ??= invoke<Record<string, string>>("desk_cli_env").then((e) => e?.DESK_CLI_HOME ?? null, () => null));

chatExtras.env = (chat: Chat): Record<string, string> => {
  const crew = chat.crew?.role === "lead" ? crews()[chat.id] : undefined;
  return crew?.token ? { DESK_CREW_TOKEN: crew.token } : {};
};
chatExtras.instructions = (chat: Chat) => {
  const crew = chat.crew?.role === "lead" ? crews()[chat.id] : undefined;
  return crew ? leadInstructions({ maxParallel: crew.maxParallel, permission: crew.permission, agents: agentsText(crew, true), roles: rolesText(crew) }) : "";
};
// The lead runs `desk crew` without asking each time; everything else asks as usual.
chatExtras.claudeArgs = (chat: Chat) => (chat.crew?.role === "lead" ? ["--allowedTools", "Bash(desk crew:*)", "Bash(desk --help)"] : []);
chatExtras.writableRoots = async (chat: Chat) => {
  if (chat.crew?.role !== "lead") return [];
  const home = await deskCliHome();
  return home ? [`${home}/requests`] : [];
};

// Accounts the crew may use

function crewAccounts(crew: Crew): Account[] {
  const all = desk().accounts.filter((a) => (AGENTS as string[]).includes(a.kind));
  return crew.allowed.length ? all.filter((a) => crew.allowed.includes(a.id)) : all;
}

/** Percent of the 5-hour window left, where Desk knows it. */
function headroom(a: Account): number | null {
  const l = desk().limits[limitKey(a.kind, a.dir)];
  return l?.session ? Math.max(0, 100 - l.session.used) : null;
}

function agentsText(crew: Crew, short = false) {
  const list = crewAccounts(crew);
  if (!list.length) return "none (add accounts in Desk)";
  return list.map((a) => {
    const left = headroom(a);
    const usage = left == null ? "" : ` (${Math.round(left)}% of 5h limit left)`;
    return short ? `${a.kind}/${a.name}${usage}` : `${a.kind.padEnd(9)} --account ${JSON.stringify(a.name)}${usage}`;
  }).join(short ? ", " : "\n");
}

/** The user's role choices in words, for the lead. */
function rolesText(crew: Crew): Partial<Record<CrewRole, string>> {
  return Object.fromEntries(Object.entries(crew.roles ?? {}).map(([role, seat]) => [
    role,
    `${label(seat.tool)}${seat.model ? ` ${seat.model}` : ""}${seat.effort ? ` (${seat.effort} effort)` : ""}`,
  ]));
}

/** The account for a new crew member: the one named, else the allowed one with most room. */
function pickAccount(crew: Crew, agent: Agent, wanted: string): Account | string {
  const list = crewAccounts(crew).filter((a) => a.kind === agent);
  if (!list.length) return `No ${label(agent)} account is allowed for this crew. desk crew agents lists them.`;
  if (wanted) {
    const w = wanted.toLowerCase();
    return list.find((a) => a.id === wanted || a.name.toLowerCase() === w) ?? `No ${label(agent)} account called "${wanted}". desk crew agents lists them.`;
  }
  return [...list].sort((a, b) => (headroom(b) ?? 50) - (headroom(a) ?? 50))[0];
}

// Starting a crew

export interface CrewSetup {
  projectId: string;
  lead: { tool: Agent; accountId: string; model: string; effort: string };
  allowed: string[];
  maxParallel: number;
  permission: CrewPermission;
  roles: Crew["roles"];
}

/** Opens the lead's chat (on screen). Desk greets the user there (CrewGreeting); the lead
 *  itself starts with their first message. */
export function startCrew(setup: CrewSetup) {
  const project = desk().projects.find((p) => p.id === setup.projectId);
  if (!project) return null;
  const root = rootProject(project);
  // Someone else's checkout stays read-only; a crew would get around that, so none there.
  if (root.untrusted || untrustedPath(root.path)) { desk().toast("Crews only run in projects you trust."); return null; }
  const leadId = newChat(root.id, setup.lead.tool);
  if (!leadId) return null;
  const account = desk().accounts.find((a) => a.id === setup.lead.accountId);
  useChats.getState().patch(leadId, {
    crew: { role: "lead" },
    worktree: false,
    title: NEW_CREW,
    // The lead plans and delegates: it asks before editing anything itself, and only
    // `desk crew` runs without asking. Codex needs a writable sandbox to reach Desk.
    mode: setup.lead.tool === "claude" ? "default" : setup.lead.tool === "codex" ? "workspace-write" : "",
    ...(account ? { accountId: account.id } : {}),
    // Always set, even when empty: newChat filled these in from the project's own account,
    // which may not be the lead's.
    model: setup.lead.model,
    effort: setup.lead.effort,
  });
  const chat = chats()[leadId];
  const crew: Crew = {
    leadId,
    token: newToken(),
    projectId: root.id,
    allowed: setup.allowed,
    maxParallel: Math.min(MAX_PARALLEL, Math.max(1, setup.maxParallel)),
    permission: setup.permission,
    roles: setup.roles,
    members: [],
    fresh: true,
    status: "",
    leadTool: setup.lead.tool,
    leadSession: chat?.sessionId ?? null,
    createdAt: Date.now(),
  };
  useCrews.setState((s) => ({ crews: { ...s.crews, [leadId]: crew } }));
  // The board sits beside the lead.
  desk().setLayout({ filesOpen: true, panel: "crew" });
  return leadId;
}

// Requests from `desk crew`

type Answer = { ok: boolean; text: string };
const ok = (text: string): Answer => ({ ok: true, text });
const no = (text: string): Answer => ({ ok: false, text });

const str = (v: unknown) => (typeof v === "string" ? v : "");

export async function handleCrewRequest(req: Record<string, unknown>): Promise<Answer> {
  const token = str(req.token);
  const crew = token ? Object.values(crews()).find((c) => c.token && c.token === token) : undefined;
  if (!crew) return no("This chat isn't a crew lead (or its crew was closed).");
  const lead = chats()[crew.leadId];
  if (!lead) return no("The lead's chat is closed.");
  switch (req.action) {
    case "agents":
      return ok(`Agents your crew may use (pass --agent and --account):\n${agentsText(crew)}\nAt most ${crew.maxParallel} crew run at once.`);
    case "list":
      return ok(listText(await views(crew), label));
    case "spawn":
      return spawn(crew, req);
    case "send": {
      const m = crew.members.find((x) => x.name === cleanName(str(req.name)));
      if (!m) return no(`No crew member called "${str(req.name)}". desk crew list shows them.`);
      const text = str(req.text).trim();
      if (!text) return no("Nothing to send.");
      return followUp(crew, m, text);
    }
    case "read": {
      const m = crew.members.find((x) => x.name === cleanName(str(req.name)));
      if (!m) return no(`No crew member called "${str(req.name)}".`);
      const chat = m.chatId ? chats()[m.chatId] : undefined;
      if (!chat) return ok(m.state === "queued" ? `${m.name} hasn't started yet.` : `${m.name}'s chat isn't open (Desk restarted). desk crew send resumes it.`);
      if (req.full) {
        const path = await invoke<string>("desk_cli_crew_file", { lead: crew.leadId.replace(/[^A-Za-z0-9-]/g, "-").slice(0, 64), name: m.name, text: transcript(chat) });
        return ok(`Whole conversation: ${path}`);
      }
      return ok(clip(lastAnswer(chat.items), 7000) || `${m.name} hasn't answered yet.`);
    }
    case "stop": {
      const m = crew.members.find((x) => x.name === cleanName(str(req.name)));
      if (!m) return no(`No crew member called "${str(req.name)}".`);
      if (m.state === "queued") { patchMember(crew.leadId, m.name, { state: "stopped" }); return ok(`${m.name} won't start.`); }
      if (m.chatId) stop(m.chatId);
      return ok(`Stopping ${m.name}.`);
    }
    case "report": {
      const text = clip(str(req.text).split("\n")[0], 160);
      patchCrew(crew.leadId, () => ({ status: text }));
      return ok("Noted.");
    }
    default:
      return no("Unknown crew command. Try desk --help.");
  }
}

function spawn(crew: Crew, req: Record<string, unknown>): Answer {
  const name = cleanName(str(req.name));
  if (!name) return no("Give it a short --name (letters, digits, dashes).");
  if (crew.members.some((m) => m.name === name)) return no(`There's already a crew member called ${name}. Use desk crew send ${name} -- "…" to give it more.`);
  if (crew.members.length >= MAX_MEMBERS) return no(`A crew has at most ${MAX_MEMBERS} members.`);
  const picked = resolveSeat(crew.roles, { role: str(req.role), agent: str(req.agent), account: str(req.account), model: str(req.model), effort: str(req.effort) });
  if (typeof picked === "string") return no(picked);
  const agent = picked.agent.toLowerCase() as Agent;
  if (!AGENTS.includes(agent)) return no(`Unknown agent "${picked.agent}". Use one of: ${AGENTS.join(", ")}.`);
  const readonly = req.readonly === true || crew.permission === "readonly";
  // Desk can only enforce read-only for Claude Code (plan) and Codex (read-only sandbox).
  if (readonly && isAcpAgent(agent)) return no(`${label(agent)} can't be held to read-only by Desk. Use claude or codex for read-only work.`);
  const project = desk().projects.find((p) => p.id === crew.projectId);
  if (!project || project.untrusted || untrustedPath(project.path)) return no("Crews only run in projects the user trusts.");
  // The user picked a role's account themselves, so it needn't be one the lead may choose from.
  const account = picked.seat
    ? desk().accounts.find((a) => a.id === picked.account && a.kind === agent) ?? `The account the user chose for the ${picked.role} is gone. Ask the user to start a new crew.`
    : pickAccount(crew, agent, picked.account);
  if (typeof account === "string") return no(account);
  const task = str(req.text).trim();
  if (!task) return no("What should it do? Put the task after --.");
  const member: CrewMember = {
    name, chatId: null, tool: agent, accountId: account.id, model: picked.model, effort: picked.effort, readonly: req.readonly === true,
    ...(picked.role ? { role: picked.role } : {}), ...(picked.seat ? { pinned: true } : {}),
    task, state: "queued", branch: null, sessionId: null, cwd: null, projectId: null, startedAt: Date.now(), updatedAt: Date.now(),
  };
  patchCrew(crew.leadId, (c) => ({ members: [...c.members, member] }));
  const started = pump(crew.leadId).includes(name);
  return ok(started
    ? `Started ${name} (${label(agent)}, ${account.name})${member.readonly ? ", read-only" : " on its own branch"}. End your turn; Desk will message you when crew finish.`
    : `Queued ${name}: ${crew.maxParallel} crew are already working. It starts when one finishes.`);
}

/** Starts queued members while there are free slots. Returns who started. */
function pump(leadId: string): string[] {
  const crew = crews()[leadId];
  if (!crew) return [];
  const go = startable(crew.members, crew.maxParallel);
  for (const m of go) launch(crew, m);
  return go.map((m) => m.name);
}

function launch(crew: Crew, m: CrewMember) {
  const account = desk().accounts.find((a) => a.id === m.accountId) ?? projectAccount(desk().accounts, desk().projects.find((p) => p.id === crew.projectId), m.tool);
  const readonly = m.readonly || crew.permission === "readonly";
  const chatId = newBackgroundChat(crew.projectId, m.tool, account, {
    title: m.name,
    crew: { role: "member", leadId: crew.leadId, name: m.name },
    mode: memberMode(m.tool, crew.permission, m.readonly),
    // Each member edits its own worktree and branch, so parallel work never collides.
    worktree: !readonly,
    branchHint: `crew/${m.name}`,
    ...memberChoice(m),
  });
  if (!chatId) { patchMember(crew.leadId, m.name, { state: "failed" }); return; }
  patchMember(crew.leadId, m.name, { chatId, state: "starting" });
  void send(chatId, m.task);
}

/** A follow-up for a member: sent now, queued behind its turn, or (after a restart) resumed. */
function followUp(crew: Crew, m: CrewMember, text: string): Answer {
  let chat = m.chatId ? chats()[m.chatId] : undefined;
  if (!chat && m.state === "queued") {
    patchMember(crew.leadId, m.name, { task: `${m.task}\n\n${text}` });
    return ok(`${m.name} hasn't started; added to its task.`);
  }
  if (!chat) {
    // Reopen its saved conversation where it left off.
    const chatId = memberChat(crew.leadId, m.name);
    if (!chatId) return no(`Can't reopen ${m.name}: it has no saved conversation.`);
    chat = chats()[chatId];
  }
  if (chat.status !== "idle") {
    enqueue(chat.id, text);
    return ok(`${m.name} is busy; it gets this when its turn ends.`);
  }
  patchMember(crew.leadId, m.name, { state: "starting" });
  void send(chat.id, text);
  return ok(`Sent to ${m.name}.`);
}

function transcript(chat: Chat) {
  return chat.items.map((i) => {
    switch (i.kind) {
      case "user": return `## User\n\n${i.text}`;
      case "assistant": return `## ${chat.title}\n\n${i.text}`;
      case "tool": return `- ${i.name}: ${i.summary}${i.state === "error" ? " (failed)" : ""}`;
      case "approval": return `- Asked to use ${i.tool}: ${i.summary} (${i.state})`;
      case "notice": return `> ${i.text}`;
    }
  }).join("\n\n");
}

async function views(crew: Crew): Promise<MemberView[]> {
  return Promise.all(crew.members.map(async (member) => {
    const chat = member.chatId ? chats()[member.chatId] : undefined;
    let changes: string | undefined;
    if (chat && member.branch) {
      const status = await ipc.gitStatus(chat.cwd).catch(() => null);
      if (status?.changes.length) changes = `${status.changes.length} uncommitted file${status.changes.length === 1 ? "" : "s"}`;
    }
    const asking = chat?.items.find((i) => i.kind === "approval" && i.state === "pending");
    return { member, answer: chat ? lastAnswer(chat.items) : "", changes, asking: asking?.kind === "approval" ? `${asking.tool}: ${asking.summary}` : undefined };
  }));
}

// Watching the crew and waking the lead

/** Members whose news the lead hasn't had yet, per lead. */
const pending = new Map<string, Set<string>>();
const firstPending = new Map<string, number>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
/** Wait this long after news for more, so near-simultaneous finishes make one report. */
const BATCH_MS = 2500;
/** But never hold news longer than this while other crew are still working. */
const MAX_HOLD_MS = 45_000;

function note(leadId: string, name: string) {
  const set = pending.get(leadId) ?? new Set();
  set.add(name);
  pending.set(leadId, set);
  if (!firstPending.has(leadId)) firstPending.set(leadId, Date.now());
  schedule(leadId);
}

function schedule(leadId: string) {
  clearTimeout(timers.get(leadId));
  timers.set(leadId, setTimeout(() => void flush(leadId), BATCH_MS));
}

async function flush(leadId: string) {
  const crew = crews()[leadId];
  const names = pending.get(leadId);
  if (!crew || !names?.size) return;
  const lead = chats()[leadId];
  if (!lead) return; // Held until the lead's chat is open again.
  const stillWorking = crew.members.some((m) => busy(m.state) && m.state !== "waiting" && !names.has(m.name)) || crew.members.some((m) => m.state === "queued");
  const held = Date.now() - (firstPending.get(leadId) ?? Date.now());
  if (stillWorking && held < MAX_HOLD_MS && crew.members.filter((m) => names.has(m.name)).every((m) => m.state !== "failed")) {
    // Others will finish soon; one report beats several wake-ups.
    timers.set(leadId, setTimeout(() => void flush(leadId), Math.min(BATCH_MS * 4, MAX_HOLD_MS - held)));
    return;
  }
  pending.delete(leadId);
  firstPending.delete(leadId);
  const all = await views(crew);
  const changed = all.filter((v) => names.has(v.member.name));
  enqueue(leadId, reportText(changed, all, label));
  sendNext(leadId);
}

/** Follows every member's chat: state, branch and session, news for the lead, free slots. */
function sync() {
  const all = chats();
  for (const crew of Object.values(crews())) {
    let freed = false;
    for (const m of crew.members) {
      if (!m.chatId) continue;
      const chat = all[m.chatId];
      const state = stateOf(chat, m.state);
      const branch = chat && chat.cwd !== desk().projects.find((p) => p.id === crew.projectId)?.path ? desk().projects.find((p) => p.id === chat.projectId)?.branch ?? m.branch : m.branch;
      const patch: Partial<CrewMember> = {};
      if (state !== m.state) patch.state = state;
      if (chat && branch !== m.branch) patch.branch = branch ?? null;
      if (chat && chat.sessionId !== m.sessionId) patch.sessionId = chat.sessionId;
      if (chat && chat.cwd !== m.cwd) patch.cwd = chat.cwd;
      if (chat && chat.projectId !== m.projectId) patch.projectId = chat.projectId;
      if (Object.keys(patch).length) patchMember(crew.leadId, m.name, patch);
      if (state !== m.state) {
        if (settled(state)) note(crew.leadId, m.name);
        if (busy(m.state) && !busy(state)) freed = true;
      }
    }
    if (freed) pump(crew.leadId);
    const lead = all[crew.leadId];
    // Its tab was closed before anything was said.
    if (!lead && crew.fresh) { endCrew(crew.leadId); continue; }
    if (lead?.items.length && crew.fresh) patchCrew(crew.leadId, () => ({ fresh: undefined }));
    // The lead's session id arrives with its first turn (Codex, ACP).
    if (lead && lead.sessionId && lead.sessionId !== crew.leadSession) patchCrew(crew.leadId, () => ({ leadSession: lead.sessionId }));
  }
  bindReopened();
}

/** A lead reopened from History after a restart gets its crew back, with a new token. */
function bindReopened() {
  const saved = Object.values(crews()).filter((c) => c.leadId.startsWith("saved:"));
  if (!saved.length) return;
  for (const chat of Object.values(chats())) {
    if (chat.crew || !chat.sessionId) continue;
    const crew = saved.find((c) => c.leadTool === chat.tool && c.leadSession === chat.sessionId);
    if (!crew) continue;
    useChats.getState().patch(chat.id, { crew: { role: "lead" } });
    useCrews.setState((s) => {
      const rest = { ...s.crews };
      delete rest[crew.leadId];
      return { crews: { ...rest, [chat.id]: { ...crew, leadId: chat.id, token: newToken() } } };
    });
    const interrupted = crew.members.filter((m) => m.state === "interrupted").map((m) => m.name);
    if (interrupted.length) enqueue(chat.id, `<crew-report>\nDesk restarted. Interrupted: ${interrupted.join(", ")}. desk crew send <name> -- "continue" resumes one.\n</crew-report>`);
  }
}

/** The crew a chat belongs to, as lead or member. */
export function crewFor(chatId: string | null | undefined): Crew | undefined {
  if (!chatId) return undefined;
  const chat = chats()[chatId];
  if (chat?.crew?.role === "member") return crews()[chat.crew.leadId];
  return crews()[chatId];
}

/** Forgets a crew (the board's close button). Its chats stay open. */
export function endCrew(leadId: string) {
  for (const m of crews()[leadId]?.members ?? []) if (m.chatId && chats()[m.chatId]?.status !== "idle") stop(m.chatId);
  // Their chats become ordinary chats again (listed, closable).
  for (const id of [leadId, ...(crews()[leadId]?.members ?? []).map((m) => m.chatId)]) if (id && chats()[id]) useChats.getState().patch(id, { crew: undefined });
  useCrews.setState((s) => {
    const rest = { ...s.crews };
    delete rest[leadId];
    return { crews: rest };
  });
  pending.delete(leadId);
}

/** Main window only: keeps crews in step with their chats and saved. */
export function watchCrews() {
  const off = useChats.subscribe(sync);
  let last = "";
  const save = () => {
    const list = Object.values(crews()).filter((c) => c.leadSession && !c.fresh);
    const text = JSON.stringify(Object.fromEntries(list.map((c) => [c.leadId, { ...c, token: "" }])));
    if (text === last) return;
    last = text;
    try { localStorage.setItem(STORE_KEY, text); } catch { /* Only a convenience. */ }
  };
  const offSave = useCrews.subscribe(save);
  sync();
  return () => { off(); offSave(); };
}
