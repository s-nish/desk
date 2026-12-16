import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronRight, Copy, Ellipsis, Eye, Folder, FolderOpen, FolderSearch, GitBranch, GitBranchPlus, GitMerge, KeyRound, LogIn, Palette, Pencil, Plug, Plus, Server, Trash2 } from "lucide-react";
import { ACCOUNT_COLORS, ACCOUNT_KINDS, TOOL_LABEL, isChatTool, projectAccount, useDesk } from "../store";
import { extraAgents, startItems } from "./newTabs";
import { ToolLogo } from "./ToolLogo";
import { chooseProjectAccount, connectionLabel, deleteConnection, mergeWorktree, openConnection, removeAccount, removeProject, removeWorktree, saveConnection } from "../actions";
import { ipc } from "../ipc";
import { useExpanded } from "./Chat";
import { chatBusy, useChats } from "../chat";
import { DotLoader } from "./DotLoader";
import { openMenu } from "./Menu";
import type { Account, AccountKind, MenuItem, Project, SshConnection } from "../types";

/** The accounts a project can use for one tool, with the current one checked. */
export function accountChoices(project: Project, kind: AccountKind, withAdd = true): MenuItem[] {
  const { accounts, identities } = useDesk.getState();
  const current = projectAccount(accounts, project, kind);
  const items: MenuItem[] = accounts
    .filter((a) => a.kind === kind)
    .map((a) => ({
      label: a.name,
      hint: identities[a.id]?.email ?? (identities[a.id]?.signedIn ? "" : "Not signed in"),
      checked: a.id === current.id,
      icon: <span className="dot" style={{ background: a.color }} />,
      onSelect: () => chooseProjectAccount(project.id, kind, a.id),
    }));
  if (withAdd) {
    items.push({
      label: "Add account…",
      icon: <Plus size={14} />,
      onSelect: () => useDesk.getState().setModal({ kind: "addAccount", tool: kind }),
    });
  }
  return items;
}

/** Gemini CLI, Cursor Agent, Grok, OpenCode and fx, once they have an account. */

/** Running terminals, agents waiting for you, and whether any has new output, for one project. */
function useProjectRuns(projectId: string) {
  const running = useDesk((s) => s.tabs.filter((t) => t.projectId === projectId && t.type === "terminal" && t.status === "running").length);
  const waiting = useDesk((s) => s.tabs.filter((t) => t.projectId === projectId && t.type === "terminal" && t.attention).length);
  const busy = useDesk((s) => s.tabs.some((t) => t.projectId === projectId && t.type === "terminal" && t.busy && t.status === "running"));
  const activity = useDesk((s) => s.tabs.some((t) => t.projectId === projectId && t.type === "terminal" && t.activity));
  // Chats count too: a project is working if any of its agents is.
  const chatWorking = useChats((s) => Object.values(s.chats).some((c) => c.projectId === projectId && chatBusy(c) === "running"));
  return { running, waiting, busy: busy || chatWorking, activity };
}

function RunBadges({ projectId }: { projectId: string }) {
  const { running, waiting, busy, activity } = useProjectRuns(projectId);
  return <>
    {waiting > 0 && <span className="wait-count" title={`${waiting} agent${waiting > 1 ? "s" : ""} waiting for you`}>{waiting}</span>}
    {(running > 0 || busy) && waiting === 0 && (
      <span className={"run-count" + (activity ? " has-activity" : "") + (busy ? " is-busy" : "")} title={busy ? "An agent is working" + (running ? `, ${running} running terminal${running > 1 ? "s" : ""}` : "") : `${running} running terminal${running > 1 ? "s" : ""}`}>
        {busy && <DotLoader size={10} />}
        {running > 0 && running}
      </span>
    )}
  </>;
}

function showChanges(projectId: string) {
  const s = useDesk.getState();
  s.selectProject(projectId);
  s.setLayout({ filesOpen: true, panel: "git" });
}

function worktreeMenu(project: Project): MenuItem[] {
  return [
    ...startItems(project, false),
    { separator: true },
    { label: "Review changes", icon: <Eye size={14} />, onSelect: () => showChanges(project.id) },
    { label: `Merge into ${project.base ?? "its base branch"}…`, icon: <GitMerge size={14} />, disabled: !project.branch, onSelect: () => mergeWorktree(project) },
    { label: "Reveal in Finder", icon: <FolderSearch size={14} />, onSelect: () => void ipc.reveal(project.path) },
    { separator: true },
    { label: "Remove worktree…", icon: <Trash2 size={14} />, danger: true, onSelect: () => removeWorktree(project) },
    { label: "Hide from Desk", hint: "Keeps the folder", onSelect: () => removeProject(project.id) },
  ];
}

export function WorktreeRow({ project }: { project: Project }) {
  const active = useDesk((s) => s.activeProjectId === project.id);
  const changes = useDesk((s) => s.changeCounts[project.path] ?? 0);
  const menu = (at: { x: number; y: number } | Element) => openMenu(at, worktreeMenu(project));
  return (
    <div
      className={"project worktree" + (active ? " is-active" : "")}
      role="button"
      tabIndex={0}
      onClick={() => useDesk.getState().selectProject(project.id)}
      onKeyDown={(e) => e.key === "Enter" && useDesk.getState().selectProject(project.id)}
      onContextMenu={(e) => { e.preventDefault(); menu({ x: e.clientX, y: e.clientY }); }}
      title={`${project.path}\nWorktree on ${project.branch ?? "a detached HEAD"}${project.base ? `, from ${project.base}` : ""}`}
    >
      <div className="project-head">
        <GitBranch size={13} className="project-icon" />
        <span className="project-name">{project.name}</span>
        {changes > 0 && <span className="worktree-changes" title={`${changes} changed file${changes > 1 ? "s" : ""}`}>{changes}</span>}
        <RunBadges projectId={project.id} />
        <button className="icon-btn row-more" aria-label="Worktree actions" onClick={(e) => { e.stopPropagation(); menu(e.currentTarget); }}>
          <Ellipsis size={14} />
        </button>
      </div>
    </div>
  );
}

export function ProjectRow({ project, index }: { project: Project; index: number }) {
  const active = useDesk((s) => s.activeProjectId === project.id);
  const [open, setOpen] = useExpanded(project.id);
  const count = useChats((s) => s.sessions[project.path]?.length);
  const [dropTarget, setDropTarget] = useState(false);
  // Like the chat sidebar: a click opens the project's conversations; clicking the
  // selected project again folds them away.
  const activate = () => {
    if (!active) { useDesk.getState().selectProject(project.id); setOpen(true); }
    else setOpen(!open);
  };

  const menu = (at: { x: number; y: number } | Element) =>
    openMenu(at, [
      ...startItems(project, true),
      { label: "New worktree…", hint: "⌘⇧T", icon: <GitBranchPlus size={14} />, onSelect: () => useDesk.getState().setModal({ kind: "worktree", projectId: project.id }) },
      { separator: true },
      ...(["claude", "codex", ...extraAgents(), "github"] as AccountKind[]).flatMap((k): MenuItem[] =>
        isChatTool(k) || useDesk.getState().accounts.filter((a) => a.kind === k).length > 1
          ? [{ label: `${TOOL_LABEL[k]} account`, disabled: true }, ...accountChoices(project, k, false)]
          : []),
      { separator: true },
      {
        label: "Rename…",
        icon: <Pencil size={14} />,
        onSelect: () =>
          useDesk.getState().setModal({
            kind: "prompt",
            title: "Rename project",
            label: "Name shown in Desk",
            initial: project.name,
            confirm: "Rename",
            onSubmit: (v) => {
              if (!v.trim()) return "Enter a name";
              useDesk.getState().renameProject(project.id, v.trim());
            },
          }),
      },
      { label: "Reveal in Finder", icon: <FolderSearch size={14} />, onSelect: () => void ipc.reveal(project.path) },
      { separator: true },
      { label: "Remove from Desk", icon: <Trash2 size={14} />, danger: true, onSelect: () => removeProject(project.id) },
    ]);

  return (
    <div
      className={"project" + (active ? " is-active" : "") + (dropTarget ? " is-drop" : "")}
      role="button"
      tabIndex={0}
      draggable
      onDragStart={(e) => e.dataTransfer.setData("desk/project", project.id)}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("desk/project")) {
          e.preventDefault();
          setDropTarget(true);
        }
      }}
      onDragLeave={() => setDropTarget(false)}
      onDrop={(e) => {
        setDropTarget(false);
        const id = e.dataTransfer.getData("desk/project");
        if (id) useDesk.getState().moveProject(id, index);
      }}
      aria-expanded={open}
      onClick={activate}
      onKeyDown={(e) => e.key === "Enter" && activate()}
      onContextMenu={(e) => {
        e.preventDefault();
        menu({ x: e.clientX, y: e.clientY });
      }}
      title={`${project.path}\nClick to ${active && open ? "hide" : "show"} conversations`}
    >
      <div className="project-head">
        <ChevronRight size={12} className={"chat-project-caret project-caret" + (open ? " is-open" : "")} />
        {open ? <FolderOpen size={15} className="project-icon" /> : <Folder size={15} className="project-icon" />}
        <span className="project-name">{project.name}</span>
        {!open && count ? <span className="section-count project-conv-count" title={`${count} conversation${count > 1 ? "s" : ""}`}>{count}</span> : null}
        <RunBadges projectId={project.id} />
        <button
          className="icon-btn row-more"
          aria-label="Project actions"
          onClick={(e) => {
            e.stopPropagation();
            menu(e.currentTarget);
          }}
        >
          <Ellipsis size={14} />
        </button>
      </div>
    </div>
  );
}

function accountMenu(account: Account): MenuItem[] {
  const s = useDesk.getState();
  const items: MenuItem[] = [
    { label: "Sign in…", icon: <LogIn size={14} />, onSelect: () => s.setModal({ kind: "signin", accountId: account.id }) },
    {
      label: "Rename…",
      icon: <Pencil size={14} />,
      onSelect: () =>
        s.setModal({
          kind: "prompt",
          title: "Rename account",
          label: "Name",
          initial: account.name,
          confirm: "Rename",
          onSubmit: (v) => {
            if (!v.trim()) return "Enter a name";
            useDesk.getState().updateAccount(account.id, { name: v.trim() });
          },
        }),
    },
    { label: "Color", icon: <Palette size={14} />, disabled: true },
    { swatches: { colors: ACCOUNT_COLORS, current: account.color, onPick: (color) => useDesk.getState().updateAccount(account.id, { color }) } },
    { separator: true },
    {
      label: "Reveal folder in Finder",
      icon: <FolderSearch size={14} />,
      onSelect: () => {
        const path = useDesk.getState().identities[account.id]?.path ?? account.dir;
        if (path) void ipc.reveal(path);
      },
    },
  ];
  if (account.dir || !isChatTool(account.kind)) {
    items.push({ separator: true }, { label: "Remove from Desk", icon: <Trash2 size={14} />, danger: true, onSelect: () => removeAccount(account) });
  }
  return items;
}

export function AccountRow({ account }: { account: Account }) {
  const identity = useDesk((s) => s.identities[account.id]);
  const usedBy = useDesk((s) => s.projects.filter((p) => projectAccount(s.accounts, p, account.kind).id === account.id).length);
  // Cursor Agent, Grok and fx don't expose who's signed in: say so instead of nagging.
  const readable = account.kind !== "cursor" && account.kind !== "grok" && account.kind !== "fx";
  const signedIn = identity?.signedIn ?? false;
  const detail = identity?.email ?? identity?.org ?? (signedIn ? "Signed in" : readable ? "Not signed in" : `Signs in through ${TOOL_LABEL[account.kind]}`);

  return (
    <div
      className="account"
      style={{ "--acct": account.color } as React.CSSProperties}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu({ x: e.clientX, y: e.clientY }, accountMenu(account));
      }}
      title={`${identity?.path ?? account.dir ?? ""}\nUsed by ${usedBy} project${usedBy === 1 ? "" : "s"}`}
    >
      <span className="account-bar" />
      <div className="account-text">
        <span className="account-name">{account.name}</span>
        <span className={"account-detail" + (signedIn ? "" : " is-muted")}>{detail}</span>
      </div>
      {!signedIn && readable && (
        <button className="mini-btn" onClick={() => useDesk.getState().setModal({ kind: "signin", accountId: account.id })}>
          Sign in
        </button>
      )}
      <button className="icon-btn row-more" aria-label={`${account.name} actions`} onClick={(e) => openMenu(e.currentTarget, accountMenu(account))}>
        <Ellipsis size={14} />
      </button>
    </div>
  );
}

// Saved connections

export function connectionMenu(c: SshConnection, from?: "settings"): MenuItem[] {
  const s = useDesk.getState();
  return [
    { label: "Connect in new tab", icon: <Plug size={14} />, onSelect: () => (s.setModal(null), openConnection(c.id)) },
    { label: "Edit…", icon: <Pencil size={14} />, onSelect: () => s.setModal({ kind: "ssh", id: c.id, from }) },
    {
      label: "Duplicate",
      icon: <Copy size={14} />,
      // The copy starts without a password; it's never read back out of storage.
      onSelect: () => void saveConnection({ ...c, id: crypto.randomUUID(), name: `${c.name} copy`, password: false }, undefined),
    },
    { label: "Copy command", icon: <Copy size={14} />, onSelect: () => void navigator.clipboard.writeText(c.command) },
    ...(c.password ? [{ label: "Forget password", icon: <KeyRound size={14} />, onSelect: () => void saveConnection(c, null) }] : []),
    { separator: true },
    { label: "Delete…", icon: <Trash2 size={14} />, danger: true, onSelect: () => deleteConnection(c) },
  ];
}

export function ConnectionRow({ connection, from }: { connection: SshConnection; from?: "settings" }) {
  const status = useDesk((s) => {
    const tabs = s.tabs.filter((t) => t.type === "terminal" && t.sshId === connection.id);
    return tabs.some((t) => t.type === "terminal" && t.status === "running") ? "live" : tabs.length ? "closed" : "idle";
  });
  const detail = connectionLabel(connection);
  const connect = () => {
    // Jump to a tab that's already connected instead of opening another.
    const s = useDesk.getState();
    s.setModal(null);
    const live = s.tabs.find((t) => t.type === "terminal" && t.sshId === connection.id && t.status === "running");
    if (live) s.selectTab(live.id);
    else openConnection(connection.id);
  };
  return (
    <div
      className={"connection is-" + status}
      role="button"
      tabIndex={0}
      onClick={connect}
      onKeyDown={(e) => e.key === "Enter" && connect()}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu({ x: e.clientX, y: e.clientY }, connectionMenu(connection, from));
      }}
      title={`${connection.command}\n${status === "live" ? "Connected. Click to show the tab." : "Click to connect."}`}
    >
      <span className="connection-icon"><Server size={14} /><i aria-hidden /></span>
      <span className="connection-text">
        <span className="connection-name">{connection.name}</span>
        <span className="connection-detail">{detail}</span>
      </span>
      {connection.password && <KeyRound size={12} className="connection-key" aria-label="Password saved" />}
      <button
        className="icon-btn row-more"
        aria-label={`${connection.name} actions`}
        onClick={(e) => {
          e.stopPropagation();
          openMenu(e.currentTarget, connectionMenu(connection, from));
        }}
      >
        <Ellipsis size={14} />
      </button>
    </div>
  );
}

/** The sidebar dock: SSH and Accounts as two buttons, each opening its list in a panel. */
export function SideDock() {
  const connections = useDesk((s) => s.connections);
  const accounts = useDesk((s) => s.accounts);
  const live = useDesk((s) => s.tabs.some((t) => t.type === "terminal" && !!t.sshId && t.status === "running"));
  const [open, setOpen] = useState<{ which: "ssh" | "accounts"; at: Element } | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const toggle = (which: "ssh" | "accounts", at: Element) => setOpen((o) => (o?.which === which ? null : { which, at }));
  const addSsh = () => { close(); useDesk.getState().setModal({ kind: "ssh", id: null }); };
  const addAccount = () => { close(); useDesk.getState().setModal({ kind: "addAccount", tool: "claude" }); };
  return (
    <div className="side-dock">
      <button className={"dock-btn" + (open?.which === "ssh" ? " is-open" : "")} aria-haspopup="dialog" aria-expanded={open?.which === "ssh"} title="SSH connections" onClick={(e) => toggle("ssh", e.currentTarget)}>
        <span className="dock-icon"><Server size={14} />{live && <i className="dock-live" aria-label="Connected" />}</span><span className="dock-label">SSH</span>{connections.length > 0 && <span className="dock-count">{connections.length}</span>}
      </button>
      <button className={"dock-btn" + (open?.which === "accounts" ? " is-open" : "")} aria-haspopup="dialog" aria-expanded={open?.which === "accounts"} title="Accounts" onClick={(e) => toggle("accounts", e.currentTarget)}>
        <span className="dock-icon"><KeyRound size={14} /></span><span className="dock-label">Accounts</span>{accounts.length > 0 && <span className="dock-count">{accounts.length}</span>}
      </button>
      {open?.which === "ssh" && (
        <SidePanel anchor={open.at} title="SSH" onAdd={addSsh} addLabel="New SSH connection" onClose={close}>
          {connections.map((c) => <ConnectionRow key={c.id} connection={c} />)}
          {connections.length === 0 && (
            <button className="side-empty connection-empty" onClick={addSsh}>
              <Server size={14} />
              <span><strong>Save an SSH connection</strong>Connect in one click, with the password filled in.</span>
            </button>
          )}
        </SidePanel>
      )}
      {open?.which === "accounts" && (
        <SidePanel anchor={open.at} title="Accounts" onAdd={addAccount} addLabel="Add an account" onClose={close}>
          <AccountGroups />
        </SidePanel>
      )}
    </div>
  );
}

/** A panel that opens above a sidebar button, over everything else. */
function SidePanel({ anchor, title, onAdd, addLabel, onClose, children }: { anchor: Element; title: string; onAdd(): void; addLabel: string; onClose(): void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; bottom: number } | null>(null);
  useLayoutEffect(() => {
    const dock = anchor.closest(".side-dock") ?? anchor;
    const r = dock.getBoundingClientRect();
    setPos({ left: Math.max(8, r.left), bottom: innerHeight - r.top + 6 });
  }, [anchor]);
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Element;
      // Menus opened from a row (its ⋯) sit outside the panel; they don't close it.
      if (ref.current?.contains(t) || anchor.contains(t) || t.closest?.(".menu, .modal-backdrop, .modal")) return;
      onClose();
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector(".menu")) onClose(); };
    addEventListener("pointerdown", down, true);
    addEventListener("keydown", key);
    return () => { removeEventListener("pointerdown", down, true); removeEventListener("keydown", key); };
  }, [anchor, onClose]);
  // A row that opens a tab or a dialog closes the panel.
  const modal = useDesk((s) => s.modal);
  const tab = useDesk((s) => s.activeTabId);
  const first = useRef({ modal, tab });
  useEffect(() => { if (modal !== first.current.modal || tab !== first.current.tab) onClose(); }, [modal, tab, onClose]);
  return createPortal(
    <div ref={ref} className="side-panel" role="dialog" aria-label={title} style={pos ? { left: pos.left, bottom: pos.bottom } : { visibility: "hidden" }}>
      <header className="side-panel-head">
        <strong>{title}</strong>
        <button className="icon-btn" aria-label={addLabel} title={addLabel} onClick={onAdd}><Plus size={15} /></button>
      </header>
      <div className="side-panel-body">{children}</div>
    </div>,
    document.body,
  );
}

/** Accounts by agent, each group folding on its own. */
function AccountGroups() {
  const accounts = useDesk((s) => s.accounts);
  const layout = useDesk((s) => s.layout);
  const setLayout = useDesk((s) => s.setLayout);
  const groups = ACCOUNT_KINDS.filter((k) => isChatTool(k) || accounts.some((a) => a.kind === k));
  const openKey = (kind: AccountKind) => (kind === "claude" ? "claudeOpen" : kind === "codex" ? "codexOpen" : null);
  const closed = layout.closedAccounts ?? [];
  const isOpen = (kind: AccountKind) => { const k = openKey(kind); return k ? layout[k] : !closed.includes(kind); };
  const flip = (kind: AccountKind) => { const k = openKey(kind); if (k) setLayout({ [k]: !layout[k] }); else setLayout({ closedAccounts: closed.includes(kind) ? closed.filter((x) => x !== kind) : [...closed, kind] }); };
  return <>
    {groups.map((kind) => (
      <div key={kind} className="account-group">
        <button className="group-toggle" aria-expanded={isOpen(kind)} onClick={() => flip(kind)}><ChevronDown size={12} className={isOpen(kind) ? "" : "is-collapsed"} /><ToolLogo tool={kind} size={12} />{TOOL_LABEL[kind]}<span className="section-count">{accounts.filter((a) => a.kind === kind).length}</span></button>
        {isOpen(kind) && accounts.filter((a) => a.kind === kind).map((a) => <AccountRow key={a.id} account={a} />)}
      </div>
    ))}
  </>;
}
