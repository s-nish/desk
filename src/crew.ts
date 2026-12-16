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
import { setMode, NEW_CREW, chatExtras, claudeHistory, closeChat, codexHistory, enqueue, newBackgroundChat, newChat, openSession, send, sendNext, stop, useChats, type Chat } from "./chat";
import { AGENTS, TOOL_LABEL, limitKey, projectAccount, uid, useDesk } from "./store";
import { removeWorktreeQuietly, rootProject, untrustedPath } from "./actions";
import { discardConversation } from "./sessionActions";
import { isAcpAgent } from "./acp";
import { ipc } from "./ipc";
import {
  LOW_ROOM, MAX_MEMBERS, closeLog, leadTurnOpen, logged, oneLineText, MAX_PARALLEL, busy, pickWorker, cleanName, clip, crewUpdated, lastAnswer, leadInstructions, listText, memberChoice, leadMode, memberMode, permissionFromLead, reportText, resolveSeat, settled, startable, stateOf,
  type Crew, type CrewMember, type CrewPermission, type CrewRole, type MemberView, type Room, type CrewEvent,
} from "./crewCore";
import { freshPet, isPet, petFor } from "./crewPets";
import type { Account, Agent } from "./types";

export type { Crew, CrewMember, CrewPermission, CrewRole, CrewSeat } from "./crewCore";

const STORE_KEY = "desk-crews";
const label = (tool: Agent) => TOOL_LABEL[tool];

export const useCrews = create<{ crews: Record<string, Crew> }>(() => ({ crews: readSaved() }));

/** The crew member shown in the board's peek, by chat id (the board shows the list when none). */
export const useCrewPeek = create<{ chatId: string | null }>(() => ({ chatId: null }));

const UNTRUSTED = "Crews only run in projects you trust.";

/** Whether a crew (and one of its members) may run. Trust can change after a crew is
 *  saved, and a worktree and its project are marked separately, so each place counts. */
function trustedCrew(crew: Crew, m?: CrewMember) {
  const { projects } = useDesk.getState();
  const ids = [crew.projectId, m?.projectId, m?.chatId && useChats.getState().chats[m.chatId]?.projectId];
  const places = projects.filter((p) => ids.includes(p.id));
  const paths = [...places.map((p) => p.path), m?.cwd, m?.chatId && useChats.getState().chats[m.chatId]?.cwd];
  return !places.some((p) => p.untrusted) && !paths.some((path) => path && untrustedPath(path));
}

/** A member's chat, reopened from its saved session when it isn't open (Desk restarted,
 *  or an older build closed it). Null when there's nothing to reopen. */
export function memberChat(leadId: string, name: string): string | null {
  const crew = useCrews.getState().crews[leadId];
  const m = crew?.members.find((x) => x.name === name);
  if (!crew || !m) return null;
  if (m.chatId && useChats.getState().chats[m.chatId]) return m.chatId;
  // It would come back with the crew's permissions, which may be full access.
  if (!trustedCrew(crew, m)) return null;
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

/** Says so if a member can't run because something it uses isn't trusted. */
function refused(leadId: string, name: string) {
  const crew = useCrews.getState().crews[leadId];
  if (!crew || trustedCrew(crew, crew.members.find((m) => m.name === name))) return false;
  useDesk.getState().toast(UNTRUSTED);
  return true;
}

/** Picks an interrupted member back up where it stopped. */
export function resumeMember(leadId: string, name: string) {
  if (refused(leadId, name)) return;
  const chatId = memberChat(leadId, name);
  if (!chatId) { useDesk.getState().toast(`${name} has no saved conversation to resume.`); return; }
  const chat = useChats.getState().chats[chatId];
  if (chat && chat.status === "idle") void send(chatId, "Continue where you left off, then report what you did.");
}

/** Peeks at a member by name, reopening its chat first if needed. */
export function peekMember(leadId: string, name: string) {
  const chatId = memberChat(leadId, name);
  if (chatId) peek(chatId);
  else if (!refused(leadId, name)) useDesk.getState().toast(`${name} hasn't started yet.`);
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
      crew.log = closeLog(crew.log);
    }
    return Object.fromEntries(Object.values(saved).map((c) => {
      // Older crews have no id of their own; their lead's session was always known.
      const id = c.id ?? `${c.leadTool}:${c.leadSession}`;
      return [`saved:${id}`, { ...c, id, icon: petFor(c.icon, id).id, leadId: `saved:${id}` }];
    }));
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
  patchCrew(leadId, (c) => {
    const was = c.members.find((m) => m.name === name);
    const moved = was && patch.state && patch.state !== was.state;
    return {
      members: c.members.map((m) => (m.name === name ? { ...m, ...patch, updatedAt: Date.now() } : m)),
      ...(moved ? { log: logged(c.log, { t: Date.now(), k: "member", name, state: patch.state! }) } : {}),
    };
  });
}

/** Adds to a crew's timeline. */
function record(leadId: string, e: CrewEvent) {
  patchCrew(leadId, (c) => ({ log: logged(c.log, e) }));
}

/** Folds the timeline away or brings it back. */
export function setTimelineOpen(leadId: string, open: boolean) {
  patchCrew(leadId, () => ({ timelineClosed: open ? undefined : true }));
}

export function setGroupOpen(leadId: string, group: string, open: boolean) {
  patchCrew(leadId, (c) => {
    const rest = (c.closedGroups ?? []).filter((g) => g !== group);
    return { closedGroups: open ? (rest.length ? rest : undefined) : [...rest, group] };
  });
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
  return crew ? leadInstructions({ maxParallel: crew.maxParallel, permission: crew.permission, agents: agentsText(crew, true), roles: rolesText(crew), shared: crew.worktrees === false, byUsage: !!crew.byUsage }) : "";
};
// The lead runs `desk crew` without asking each time; everything else asks as usual.
chatExtras.claudeArgs = (chat: Chat) => (chat.crew?.role === "lead" ? ["--allowedTools", "Bash(desk crew:*)", "Bash(desk --help)"] : []);
chatExtras.writableRoots = async (chat: Chat) => {
  if (chat.crew?.role !== "lead") return [];
  const home = await deskCliHome();
  return home ? [`${home}/requests`] : [];
};

chatExtras.leadDeleted = (tool, chatId, sessionId) => {
  for (const c of Object.values(crews())) if (c.leadTool === tool && (c.leadId === chatId || (sessionId && c.leadSession === sessionId))) endCrew(c.leadId);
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
  // Most room first, so the obvious pick is the right one.
  return [...list].sort((a, b) => (headroom(b) ?? 50) - (headroom(a) ?? 50)).map((a) => {
    const left = headroom(a);
    const usage = left == null ? "" : ` (${Math.round(left)}% of 5h limit left${left < LOW_ROOM ? ", low" : ""})`;
    const mine = crew.byUsage && a.id === crew.lead?.accountId ? " [your own account]" : "";
    return short ? `${a.kind}/${a.name}${usage}${mine}` : `${a.kind.padEnd(9)} --account ${JSON.stringify(a.name)}${usage}${mine}`;
  }).join(short ? ", " : "\n");
}

const roomFor = (a: Account): Room => ({ id: a.id, kind: a.kind as Agent, left: headroom(a) });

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
  if (!crew.byUsage) return [...list].sort((a, b) => (headroom(b) ?? 50) - (headroom(a) ?? 50))[0];
  const busyOn: Record<string, number> = {};
  for (const m of crew.members) if (m.state === "queued" || m.state === "starting" || m.state === "running" || m.state === "waiting") busyOn[m.accountId] = (busyOn[m.accountId] ?? 0) + 1;
  const best = pickWorker(list.map(roomFor), crew.lead?.accountId, busyOn);
  return list.find((a) => a.id === best?.id) ?? list[0];
}

// Starting a crew

export interface CrewSetup {
  projectId: string;
  lead: { tool: Agent; accountId: string; model: string; effort: string };
  allowed: string[];
  maxParallel: number;
  permission: CrewPermission;
  roles: Crew["roles"];
  /** false: crew work in the project folder itself. */
  worktrees?: boolean;
  /** Pick accounts by 5-hour usage. */
  byUsage?: boolean;
  /** A Pet id; picked for you if there's none. */
  icon?: string;
}

/** A character for a new crew, unlike the other crews' where possible. */
export const newCrewIcon = () => freshPet(Object.values(crews()).map((c) => c.icon));

/** Opens the lead's chat (on screen). Desk greets the user there (CrewGreeting); the lead
 *  itself starts with their first message. */
export function startCrew(setup: CrewSetup) {
  const project = desk().projects.find((p) => p.id === setup.projectId);
  if (!project) return null;
  const root = rootProject(project);
  // Someone else's checkout stays read-only; a crew would get around that, so none there.
  if (root.untrusted || untrustedPath(root.path)) { desk().toast(UNTRUSTED); return null; }
  const { tool, ...seat } = setup.lead;
  const leadId = newLead(root.id, tool, seat, NEW_CREW, setup.permission);
  if (!leadId) return null;
  const chat = chats()[leadId];
  const crew: Crew = {
    id: uid(),
    leadId,
    title: NEW_CREW,
    icon: isPet(setup.icon) ? setup.icon : newCrewIcon(),
    lead: seat,
    token: newToken(),
    projectId: root.id,
    allowed: setup.allowed,
    maxParallel: Math.min(MAX_PARALLEL, Math.max(1, setup.maxParallel)),
    permission: setup.permission,
    roles: setup.roles,
    worktrees: setup.worktrees !== false,
    byUsage: !!setup.byUsage,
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

/** A lead's chat with nothing in it yet, on screen. */
function newLead(projectId: string, tool: Agent, seat: Crew["lead"], title: string, permission: CrewPermission) {
  const leadId = newChat(projectId, tool);
  if (!leadId) return null;
  useChats.getState().patch(leadId, {
    crew: { role: "lead" },
    worktree: false,
    title,
    mode: leadMode(tool, permission),
    // Set even when empty: newChat filled these in from the project's own account,
    // which may not be the lead's.
    ...(seat && desk().accounts.some((a) => a.id === seat.accountId) ? seat : {}),
  });
  return leadId;
}

/** Shows a crew's lead, opening its chat again if Desk restarted. Returns the lead's chat id. */
export function openCrew(leadId: string): string | null {
  const crew = crews()[leadId];
  const project = desk().projects.find((p) => p.id === crew?.projectId);
  if (!crew || !project) return null;
  // A chat that's already open is only shown. (History opens an untrusted one, without its crew.)
  if (!chats()[leadId] && !trustedCrew(crew)) { desk().toast(UNTRUSTED); return null; }
  if (chats()[leadId]) {
    useChats.getState().select(leadId);
    desk().selectProject(chats()[leadId].projectId);
    return leadId;
  }
  if (crew.fresh || !crew.leadSession) {
    const chatId = newLead(project.id, crew.leadTool, crew.lead, crew.title ?? NEW_CREW, crew.permission);
    if (chatId) adopt(crew, chatId);
    return chatId;
  }
  const known = Object.values(useChats.getState().sessions).flat().find((s) => s.tool === crew.leadTool && s.id === crew.leadSession);
  const account = desk().accounts.find((a) => a.id === crew.lead?.accountId);
  if (!known && crew.lead && !account) { desk().toast("The lead's account is no longer in Desk."); return null; }
  // Once its chat is added, bindReopened gives it the crew back (before any agent starts).
  return openSession({
    tool: crew.leadTool, id: crew.leadSession, prompt: null, cwd: project.path, updated: crewUpdated(crew),
    dir: (account ?? projectAccount(desk().accounts, project, crew.leadTool)).dir,
    ...known,
    title: crew.title ?? known?.title ?? "Crew",
  }, project);
}

/** Moves a crew to the chat its lead is in now, with a new token. */
function adopt(crew: Crew, chatId: string) {
  const old = crew.leadId;
  useCrews.setState((s) => {
    const rest = { ...s.crews };
    delete rest[old];
    return { crews: { ...rest, [chatId]: { ...crew, leadId: chatId, token: newToken() } } };
  });
  // Members may have been opened, and have finished, while the lead wasn't there.
  for (const m of crew.members) if (m.chatId && chats()[m.chatId]) useChats.getState().patch(m.chatId, { crew: { role: "member", leadId: chatId, name: m.name } });
  const news = pending.get(old);
  clearTimeout(timers.get(old));
  for (const map of [pending, firstPending, timers]) map.delete(old);
  for (const name of news ?? []) note(chatId, name);
}

/** Names a crew, and its lead's conversation with it. */
export function renameCrew(leadId: string, title: string) {
  const crew = crews()[leadId];
  if (!crew) return;
  patchCrew(leadId, () => ({ title }));
  if (chats()[leadId]) useChats.getState().patch(leadId, { title });
  if (crew.fresh || !crew.leadSession) return;
  desk().setPreferences({ sessionTitles: { ...desk().preferences.sessionTitles, [`${crew.leadTool}:${crew.leadSession}`]: title } });
  window.dispatchEvent(new Event("desk-sessions-changed"));
}

/** Pins a crew to the top of the sidebar, or takes it off. */
export function setCrewPinned(leadId: string, pinned: boolean) {
  if (crews()[leadId]) patchCrew(leadId, () => ({ pinned }));
}

/** Changes what a crew may do, now and for members it starts later. Read-only members, and
 *  any somewhere untrusted, keep what they have. */
function applyPermission(leadId: string, permission: CrewPermission) {
  const crew = crews()[leadId];
  if (!crew || !trustedCrew(crew)) return;
  patchCrew(leadId, () => ({ permission }));
  for (const m of crew.members) {
    const chat = m.chatId ? chats()[m.chatId] : undefined;
    const mode = memberMode(m.tool, permission, m.readonly);
    if (chat && mode && chat.mode !== mode && !m.readonly && trustedCrew(crew, m)) setMode(chat.id, mode);
  }
}

chatExtras.leadMode = (leadId, mode) => {
  const crew = crews()[leadId];
  const permission = crew && permissionFromLead(mode, crew.permission);
  if (permission) applyPermission(leadId, permission);
};

/** Sets a crew's permission from its card: the lead's and its members'. */
export function setCrewPermission(leadId: string, permission: CrewPermission) {
  const crew = crews()[leadId];
  if (!crew || crew.permission === "readonly" || permission === "readonly") return;
  if (!trustedCrew(crew)) { desk().toast(UNTRUSTED); return; }
  applyPermission(leadId, permission);
  const lead = chats()[leadId];
  const mode = leadMode(crew.leadTool, permission);
  if (lead && mode && lead.mode !== mode) setMode(leadId, mode);
}

export function setCrewIcon(leadId: string, icon: string) {
  if (isPet(icon)) patchCrew(leadId, () => ({ icon }));
}

/** What a crew is doing. It isn't busy while it waits for the user. */
export function useCrewActivity(crew: Crew | undefined) {
  const thinking = useChats((s) => { const c = crew && s.chats[crew.leadId]; return !!c && c.status !== "idle"; });
  const asking = useChats((s) => !!(crew && s.chats[crew.leadId]?.items.some((i) => i.kind === "approval" && i.state === "pending")));
  const members = crew?.members ?? [];
  const needsYou = asking || members.some((m) => m.state === "waiting");
  const busy = !needsYou && (thinking || members.some((m) => m.state === "starting" || m.state === "running"));
  return { thinking, asking, needsYou, busy };
}

/** A crew's name: its lead's chat title, open or not. */
export function useCrewName(crew: Crew) {
  return useChats((s) => s.chats[crew.leadId]?.title ?? crew.title
    ?? Object.values(s.sessions).flat().find((x) => x.tool === crew.leadTool && x.id === crew.leadSession)?.title ?? "Crew");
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
  patchCrew(crew.leadId, (c) => ({ members: [...c.members, member], log: logged(c.log, { t: member.startedAt, k: "member", name, state: "queued" }) }));
  const started = pump(crew.leadId).includes(name);
  return ok(started
    ? `Started ${name} (${label(agent)}, ${account.name})${member.readonly ? ", read-only" : crew.worktrees === false ? " in the project folder" : " on its own branch"}. End your turn; Desk will message you when crew finish.`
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
  if (!trustedCrew(crew, m)) { patchMember(crew.leadId, m.name, { state: "failed" }); return; }
  const account = desk().accounts.find((a) => a.id === m.accountId) ?? projectAccount(desk().accounts, desk().projects.find((p) => p.id === crew.projectId), m.tool);
  const readonly = m.readonly || crew.permission === "readonly";
  const chatId = newBackgroundChat(crew.projectId, m.tool, account, {
    title: m.name,
    crew: { role: "member", leadId: crew.leadId, name: m.name },
    mode: memberMode(m.tool, crew.permission, m.readonly),
    // Each member edits its own worktree and branch, so parallel work never collides,
    // unless the user chose to have the crew work in the project folder itself.
    worktree: !readonly && crew.worktrees !== false,
    branchHint: `crew/${m.name}`,
    ...memberChoice(m),
  });
  if (!chatId) { patchMember(crew.leadId, m.name, { state: "failed" }); return; }
  patchMember(crew.leadId, m.name, { chatId, state: "starting" });
  void send(chatId, m.task);
}

/** A follow-up for a member: sent now, queued behind its turn, or (after a restart) resumed. */
function followUp(crew: Crew, m: CrewMember, text: string): Answer {
  if (!trustedCrew(crew, m)) return no("Crews only run in projects the user trusts.");
  let chat = m.chatId ? chats()[m.chatId] : undefined;
  if (!chat && m.state === "queued") {
    patchMember(crew.leadId, m.name, { task: `${m.task}\n\n${text}` });
    record(crew.leadId, { t: Date.now(), k: "send", name: m.name });
    return ok(`${m.name} hasn't started; added to its task.`);
  }
  if (!chat) {
    // Reopen its saved conversation where it left off.
    const chatId = memberChat(crew.leadId, m.name);
    if (!chatId) return no(`Can't reopen ${m.name}: it has no saved conversation.`);
    chat = chats()[chatId];
  }
  record(crew.leadId, { t: Date.now(), k: "send", name: m.name });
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
  record(leadId, { t: Date.now(), k: "report", names: [...names] });
  enqueue(leadId, reportText(changed, all, label));
  sendNext(leadId);
}

/** Each lead's status last time, to see its turns start and end. */
const leadStatus = new Map<string, string>();
/** The user's last message to each lead that the timeline has. */
const lastAsk = new Map<string, string>();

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
    if (!lead) continue;
    const patch: Partial<Crew> = {};
    if (lead.items.length && crew.fresh) patch.fresh = undefined;
    if (lead.title !== crew.title) patch.title = lead.title;
    if (lead.accountId !== crew.lead?.accountId || lead.model !== crew.lead.model || lead.effort !== crew.lead.effort) patch.lead = { accountId: lead.accountId, model: lead.model, effort: lead.effort };
    // The lead's session id arrives with its first turn (Codex, ACP).
    if (lead.sessionId && lead.sessionId !== crew.leadSession) patch.leadSession = lead.sessionId;
    const before = leadStatus.get(lead.id);
    leadStatus.set(lead.id, lead.status);
    if (before && before !== lead.status) patch.updatedAt = Date.now();
    // The timeline: the lead's turns, and each message from the user (a new run).
    const events: CrewEvent[] = [];
    // Go by the log, not by the last status seen: a new lead's chat exists before its crew
    // does, so its first turn would otherwise never show.
    const turnOpen = leadTurnOpen(crews()[crew.leadId]?.log);
    if (lead.status !== "idle" && !turnOpen) {
      const now = Date.now();
      const asked = [...lead.items].reverse().find((i) => i.kind === "user");
      if (asked?.kind === "user" && !asked.text.startsWith("<crew-report>") && asked.id !== lastAsk.get(lead.id)) {
        lastAsk.set(lead.id, asked.id);
        events.push({ t: now, k: "ask", text: oneLineText(asked.text) });
      }
      events.push({ t: now, k: "lead", on: true });
    } else if (lead.status === "idle" && turnOpen) events.push({ t: Date.now(), k: "lead", on: false });
    // Against the crew as it is now: members above may have just added to its log.
    if (events.length) patchCrew(crew.leadId, (c) => ({ ...patch, log: events.reduce<CrewEvent[] | undefined>(logged, c.log) }));
    else if (Object.keys(patch).length) patchCrew(crew.leadId, () => patch);
  }
  bindReopened();
}

/** A lead reopened after a restart (from Crews or History) gets its crew back. */
function bindReopened() {
  const saved = Object.values(crews()).filter((c) => c.leadId.startsWith("saved:"));
  if (!saved.length) return;
  for (const chat of Object.values(chats())) {
    if (chat.crew || !chat.sessionId) continue;
    const crew = saved.find((c) => c.leadTool === chat.tool && c.leadSession === chat.sessionId);
    // Not where it isn't trusted: that chat stays an ordinary, restricted one.
    if (!crew || !trustedCrew(crew) || untrustedPath(chat.cwd)) continue;
    // Its own model, effort and permission, not the defaults for other chats.
    useChats.getState().patch(chat.id, { crew: { role: "lead" }, ...(chat.proc == null ? { mode: leadMode(chat.tool, crew.permission) } : {}), ...(crew.lead ? { model: crew.lead.model, effort: crew.lead.effort } : {}) });
    adopt(crew, chat.id);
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

/** Removes a crew. Its chats become ordinary ones; a lead nobody wrote to just closes. */
export function endCrew(leadId: string) {
  const unused = crews()[leadId]?.fresh;
  for (const m of crews()[leadId]?.members ?? []) if (m.chatId && chats()[m.chatId]?.status !== "idle") stop(m.chatId);
  // Their chats become ordinary chats again (listed, closable).
  for (const id of [leadId, ...(crews()[leadId]?.members ?? []).map((m) => m.chatId)]) if (id && chats()[id]) useChats.getState().patch(id, { crew: undefined });
  useCrews.setState((s) => {
    const rest = { ...s.crews };
    delete rest[leadId];
    return { crews: rest };
  });
  for (const map of [pending, firstPending, leadStatus, lastAsk]) map.delete(leadId);
  clearTimeout(timers.get(leadId));
  if (unused) closeChat(leadId);
}

/** The worktrees a crew's members made (not the project folder itself). */
export function crewWorktrees(crew: Crew) {
  const ids = new Set(crew.members.map((m) => m.projectId).filter(Boolean));
  return desk().projects.filter((p) => ids.has(p.id) && rootProject(p) !== p);
}

/** Deletes a crew with its conversations: the lead's and every member's chat close, and their
 *  transcripts go to the Trash (recoverable). Worktrees go too if asked, but never by force:
 *  one with uncommitted work stays, and so does a branch with unmerged commits. */
export async function deleteCrew(leadId: string, alsoWorktrees: boolean) {
  const crew = crews()[leadId];
  if (!crew) return;
  const project = desk().projects.find((p) => p.id === crew.projectId);
  const dirOf = (accountId?: string) => desk().accounts.find((a) => a.id === accountId)?.dir ?? null;
  const lead = chats()[leadId];
  const conversations = [
    { tool: crew.leadTool, chatId: lead ? leadId : null, id: lead?.sessionId ?? crew.leadSession, saved: lead ? !!lead.saved : !!crew.leadSession, dir: dirOf(lead?.accountId ?? crew.lead?.accountId), cwd: lead?.cwd ?? project?.path ?? "" },
    ...crew.members.filter((m) => m.chatId || m.sessionId).map((m) => {
      const c = m.chatId ? chats()[m.chatId] : undefined;
      return { tool: m.tool, chatId: m.chatId, id: c?.sessionId ?? m.sessionId, saved: c ? !!c.saved : !!m.sessionId, dir: dirOf(c?.accountId ?? m.accountId), cwd: c?.cwd ?? m.cwd ?? project?.path ?? "" };
    }),
  ];
  const trees = alsoWorktrees ? crewWorktrees(crew) : [];
  endCrew(leadId);
  let trashed = 0, failed = 0;
  for (const c of conversations) {
    const r = await discardConversation(c);
    if (r === "trashed" || r === "forgotten") trashed++;
    else if (typeof r === "object") failed++;
  }
  const kept: string[] = [];
  let removed = 0;
  for (const p of trees) {
    const r = await removeWorktreeQuietly(p);
    if (r === "removed") removed++;
    else kept.push(`${p.branch ?? p.name} (${r === "dirty" ? "uncommitted work" : r === "branch kept" ? "unmerged commits; folder removed" : "couldn't remove"})`);
  }
  const parts = [`Deleted the crew${trashed ? `; ${trashed} conversation${trashed === 1 ? "" : "s"} moved to the Trash` : ""}${removed ? `, ${removed} worktree${removed === 1 ? "" : "s"} removed` : ""}.`];
  if (kept.length) parts.push(`Kept: ${kept.join(", ")}.`);
  if (failed) parts.push(`${failed} conversation${failed === 1 ? "" : "s"} couldn't be moved to the Trash.`);
  desk().toast(parts.join(" "), failed ? "error" : "info");
}

/** Main window only: keeps crews in step with their chats and saved. */
export function watchCrews() {
  const off = useChats.subscribe(sync);
  let last = "";
  const save = () => {
    const text = JSON.stringify(Object.fromEntries(Object.values(crews()).map((c) => [c.id ?? c.leadId, { ...c, token: "" }])));
    if (text === last) return;
    last = text;
    try { localStorage.setItem(STORE_KEY, text); } catch { /* Only a convenience. */ }
  };
  const offSave = useCrews.subscribe(save);
  sync();
  return () => { off(); offSave(); };
}
