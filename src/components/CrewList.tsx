// The sidebar's Crews: every crew you've created, in any project, open or not.

import { useEffect, useState } from "react";
import { ChevronDown, Ellipsis, ExternalLink, Pencil, Pin, PinOff, Plus, Smile, Trash2, Users } from "lucide-react";
import { TOOL_LABEL, useDesk } from "../store";
import { useChats } from "../chat";
import { openCrew, peekMember, renameCrew, setCrewPinned, useCrewActivity, useCrewName, useCrewPeek, useCrews, type Crew, type CrewMember } from "../crew";
import { petFor } from "../crewPets";
import { crewLine, crewUpdated, settled } from "../crewCore";
import { ToolGlyph, shortTime } from "./Chat";
import { StateIcon, confirmRemoveCrew, openChatTab } from "./CrewBoard";
import { DotLoader } from "./DotLoader";
import { PetTile } from "./CrewPet";
import { openMenu } from "./Menu";
import type { Project } from "../types";

/** Pinned crews, at the top of the sidebar; or the rest, under Crews. */
export function CrewList({ query, pinned = false }: { query: string; pinned?: boolean }) {
  const layout = useDesk((s) => s.layout);
  const crews = useCrews((s) => s.crews);
  const projects = useDesk((s) => s.projects);
  // Keeps the times current.
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);
  const list = Object.values(crews)
    .map((crew) => ({ crew, project: projects.find((p) => p.id === crew.projectId) }))
    .filter((x): x is { crew: Crew; project: Project } => !!x.project && !!x.crew.pinned === pinned)
    .sort((a, b) => b.crew.createdAt - a.crew.createdAt);
  // Folding is remembered with the account groups' (one list of folded sidebar sections).
  const key = pinned ? "@pinned" : "@crews";
  const closed = layout.closedAccounts ?? [];
  const open = !closed.includes(key);
  if (!list.length) return null;
  return (
    <section className={"side-section crews" + (pinned ? " is-pinned" : "")}>
      <header className="side-header">
        <button className="section-toggle" aria-expanded={open} onClick={() => useDesk.getState().setLayout({ closedAccounts: open ? [...closed, key] : closed.filter((x) => x !== key) })}>
          <ChevronDown size={13} className={open ? "" : "is-collapsed"} />{pinned ? <Pin size={13} className="section-icon" /> : <Users size={13} className="section-icon" />}{pinned ? "Pinned" : "Crews"}<span className="section-count">{list.length}</span>
        </button>
        {!pinned && <button className="icon-btn" aria-label="Create a crew" title="New crew (⇧⌘D)" onClick={() => useDesk.getState().setModal({ kind: "crew" })}><Plus size={15} /></button>}
      </header>
      {open && <div className="side-scroll">
        {list.map(({ crew, project }) => <CrewEntry key={crew.id ?? crew.leadId} crew={crew} project={project} query={query} />)}
      </div>}
    </section>
  );
}

function CrewEntry({ crew, project, query }: { crew: Crew; project: Project; query: string }) {
  const name = useCrewName(crew);
  const { thinking, asking, needsYou, busy } = useCrewActivity(crew);
  const unread = useChats((s) => !!s.chats[crew.leadId]?.unread);
  const shown = useChats((s) => s.activeId);
  const peeked = useCrewPeek((s) => s.chatId);
  const active = shown === crew.leadId;
  const working = crew.members.some((m) => !settled(m.state));
  const memberShown = crew.members.some((m) => m.chatId && m.chatId === shown);
  // Open while there's something to see, until you fold it or unfold it yourself.
  const [choice, setChoice] = useState<boolean | null>(null);
  const open = choice ?? (working || active || memberShown);
  if (query && !`${name} ${project.name} ${crew.members.map((m) => m.name).join(" ")}`.toLowerCase().includes(query)) return null;

  const line = asking ? "Lead needs you" : crewLine(crew, thinking);
  const menu = () => [
    { label: "Open", icon: <ExternalLink size={14} />, onSelect: () => void openCrew(crew.leadId) },
    { separator: true as const },
    {
      label: "Rename…",
      icon: <Pencil size={14} />,
      onSelect: () => useDesk.getState().setModal({
        kind: "prompt", title: "Rename crew", label: "Name", initial: name, confirm: "Rename", select: [0, name.length],
        onSubmit: (value) => {
          const title = value.trim().split(/\s+/).join(" ");
          if (!title) return "Enter a name.";
          if (title.length > 120) return "Keep it under 120 characters.";
          renameCrew(crew.leadId, title);
        },
      }),
    },
    crew.pinned
      ? { label: "Unpin", icon: <PinOff size={14} />, onSelect: () => setCrewPinned(crew.leadId, false) }
      : { label: "Pin to top", icon: <Pin size={14} />, onSelect: () => setCrewPinned(crew.leadId, true) },
    { label: "Change icon…", icon: <Smile size={14} />, onSelect: () => useDesk.getState().setModal({ kind: "crewIcon", leadId: crew.leadId }) },
    { label: "Delete…", icon: <Trash2 size={14} />, danger: true, onSelect: () => confirmRemoveCrew(crew, name) },
  ];

  return (
    <div className="crew-entry">
      <div
        className={"crew-row" + (active ? " is-active" : "")}
        role="button"
        tabIndex={0}
        title={`${name}\n${project.path}\nLed by ${TOOL_LABEL[crew.leadTool]}`}
        onClick={() => openCrew(crew.leadId)}
        onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) openCrew(crew.leadId); }}
        onContextMenu={(e) => { e.preventDefault(); openMenu({ x: e.clientX, y: e.clientY }, menu()); }}
      >
        <PetTile pet={petFor(crew.icon, crew.id ?? crew.leadId)} busy={busy} tool={crew.leadTool} />
        <span className="crew-row-main">
          <span className="crew-row-top">
            <strong>{name}</strong>
            {crew.members.length > 0 && (
              <button className={"crew-fold" + (open ? " is-open" : "")} aria-expanded={open} aria-label={`Crew of ${name}`} onClick={(e) => { e.stopPropagation(); setChoice(!open); }}><ChevronDown size={12} /></button>
            )}
            <span className="chat-row-time">{shortTime(crewUpdated(crew))}</span>
            <button className="icon-btn row-more" aria-label={`Actions for ${name}`} title="Open, rename, pin, change icon, remove" onClick={(e) => { e.stopPropagation(); openMenu(e.currentTarget, menu()); }}><Ellipsis size={14} /></button>
          </span>
          <span className="crew-row-sub">
            <span><b>{line}</b> · {project.name}</span>
            {needsYou ? <i className="chat-dot is-waiting" role="img" aria-label="Needs you" /> : busy ? <DotLoader /> : unread ? <i className="chat-dot is-unread" role="img" aria-label="New" /> : null}
          </span>
        </span>
      </div>
      {open && crew.members.length > 0 && (
        <div className="crew-tree">
          {crew.members.map((m) => <MemberEntry key={m.name} crew={crew} member={m} active={!!m.chatId && (m.chatId === shown || m.chatId === peeked)} />)}
        </div>
      )}
    </div>
  );
}

function MemberEntry({ crew, member: m, active }: { crew: Crew; member: CrewMember; active: boolean }) {
  // Its own tab if it has one, otherwise beside its lead.
  const show = () => {
    if (m.chatId && useDesk.getState().tabs.some((t) => t.id === m.chatId)) return openChatTab(m.chatId);
    const leadId = openCrew(crew.leadId);
    if (leadId) peekMember(leadId, m.name);
  };
  return (
    <div
      role="button"
      tabIndex={0}
      className={"chat-row agent-row crew-tree-row is-" + m.state + (active ? " is-active" : "")}
      title={`${m.name} · ${TOOL_LABEL[m.tool]}\n${m.task.split("\n")[0]}`}
      onClick={show}
      onKeyDown={(e) => { if (e.key === "Enter") show(); }}
    >
      <ToolGlyph tool={m.tool} />
      <span className="chat-row-title">{m.name}</span>
      {m.state === "waiting" ? <span className="chat-dot is-waiting" role="img" aria-label="Needs you" /> : <StateIcon state={m.state} size={12} />}
      <span className="crew-row-time">{shortTime(m.updatedAt)}</span>
    </div>
  );
}
