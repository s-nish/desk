// The sidebar: each project with its agents (chats, CLI tabs, past conversations) as the
// same kind of row. A live row focuses its tab; a past conversation opens as a chat
// (its menu can continue it in a CLI tab instead).

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Ellipsis, Users, ExternalLink, FolderClosed, MessagesSquare, SquarePen, Pencil, Plus, Search, SquareTerminal, Trash2, X } from "lucide-react";
import { TOOL_LABEL, focusedTabId, projectTree, useDesk } from "../store";
import { addProjectsFromDialog, closeTab, resumeSession } from "../actions";
import { startItems } from "./newTabs";
import { deleteConversation, renameConversation, type Target } from "../sessionActions";
import { loadAllSessions, loadSessions, newChat, openSession, useChats, type Chat } from "../chat";
import { chatBusy } from "../feedCore";
import { ToolGlyph, shortTime, useExpanded } from "./Chat";
import { DotLoader } from "./DotLoader";
import { ProjectRow, WorktreeRow, SideDock } from "./Sidebar";
import { SidebarFooter } from "./SidebarFooter";
import { CrewList } from "./CrewList";
import { DeskLogo } from "./DeskLogo";
import { useCrews } from "../crew";
import { isMain } from "../windows";
import { openMenu } from "./Menu";
import { SandboxLogo } from "./SandboxLogo";
import { sandboxTabItems, useSandboxTerminalPicker } from "./Sandboxes";
import type { Agent, AgentSession, Project, TerminalTab } from "../types";

const SHOWN = 6;

type Row =
  | { key: string; kind: "chat"; title: string; tool: Agent; updated: number; chat: Chat; session?: AgentSession }
  | { key: string; kind: "term"; title: string; tool: Agent; updated: number; tab: TerminalTab; session?: AgentSession }
  | { key: string; kind: "past"; title: string; tool: Agent; updated: number; session: AgentSession };

function rowState(r: Row): "waiting" | "running" | "unread" | null {
  if (r.kind === "chat") return chatBusy(r.chat) ?? (r.chat.unread ? "unread" : null);
  if (r.kind === "term") return r.tab.attention ? "waiting" : r.tab.busy && r.tab.status === "running" ? "running" : null;
  return null;
}

function useRows(project: Project, query: string): Row[] {
  const sessions = useChats((s) => s.sessions[project.path]);
  const chats = useChats((s) => s.chats);
  const tabs = useDesk((s) => s.tabs);
  const crews = useCrews((s) => s.crews);
  return useMemo(() => {
    const out: Row[] = [];
    // Crews have their own section, which only the main window (where they run) shows.
    const taken = new Set<string>(isMain ? Object.values(crews).flatMap((c) => [c.fresh ? null : c.leadSession, ...c.members.map((m) => m.sessionId)]).filter((id): id is string => !!id) : []);
    for (const t of tabs) {
      if (t.type !== "terminal" || t.projectId !== project.id || t.tool === "shell" || t.sshId || t.status === "exited") continue;
      const id = t.sessionId ?? t.resume;
      const past = id ? sessions?.find((s) => s.id === id) : undefined;
      if (id) taken.add(id);
      out.push({ key: `t:${t.id}`, kind: "term", title: past?.title || t.title || TOOL_LABEL[t.tool], tool: t.tool as Agent, updated: past?.updated ?? Date.now(), tab: t, session: past });
    }
    for (const c of Object.values(chats)) {
      if (c.projectId !== project.id || (!c.items.length && !c.crew)) continue;
      if (c.crew && (isMain || c.crew.role === "member")) { if (c.sessionId) taken.add(c.sessionId); continue; }
      const past = sessions?.find((s) => s.tool === c.tool && s.id === c.sessionId);
      if (c.sessionId) taken.add(c.sessionId);
      out.push({ key: `c:${c.id}`, kind: "chat", title: c.title, tool: c.tool, updated: past?.updated ?? Date.now(), chat: c, session: past });
    }
    for (const s of sessions ?? []) if (!taken.has(s.id)) out.push({ key: `p:${s.tool}${s.id}`, kind: "past", title: s.title, tool: s.tool, updated: s.updated, session: s });
    return query ? out.filter((r) => `${r.title} ${r.kind === "past" ? r.session.prompt ?? "" : ""}`.toLowerCase().includes(query)) : out;
  }, [sessions, chats, tabs, crews, project.id, query]);
}

function openRow(r: Row, project: Project) {
  const desk = useDesk.getState();
  if (r.kind === "chat") {
    useChats.getState().select(r.chat.id);
  } else if (r.kind === "term") {
    desk.selectProject(project.id);
    desk.selectTab(r.tab.id);
  } else openSession(r.session, project);
}

/** Open, Rename and Delete for a row: a chat, an agent tab or a past conversation. */
function rowMenu(r: Row, project: Project) {
  const target: Target = r.kind === "chat" ? { tool: r.tool, title: r.title, chat: r.chat, session: r.session } : { tool: r.tool, title: r.title, session: r.session };
  // A terminal tab whose conversation isn't saved yet: the name and the close are the tab's own.
  const bareTab = r.kind === "term" && !r.session ? r.tab : null;
  const desk = useDesk.getState();
  return [
    { label: r.kind === "past" ? "Open as a chat" : "Open", icon: <ExternalLink size={14} />, onSelect: () => openRow(r, project) },
    ...(r.kind === "past" && (r.tool === "claude" || r.tool === "codex") ? [{ label: "Continue in a CLI tab", icon: <SquareTerminal size={14} />, onSelect: () => resumeSession(r.session, project.id) }] : []),
    { separator: true as const },
    {
      label: "Rename…",
      icon: <Pencil size={14} />,
      onSelect: () => bareTab
        ? desk.setModal({ kind: "prompt", title: "Rename tab", label: "Name", initial: r.title, confirm: "Rename", select: [0, r.title.length], onSubmit: (v) => { const t = v.trim(); if (!t) return "Enter a name."; useDesk.getState().patchTab(bareTab.id, { title: t }); } })
        : renameConversation(target),
    },
    {
      label: "Delete…",
      icon: <Trash2 size={14} />,
      danger: true,
      onSelect: () => bareTab
        ? desk.setModal({ kind: "confirm", title: `Close “${r.title}”?`, body: `${TOOL_LABEL[r.tool]} in this tab stops. Its conversation wasn't saved yet, so there's nothing else to delete.`, confirm: "Close tab", danger: true, onConfirm: () => closeTab(bareTab.id) })
        : deleteConversation(target),
    },
  ];
}

function AgentRow({ row, project, active }: { row: Row; project: Project; active: boolean }) {
  const state = rowState(row);
  const where = row.kind === "past" ? null : row.kind === "chat" ? "Chat" : "Terminal";
  const sandboxId = row.kind === "chat" ? row.chat.where : row.kind === "term" ? row.tab.sandboxId ?? row.tab.codeSandbox : null;
  const sandbox = useDesk((s) => (sandboxId ? s.sandboxes.find((x) => x.id === sandboxId) : undefined));
  return (
    <div
      className={"chat-row agent-row" + (active ? " is-active" : "") + (row.kind === "past" ? " is-past" : "") + (state === "running" ? " is-busy" : "")}
      role="button"
      tabIndex={0}
      title={`${row.title}\n${TOOL_LABEL[row.tool]}${where ? ` · ${where.toLowerCase()}, open` : `, ${shortTime(row.updated)} ago. Click to continue`}\nRight-click for more`}
      onClick={() => openRow(row, project)}
      onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) openRow(row, project); }}
      onContextMenu={(e) => { e.preventDefault(); openMenu({ x: e.clientX, y: e.clientY }, rowMenu(row, project)); }}
    >
      <ToolGlyph tool={row.tool} />
      <span className="chat-row-title">{row.title}</span>
      {row.kind === "chat" && row.chat.crew?.role === "lead" && <span className="agent-row-where crew-lead-mark" aria-label="Crew lead" title="Leads a crew"><Users size={11} /></span>}
      {sandbox && <span className="agent-row-where" aria-label={`In ${sandbox.name}`} title={`Runs in ${sandbox.name}`}><SandboxLogo provider={sandbox.provider} size={11} /></span>}
      {where && <span className="agent-row-where" aria-label={where}>{row.kind === "chat" ? <MessagesSquare size={11} /> : <SquareTerminal size={11} />}</span>}
      {state === "running" ? <span className="tab-busy" role="img" aria-label="Working"><DotLoader size={11} /></span> : state ? <span className={"chat-dot is-" + state} aria-label={state === "waiting" ? "Waiting for you" : "New"} /> : row.kind === "past" ? <span className="chat-row-time">{shortTime(row.updated)}</span> : null}
      <button className="icon-btn row-more" aria-label={`Actions for ${row.title}`} title="Open, rename, delete" onClick={(e) => { e.stopPropagation(); openMenu(e.currentTarget, rowMenu(row, project)); }}>
        <Ellipsis size={14} />
      </button>
    </div>
  );
}

function ProjectAgents({ project, query }: { project: Project; query: string }) {
  const [expanded] = useExpanded(project.id);
  const open = expanded || !!query;
  const rows = useRows(project, query);
  const activeChat = useChats((s) => s.activeId);
  const activeTab = useDesk(focusedTabId);
  const [all, setAll] = useState(false);
  const sessionsLoaded = useChats((s) => !!s.sessions[project.path]);
  useEffect(() => { if (open && !sessionsLoaded) void loadSessions(project); }, [open, project.path]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!open) return null;
  // Live agents first, then the past, newest first.
  const live = rows.filter((r) => r.kind !== "past");
  const past = rows.filter((r) => r.kind === "past");
  const list = [...live, ...(all || query ? past : past.slice(0, Math.max(0, SHOWN - live.length)))];
  const hidden = past.length - (list.length - live.length);
  const isActive = (r: Row) => (r.kind === "chat" ? r.chat.id === activeChat : r.kind === "term" ? r.tab.id === activeTab : false);
  return (
    <div className="project-sessions agent-list">
      {list.map((r) => <AgentRow key={r.key} row={r} project={project} active={isActive(r)} />)}
      {!query && hidden > 0 && <button className="chat-more" onClick={() => setAll(true)}>Show {hidden} more</button>}
      {!query && all && past.length > SHOWN && <button className="chat-more" onClick={() => setAll(false)}>Show less</button>}
      {!rows.length && !query && <p className="chat-none">No agents yet</p>}
    </div>
  );
}

/** Starts an agent as a chat; the "+" menus also offer CLI tabs. */
function startAgent(projectId: string, tool?: Agent) {
  newChat(projectId, tool);
}


export function AgentSidebar() {
  const projects = useDesk((s) => s.projects);
  const activeProjectId = useDesk((s) => s.activeProjectId);
  const accountCount = useDesk((s) => s.accounts.length);
  const [query, setQuery] = useState("");
  const [filtering, setFiltering] = useState(false);
  const projectsOpen = useDesk((s) => s.layout.projectsOpen !== false);
  const searchRef = useRef<HTMLInputElement>(null);
  const picker = useSandboxTerminalPicker();
  const q = query.trim().toLowerCase();
  // Worktrees a crew member works in show under its lead, not as loose worktrees.
  const crews = useCrews((s) => s.crews);
  const crewWorktrees = useMemo(() => new Set(Object.values(crews).flatMap((c) => c.members.map((m) => m.projectId).filter(Boolean) as string[])), [crews]);

  useEffect(() => {
    loadAllSessions();
    const onFocus = () => loadAllSessions();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [projects.length, accountCount]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey && !e.shiftKey && e.key.toLowerCase() === "f" && !(e.target as HTMLElement)?.closest?.(".cm-editor, .xterm")) {
        e.preventDefault();
        setFiltering(true);
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const tree = projectTree(projects);
  const matches = (p: Project) => `${p.name} ${p.path}`.toLowerCase().includes(q);
  const start = (at?: Element) => {
    const id = activeProjectId ?? tree[0]?.root.id;
    if (!id) return void addProjectsFromDialog();
    if (!at) return startAgent(id);
    const project = useDesk.getState().projects.find((p) => p.id === id);
    // A chat picks its sandbox in the message box; a CLI tab picks it here.
    if (project) openMenu(at, [...startItems(project), { separator: true }, ...sandboxTabItems(at as HTMLElement, id, picker)]);
  };

  return (
    <aside className="sidebar agent-sidebar">
      <div className="side-head">
        <span className="side-logo" title="Desk"><DeskLogo size={22} /></span>
        <span className="side-head-gap" />
        <button className="side-head-btn" aria-label="Search" title="Search everything (⌘K)" onClick={() => useDesk.getState().setCommandOpen(true)}><Search size={16} /></button>
        <span className="side-head-split">
          <button className="side-head-btn" aria-label="New chat" title="New chat (⌘N)" onClick={() => start()}><SquarePen size={16} /></button>
          <button className="side-head-btn is-caret" aria-label="Choose an agent" title="New chat, CLI tab or shell" onClick={(e) => start(e.currentTarget)}><ChevronDown size={12} /></button>
        </span>
      </div>
      {(filtering || query) && (
        <label className="chat-side-search">
          <Search size={14} />
          <input ref={searchRef} autoFocus aria-label="Filter projects and agents" placeholder="Filter projects and agents" value={query} onChange={(e) => setQuery(e.target.value)} onBlur={() => { if (!query) setFiltering(false); }} onKeyDown={(e) => { if (e.key === "Escape") { setQuery(""); setFiltering(false); } }} />
          <button className="icon-btn" aria-label="Close filter" onClick={() => { setQuery(""); setFiltering(false); }}><X size={12} /></button>
        </label>
      )}
      {isMain && <CrewList query={q} pinned />}
      {isMain && <CrewList query={q} />}
      {isMain && <button className="side-new-crew" title="A lead agent splits a goal across a crew of agents" onClick={() => useDesk.getState().setModal({ kind: "crew" })}><span className="side-new-crew-icon"><Users size={14} /></span><span>New crew</span><kbd>⇧⌘D</kbd></button>}
      <section className={"side-section projects" + (projectsOpen ? "" : " is-folded")}>
        <header className="side-header">
          <button className="section-toggle" aria-expanded={projectsOpen} onClick={() => useDesk.getState().setLayout({ projectsOpen: !projectsOpen })}><ChevronDown size={13} className={projectsOpen ? "" : "is-collapsed"} /><FolderClosed size={13} className="section-icon" />Projects<span className="section-count">{tree.length}</span></button>
          <button className="icon-btn" aria-label="Add project folder" title="Add project folder (⌘O)" onClick={() => void addProjectsFromDialog()}><Plus size={15} /></button>
        </header>
        {(projectsOpen || q) && <div className="side-scroll">
          {tree.map(({ root, worktrees }) => {
            const wts = worktrees.filter((w) => !crewWorktrees.has(w.id) && (!q || matches(w) || matches(root)));
            return (
              <div key={root.id} className={"project-group" + (wts.length ? " has-worktrees" : "")}>
                <ProjectRow project={root} index={projects.indexOf(root)} />
                <ProjectAgents project={root} query={matches(root) ? "" : q} />
                {wts.length > 0 && <div className="worktree-list">{wts.map((w) => <WorktreeRow key={w.id} project={w} />)}</div>}
              </div>
            );
          })}
          {projects.length === 0 && <button className="side-empty" onClick={() => void addProjectsFromDialog()}>Add a folder, or drop one here</button>}
        </div>}
      </section>
      <SideDock />
      <SidebarFooter />
      {picker.element}
    </aside>
  );
}
