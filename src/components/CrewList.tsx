// The sidebar's Crews: every crew you've created, in any project, open or not.

import { useEffect, useState } from "react";
import { ChevronDown, Ellipsis, ExternalLink, Pencil, Plus, Trash2 } from "lucide-react";
import { TOOL_LABEL, useDesk } from "../store";
import { useChats } from "../chat";
import { openCrew, peekMember, renameCrew, useCrewName, useCrewPeek, useCrews, type Crew, type CrewMember } from "../crew";
import { crewLine, crewUpdated, settled } from "../crewCore";
import { ToolGlyph, shortTime } from "./Chat";
import { StateIcon, confirmRemoveCrew, openChatTab } from "./CrewBoard";
import { DotLoader } from "./DotLoader";
import { ToolLogo } from "./ToolLogo";
import { openMenu } from "./Menu";
import type { Project } from "../types";

export function CrewList({ query }: { query: string }) {
  const crews = useCrews((s) => s.crews);
  const projects = useDesk((s) => s.projects);
  // Keeps the times current.
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);
  const list = Object.values(crews)
    .map((crew) => ({ crew, project: projects.find((p) => p.id === crew.projectId) }))
    .filter((x): x is { crew: Crew; project: Project } => !!x.project)
    .sort((a, b) => b.crew.createdAt - a.crew.createdAt);
  if (!list.length) return null;
  return (
    <section className="side-section crews">
      <header className="side-header">
        <h2>Crews <span className="section-count">{list.length}</span></h2>
        <button className="icon-btn" aria-label="Create a crew" title="New crew (⇧⌘D)" onClick={() => useDesk.getState().setModal({ kind: "crew" })}><Plus size={15} /></button>
      </header>
      <div className="side-scroll">
        {list.map(({ crew, project }) => <CrewEntry key={crew.id ?? crew.leadId} crew={crew} project={project} query={query} />)}
      </div>
    </section>
  );
}

function CrewEntry({ crew, project, query }: { crew: Crew; project: Project; query: string }) {
  const name = useCrewName(crew);
  const thinking = useChats((s) => { const c = s.chats[crew.leadId]; return !!c && c.status !== "idle"; });
  const unread = useChats((s) => !!s.chats[crew.leadId]?.unread);
  const asking = useChats((s) => !!s.chats[crew.leadId]?.items.some((i) => i.kind === "approval" && i.state === "pending"));
  const onScreen = useChats((s) => (s.termId ? null : s.activeId));
  const chatMode = useDesk((s) => s.preferences.uiMode === "chat");
  const peeked = useCrewPeek((s) => s.chatId);
  const shown = chatMode ? onScreen : null;
  const active = shown === crew.leadId;
  const working = crew.members.some((m) => !settled(m.state));
  const memberShown = crew.members.some((m) => m.chatId && m.chatId === shown);
  // Open while there's something to see, until you fold it or unfold it yourself.
  const [choice, setChoice] = useState<boolean | null>(null);
  const open = choice ?? (working || active || memberShown);
  if (query && !`${name} ${project.name} ${crew.members.map((m) => m.name).join(" ")}`.toLowerCase().includes(query)) return null;

  const needsYou = asking || crew.members.some((m) => m.state === "waiting");
  const line = asking ? "Lead needs you" : crewLine(crew, thinking);
  const busy = !needsYou && (thinking || crew.members.some((m) => m.state === "starting" || m.state === "running"));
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
    { label: "Remove…", icon: <Trash2 size={14} />, danger: true, onSelect: () => confirmRemoveCrew(crew, name) },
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
        <span className="crew-avatar" role="img" aria-label={TOOL_LABEL[crew.leadTool]}><ToolLogo tool={crew.leadTool} size={16} /></span>
        <span className="crew-row-main">
          <span className="crew-row-top">
            <strong>{name}</strong>
            {crew.members.length > 0 && (
              <button className={"crew-fold" + (open ? " is-open" : "")} aria-expanded={open} aria-label={`Crew of ${name}`} onClick={(e) => { e.stopPropagation(); setChoice(!open); }}><ChevronDown size={12} /></button>
            )}
            <span className="chat-row-time">{shortTime(crewUpdated(crew))}</span>
            <button className="icon-btn row-more" aria-label={`Actions for ${name}`} title="Open, rename, remove" onClick={(e) => { e.stopPropagation(); openMenu(e.currentTarget, menu()); }}><Ellipsis size={14} /></button>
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
    if (m.chatId && useChats.getState().strip.includes(`c:${m.chatId}`)) return openChatTab(m.chatId);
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
