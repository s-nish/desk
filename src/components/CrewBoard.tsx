import { useEffect, useState } from "react";
import { CircleAlert, CircleCheck, CircleDashed, CircleX, GitBranch, LoaderCircle, MessageSquare, Square, Users, X } from "lucide-react";
import { TOOL_LABEL, useDesk } from "../store";
import { rootProject } from "../actions";
import { stop, useChats } from "../chat";
import { endCrew, useCrews, type Crew, type CrewMember } from "../crew";
import { ToolLogo } from "./ToolLogo";
import type { Project } from "../types";

type Group = { id: string; label: string; states: CrewMember["state"][] };
const GROUPS: Group[] = [
  { id: "needs", label: "Needs you", states: ["waiting"] },
  { id: "running", label: "Running", states: ["starting", "running", "queued"] },
  { id: "done", label: "Done", states: ["done"] },
  { id: "other", label: "Stopped", states: ["failed", "stopped", "interrupted"] },
];

function since(ms: number) {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h`;
}

function openChat(chatId: string | null) {
  if (!chatId) return;
  const desk = useDesk.getState();
  if (desk.preferences.uiMode !== "chat") desk.setPreferences({ uiMode: "chat" });
  useChats.getState().select(chatId);
  const chat = useChats.getState().chats[chatId];
  if (chat) desk.selectProject(chat.projectId);
}

/** The crews working in a project: what needs you, what's running, what's done. */
export function CrewBoard({ project }: { project: Project }) {
  const root = rootProject(project);
  const crews = useCrews((s) => s.crews);
  const activeChat = useChats((s) => s.activeId);
  const list = Object.values(crews).filter((c) => c.projectId === root.id).sort((a, b) => b.createdAt - a.createdAt);
  // Ticks the elapsed times.
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 5000); return () => clearInterval(t); }, []);
  if (!list.length) {
    return <div className="crew-board is-empty">
      <Users size={18} />
      <p>No crew in {root.name} yet.</p>
      <button className="btn" onClick={() => useDesk.getState().setModal({ kind: "crew", projectId: root.id })}>New crew <kbd>⇧⌘D</kbd></button>
    </div>;
  }
  return <div className="crew-board">{list.map((crew) => <CrewCard key={crew.leadId} crew={crew} active={activeChat === crew.leadId || crew.members.some((m) => m.chatId === activeChat)} />)}</div>;
}

function CrewCard({ crew, active }: { crew: Crew; active: boolean }) {
  const lead = useChats((s) => s.chats[crew.leadId]);
  const leadBusy = lead && lead.status !== "idle";
  const title = lead?.title.replace(/^Crew: /, "") ?? "Crew (reopen the lead from History)";
  return <section className={"crew-card" + (active ? " is-active" : "")}>
    <header className="crew-card-head">
      <button className="crew-lead" onClick={() => openChat(lead ? crew.leadId : null)} disabled={!lead} title="Open the lead's chat">
        <ToolLogo tool={crew.leadTool} size={14} />
        <span><strong>{title}</strong><small>{leadBusy ? <><LoaderCircle size={10} className="is-spinning" /> Lead is thinking</> : crew.status || "Lead is waiting for the crew"}</small></span>
      </button>
      <button className="icon-btn" aria-label="Forget this crew" title="Forget this crew (stops running crew; chats stay open)" onClick={() => useDesk.getState().setModal({ kind: "confirm", title: "Forget this crew?", body: "Running crew members are stopped. Their chats, branches and worktrees stay.", confirm: "Forget crew", danger: true, onConfirm: () => endCrew(crew.leadId) })}><X size={13} /></button>
    </header>
    {crew.members.length === 0 && <p className="crew-note">The lead is planning. Crew show up here as it starts them.</p>}
    {GROUPS.map((g) => {
      const members = crew.members.filter((m) => g.states.includes(m.state));
      if (!members.length) return null;
      return <div key={g.id} className={"crew-group is-" + g.id}>
        <h4>{g.label} <span>{members.length}</span></h4>
        {members.map((m) => <MemberRow key={m.name} member={m} />)}
      </div>;
    })}
  </section>;
}

function MemberRow({ member: m }: { member: CrewMember }) {
  const chat = useChats((s) => (m.chatId ? s.chats[m.chatId] : undefined));
  const asking = chat?.items.find((i) => i.kind === "approval" && i.state === "pending");
  const Icon = m.state === "waiting" ? CircleAlert : m.state === "done" ? CircleCheck : m.state === "failed" ? CircleX : m.state === "queued" ? CircleDashed : m.state === "stopped" || m.state === "interrupted" ? Square : LoaderCircle;
  return <div className={"crew-member is-" + m.state} role="button" tabIndex={0} onClick={() => openChat(m.chatId)} onKeyDown={(e) => e.key === "Enter" && openChat(m.chatId)} title={`${m.task}\n\nClick to open its chat`}>
    <Icon size={13} className={"crew-member-icon" + (m.state === "running" || m.state === "starting" ? " is-spinning" : "")} />
    <span className="crew-member-main">
      <span className="crew-member-name"><ToolLogo tool={m.tool} size={11} /><strong>{m.name}</strong><small>{TOOL_LABEL[m.tool]}</small></span>
      {asking?.kind === "approval" ? <small className="crew-member-ask">Wants {asking.tool}: {asking.summary}</small>
        : <small className="crew-member-task">{m.task.split("\n")[0]}</small>}
      {m.branch && <small className="crew-member-branch"><GitBranch size={10} />{m.branch}</small>}
    </span>
    <span className="crew-member-side">
      <small>{since(m.startedAt)}</small>
      {(m.state === "running" || m.state === "starting" || m.state === "waiting") && m.chatId && <button className="icon-btn" aria-label={`Stop ${m.name}`} title="Stop" onClick={(e) => { e.stopPropagation(); stop(m.chatId!); }}><Square size={10} /></button>}
      {m.chatId && <MessageSquare size={11} className="crew-member-open" />}
    </span>
  </div>;
}
