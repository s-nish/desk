import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUp, Check, ChevronDown, CircleAlert, CircleCheck, CircleDashed, CircleX, Compass, ExternalLink, GitBranch, GitMerge, Square, Users, X } from "lucide-react";
import { TOOL_LABEL, useDesk } from "../store";
import { mergeWorktree, rootProject } from "../actions";
import { ipc } from "../ipc";
import { answer, enqueue, send, stop, useChats, type Chat } from "../chat";
import { endCrew, openCrew, peek, peekMember, resumeMember, setCrewPermission, useCrewActivity, useCrewName, useCrewPeek, useCrews, type Crew, type CrewMember } from "../crew";
import { CREW_PERMISSION_LABEL } from "../crewCore";
import { openMenu } from "./Menu";
import { petFor } from "../crewPets";
import { PetIcon, PetTile } from "./CrewPet";
import { DotLoader } from "./DotLoader";
import { ToolLogo } from "./ToolLogo";
import { Item } from "./Chat";
import type { Project } from "../types";

type State = CrewMember["state"];
const GROUPS: { id: string; label: string; states: State[] }[] = [
  { id: "needs", label: "Needs you", states: ["waiting"] },
  { id: "running", label: "Running", states: ["starting", "running", "queued"] },
  { id: "done", label: "Done", states: ["done"] },
  { id: "other", label: "Stopped", states: ["failed", "stopped", "interrupted"] },
];
const ROLE_LABEL = { coder: "Coder", reviewer: "Reviewer" };
const STATE_LABEL: Record<State, string> = { queued: "Queued", starting: "Starting", running: "Working", waiting: "Needs you", done: "Done", failed: "Failed", stopped: "Stopped", interrupted: "Interrupted" };

function since(ms: number) {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h`;
}

/** Opens a chat in its own tab (the peek's "open" button, the lead). */
export function openChatTab(chatId: string | null) {
  if (!chatId) return;
  const desk = useDesk.getState();
  if (desk.preferences.uiMode !== "chat") desk.setPreferences({ uiMode: "chat" });
  useChats.getState().select(chatId);
  const chat = useChats.getState().chats[chatId];
  if (chat) desk.selectProject(chat.projectId);
}

export function confirmRemoveCrew(crew: Crew, name: string) {
  useDesk.getState().setModal({ kind: "confirm", title: `Remove “${name}”?`, body: "Running crew members are stopped. Saved conversations, branches and worktrees stay.", confirm: "Remove crew", danger: true, onConfirm: () => endCrew(crew.leadId) });
}

export function StateIcon({ state, size = 13 }: { state: State; size?: number }) {
  if (state === "running" || state === "starting") return <span className="crew-state-icon is-running"><DotLoader size={size} /></span>;
  const Icon = state === "waiting" ? CircleAlert : state === "done" ? CircleCheck : state === "failed" ? CircleX : state === "queued" ? CircleDashed : Square;
  return <Icon size={size} className={"crew-state-icon is-" + state} />;
}

/** What a member is doing right now, in a few words. */
function activity(chat: Chat | undefined, m: CrewMember) {
  if (!chat) return m.state === "queued" ? "Waits for a free slot" : m.task.split("\n")[0];
  if (chat.status === "starting") return chat.items.some((i) => i.id === "worktree") ? "Making its worktree…" : "Starting…";
  const last = chat.items[chat.items.length - 1];
  if (chat.status === "running") {
    if (last?.kind === "tool" && last.state === "running") return `${last.name} ${last.summary}`.trim();
    if (last?.kind === "assistant" && last.streaming) return "Writing…";
    return "Thinking…";
  }
  for (let i = chat.items.length - 1; i >= 0; i--) {
    const it = chat.items[i];
    if (it.kind === "assistant") return it.text.replace(/[#*`_>]/g, "").trim().split("\n")[0];
  }
  return m.task.split("\n")[0];
}

/** +added −deleted across the member's worktree, against where it started. */
function useStat(m: CrewMember) {
  const project = useDesk((s) => s.projects.find((p) => p.id === m.projectId));
  const [stat, setStat] = useState<[number, number, number] | null>(null);
  const base = project?.worktreeOf ? project.base : undefined;
  useEffect(() => {
    if (!project || !base) return;
    let live = true;
    const read = () => void ipc.gitBranchStat(project.path, base).then((s) => live && setStat(s)).catch(() => {});
    read();
    const t = m.state === "running" ? setInterval(read, 15_000) : undefined;
    return () => { live = false; clearInterval(t); };
  }, [project?.path, base, m.state, m.updatedAt]);
  return { stat, project: project?.worktreeOf ? project : undefined };
}

function Stat({ stat }: { stat: [number, number, number] | null }) {
  if (!stat || !stat[0]) return null;
  return <span className="crew-stat"><b className="is-add">+{stat[1]}</b><b className="is-del">−{stat[2]}</b><small>{stat[0]} file{stat[0] === 1 ? "" : "s"}</small></span>;
}

// The board

/** The crews working in a project, or one member's chat when peeking. */
export function CrewBoard({ project }: { project: Project }) {
  const root = rootProject(project);
  const crews = useCrews((s) => s.crews);
  const peekId = useCrewPeek((s) => s.chatId);
  const peeked = useChats((s) => (peekId ? s.chats[peekId] : undefined));
  const activeChat = useChats((s) => s.activeId);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 5000); return () => clearInterval(t); }, []);
  if (peeked?.crew?.role === "member") return <Peek chat={peeked} />;
  const list = Object.values(crews).filter((c) => c.projectId === root.id).sort((a, b) => b.createdAt - a.createdAt);
  if (!list.length) {
    return <div className="crew-board is-empty">
      <Users size={18} />
      <p>No crew in {root.name} yet.</p>
      <button className="btn" onClick={() => useDesk.getState().setModal({ kind: "crew", projectId: root.id })}>New crew <kbd>⇧⌘D</kbd></button>
    </div>;
  }
  return <div className="crew-board">{list.map((crew) => <CrewCard key={crew.leadId} crew={crew} active={activeChat === crew.leadId} />)}</div>;
}

function CrewCard({ crew, active }: { crew: Crew; active: boolean }) {
  const lead = useChats((s) => s.chats[crew.leadId]);
  const name = useCrewName(crew);
  const leadBusy = lead && lead.status !== "idle";
  const done = crew.members.filter((m) => m.state === "done").length;
  const needs = crew.members.filter((m) => m.state === "waiting").length;
  const total = crew.members.filter((m) => m.state !== "stopped").length;
  return <section className={"crew-card" + (active ? " is-active" : "")}>
    <header className="crew-card-head">
      <button className="crew-lead" onClick={() => openCrew(crew.leadId)} title={`Open the lead's chat (${TOOL_LABEL[crew.leadTool]})`}>
        <PetIcon pet={petFor(crew.icon, crew.id ?? crew.leadId)} />
        <span><strong>{name}</strong><small>{leadBusy ? <><DotLoader size={10} />Lead is thinking</> : crew.fresh ? "Not started yet" : crew.status || (crew.members.length ? "Lead waits for the crew" : "Ready")}</small></span>
      </button>
      {crew.permission === "readonly"
        ? <span className="crew-permission" title="This crew was made read-only, so it stays that way">{CREW_PERMISSION_LABEL.readonly}</span>
        : <button className="crew-permission" aria-label={`Permissions: ${CREW_PERMISSION_LABEL[crew.permission]}`} title="What the lead and crew may do. Read-only members stay read-only." onClick={(e) => openMenu(e.currentTarget, (["full", "auto", "ask"] as const).map((p) => ({ label: CREW_PERMISSION_LABEL[p], checked: p === crew.permission, onSelect: () => setCrewPermission(crew.leadId, p) })))}>
          {CREW_PERMISSION_LABEL[crew.permission]}<ChevronDown size={11} />
        </button>}
      <button className="icon-btn" aria-label="Remove this crew" title="Remove this crew" onClick={() => confirmRemoveCrew(crew, name)}><X size={13} /></button>
    </header>
    {total > 0 && <div className="crew-progress" title={`${done} of ${total} done`}>
      <span className="crew-progress-bar"><i style={{ width: `${(done / total) * 100}%` }} /></span>
      <small>{done}/{total} done{needs ? <> · <b>{needs} need{needs === 1 ? "s" : ""} you</b></> : null}</small>
    </div>}
    {crew.members.length === 0 && <p className="crew-note">{crew.fresh ? "Tell the lead what you need. Its crew shows up here." : "Crew show up here when the lead starts them."}</p>}
    {GROUPS.map((g) => {
      const members = crew.members.filter((m) => g.states.includes(m.state));
      if (!members.length) return null;
      return <div key={g.id} className={"crew-group is-" + g.id}>
        <h4>{g.label}<span>{members.length}</span></h4>
        {members.map((m) => <MemberRow key={m.name} member={m} leadId={crew.leadId} />)}
      </div>;
    })}
  </section>;
}

function MemberRow({ member: m, leadId }: { member: CrewMember; leadId: string }) {
  const chat = useChats((s) => (m.chatId ? s.chats[m.chatId] : undefined));
  const asking = chat?.items.find((i) => i.kind === "approval" && i.state === "pending");
  const { stat, project } = useStat(m);
  const canResume = (m.state === "interrupted" || m.state === "stopped" || m.state === "failed") && !!m.sessionId;
  return <div className={"crew-member is-" + m.state} role="button" tabIndex={0} onClick={() => peekMember(leadId, m.name)} onKeyDown={(e) => e.key === "Enter" && peekMember(leadId, m.name)} title={`${m.task}\n\nClick to see its chat`}>
    <StateIcon state={m.state} />
    <span className="crew-member-main">
      <span className="crew-member-name"><ToolLogo tool={m.tool} size={11} /><strong>{m.name}</strong><small>{m.role ? ROLE_LABEL[m.role] : TOOL_LABEL[m.tool]}</small><span className="crew-grow" /><small className="crew-time">{since(m.startedAt)}</small></span>
      {asking?.kind === "approval" && chat ? (
        <span className="crew-ask" onClick={(e) => e.stopPropagation()}>
          <small>Wants to use <b>{asking.tool}</b>{asking.summary ? `: ${asking.summary}` : ""}</small>
          <span className="crew-ask-actions">
            <button className="btn is-small" onClick={() => answer(chat.id, asking.id, false)}>Deny</button>
            <button className="btn is-small is-primary" onClick={() => answer(chat.id, asking.id, true)}><Check size={11} />Allow</button>
          </span>
        </span>
      ) : <small className="crew-activity">{activity(chat, m)}</small>}
      {(m.branch || stat || canResume) && <span className="crew-member-foot">
        {m.branch && <small className="crew-branch"><GitBranch size={10} />{m.branch}</small>}
        <Stat stat={stat} />
        {canResume && <span className="crew-row-actions" onClick={(e) => e.stopPropagation()}>
          <button className="btn is-small" onClick={() => resumeMember(leadId, m.name)}>Resume</button>
        </span>}
        {m.state === "done" && project && <span className="crew-row-actions" onClick={(e) => e.stopPropagation()}>
          <button className="btn is-small" onClick={() => { const d = useDesk.getState(); d.selectProject(project.id); d.setLayout({ panel: "git" }); }}>Review</button>
          <button className="btn is-small" onClick={() => mergeWorktree(project)}><GitMerge size={11} />Merge</button>
        </span>}
      </span>}
    </span>
  </div>;
}

// Peek: one crew member's chat in the panel, without leaving the lead

function Peek({ chat }: { chat: Chat }) {
  const crew = useCrews((s) => (chat.crew?.role === "member" ? s.crews[chat.crew.leadId] : undefined));
  const member = crew?.members.find((m) => m.chatId === chat.id);
  const scroller = useRef<HTMLDivElement>(null);
  const [text, setText] = useState("");
  const { stat, project } = useStat(member ?? ({ projectId: chat.projectId, state: "done", updatedAt: 0 } as CrewMember));
  useLayoutEffect(() => { const el = scroller.current; if (el) el.scrollTop = el.scrollHeight; }, [chat.items.length, chat.status]);
  const say = () => {
    const t = text.trim();
    if (!t) return;
    if (chat.status === "idle") void send(chat.id, t); else enqueue(chat.id, t);
    setText("");
  };
  const busy = chat.status !== "idle";
  return <div className="crew-peek">
    <header className="crew-peek-head">
      <button className="icon-btn" aria-label="Back to the crew" title="Back to the crew" onClick={() => peek(null)}><ArrowLeft size={14} /></button>
      <ToolLogo tool={chat.tool} size={13} />
      <span className="crew-peek-title"><strong>{member?.name ?? chat.title}</strong><small>{member && <StateIcon state={member.state} size={10} />}{member ? STATE_LABEL[member.state] : TOOL_LABEL[chat.tool]}{member?.branch ? ` · ${member.branch}` : ""}</small></span>
      {busy && <button className="icon-btn" aria-label="Stop" title="Stop" onClick={() => stop(chat.id)}><Square size={11} /></button>}
      <button className="icon-btn" aria-label="Open in a tab" title="Open in a tab" onClick={() => openChatTab(chat.id)}><ExternalLink size={13} /></button>
    </header>
    {(stat || (member?.state === "done" && project)) && <div className="crew-peek-bar">
      <Stat stat={stat} />
      {member?.state === "done" && project && <span className="crew-row-actions">
        <button className="btn is-small" onClick={() => { const d = useDesk.getState(); d.selectProject(project.id); d.setLayout({ panel: "git" }); }}>Review</button>
        <button className="btn is-small" onClick={() => mergeWorktree(project)}><GitMerge size={11} />Merge</button>
      </span>}
    </div>}
    <div className="crew-peek-scroll" ref={scroller}>
      <div className="chat-thread is-peek">
        {chat.items.map((item) => (item.kind === "approval" && item.state === "allowed") ? null : <Item key={item.id} item={item} chat={chat} />)}
        {busy && <p className="chat-working"><DotLoader />{member ? activity(chat, member) : "Working…"}</p>}
      </div>
    </div>
    <form className="crew-peek-say" onSubmit={(e) => { e.preventDefault(); say(); }}>
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder={`Tell ${member?.name ?? "it"} something${busy ? " (sent after this turn)" : ""}`} aria-label="Message this crew member" />
      <button className="icon-btn" aria-label="Send" disabled={!text.trim()}><ArrowUp size={13} /></button>
    </form>
  </div>;
}

// The start of the lead's chat

/** Desk's hello, above the conversation. It isn't a message, so it costs nothing to show. */
export function CrewGreeting({ leadId, project }: { leadId: string; project: Project }) {
  const crew = useCrews((s) => s.crews[leadId]);
  const { busy } = useCrewActivity(crew);
  const { coder, reviewer } = crew?.roles ?? {};
  const team = [coder && `${TOOL_LABEL[coder.tool]} writes the changes`, reviewer && `${TOOL_LABEL[reviewer.tool]} reviews them`].filter(Boolean).join(" and ");
  return <div className="crew-hello">
    {crew ? <PetTile pet={petFor(crew.icon, crew.id ?? leadId)} busy={busy} tool={crew.leadTool} /> : <span className="crew-tile"><Compass size={14} /></span>}
    <div>
      <p><strong>Hi! I'm your crew lead for {project.name}.</strong></p>
      <p>Tell me what you'd like to build, fix or look into, or just ask a question. I'll plan the work, share it out to the crew and report back here.{team ? ` ${team}.` : ""}</p>
    </div>
  </div>;
}

// The strip above the lead's composer

/** One pill per crew member, on the lead's screen. A click peeks at it. */
export function CrewStrip({ leadId }: { leadId: string }) {
  const crew = useCrews((s) => s.crews[leadId]);
  const peekId = useCrewPeek((s) => s.chatId);
  if (!crew?.members.length) return null;
  const needs = crew.members.filter((m) => m.state === "waiting").length;
  return <div className="crew-strip" aria-label="Crew">
    <span className="crew-strip-label"><Users size={12} />Crew{needs ? <b>{needs} need{needs === 1 ? "s" : ""} you</b> : null}</span>
    {crew.members.map((m) => (
      <button key={m.name} className={"crew-pill is-" + m.state + (peekId && peekId === m.chatId ? " is-peeked" : "")} disabled={!m.chatId && !m.sessionId} onClick={() => peekMember(leadId, m.name)} title={`${m.name} · ${TOOL_LABEL[m.tool]} · ${STATE_LABEL[m.state]}\n${m.task.split("\n")[0]}`}>
        <ToolLogo tool={m.tool} size={11} /><span>{m.name}</span><StateIcon state={m.state} size={11} />
      </button>
    ))}
  </div>;
}
