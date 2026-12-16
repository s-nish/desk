import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  ChevronDown,
  Ellipsis,
  FolderPlus,
  GitBranch,
  History,
  Layers3,
  Search,
  Settings2,
  SquareTerminal,
  Users,
} from "lucide-react";
import {
  EXTRA_AGENTS,
  TOOL_LABEL,
  TOOL_SHORT,
  projectAccount,
  projectTree,
  useDesk,
} from "../store";
import {
  addProjectsFromDialog,
  openTerminal,
  resumeSession,
  searchConversations,
  untrustedPath,
} from "../actions";
import {
  chatBusy,
  lastChatAgent,
  loadAllSessions,
  loadSessions,
  newChat,
  openSession,
  send,
  showChat,
  useChats,
  type Chat,
} from "../chat";
import { openCrew, peekMember, useCrews, type Crew } from "../crew";
import { busy, crewLine, crewUpdated } from "../crewCore";
import { petFor } from "../crewPets";
import { isMain } from "../windows";
import { Ambient } from "./Ambient";
import { PetIcon } from "./CrewPet";
import { DeskLogo } from "./DeskLogo";
import { openMenu } from "./Menu";
import { startItems } from "./newTabs";
import { relativeTime } from "./Sessions";
import { ToolLogo } from "./ToolLogo";
import type { Account, Agent, AgentSession, Project, Tab } from "../types";

const desk = useDesk.getState;

const pathLabel = (path: string) => path.replace(/^\/Users\/[^/]+/, "~");

const restricted = (p: Project) =>
  !!p.untrusted || untrustedPath(p.path);

const count = (n: number, noun: string) =>
  n + " " + noun + (n === 1 ? "" : "s");

function agentsFor(p: Project, accounts: Account[]): Agent[] {
  const extras = EXTRA_AGENTS.filter((k) =>
    accounts.some((a) => a.kind === k),
  );

  return ["claude", "codex", ...(restricted(p) ? [] : extras)];
}

/**
 * A stable pixel mark for each folder.
 * The same mark follows a project from its row to the composer.
 */
function Stamp({
  project,
  size = 21,
}: {
  project: Project;
  size?: number;
}) {
  let hash = 2166136261;

  for (const ch of project.path) {
    hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  }

  let d = "";

  for (let y = 0; y < 5; y++) {
    for (let x = 0; x < 5; x++) {
      const bit = y * 3 + Math.min(x, 4 - x);

      if (((hash >>> bit) & 1) || bit === 7) {
        d += "M" + x + " " + y + "h.84v.84h-.84z";
      }
    }
  }

  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 5 5"
      fill="currentColor"
    >
      <path d={d} />
    </svg>
  );
}

// Live activity -------------------------------------------------------------

type Job = {
  key: string;
  projectId: string;
  title: string;
  tool: Agent;
  crew?: Crew;
  detail: string;
  waiting: number;
  working: number;
  open: () => void;
};

/**
 * One entry per crew, standalone chat or active CLI.
 * Counts represent individual agents, including crew members.
 */
function jobsFor(
  chats: Record<string, Chat>,
  crews: Crew[],
  tabs: Tab[],
) {
  const jobs: Job[] = [];
  const grouped = new Set<string>();

  for (const crew of crews) {
    const lead = chats[crew.leadId];

    grouped.add(crew.leadId);

    const state = chatBusy(lead);
    let waiting = Number(state === "waiting");
    let working = Number(state === "running");
    let ask: string | undefined;

    for (const m of crew.members) {
      if (m.chatId) grouped.add(m.chatId);

      const activity = m.chatId && chatBusy(chats[m.chatId]);

      if (activity === "waiting" || m.state === "waiting") {
        waiting++;
        ask ??= m.name;
      } else if (activity || busy(m.state)) {
        working++;
      }
    }

    if (!working && !waiting) continue;

    jobs.push({
      key: "crew:" + crew.leadId,
      projectId: crew.projectId,
      crew,
      title: lead?.title || crew.title || "Crew",
      tool: crew.leadTool,
      working,
      waiting,
      detail:
        state === "waiting"
          ? "Lead needs you"
          : ask
            ? ask + " needs you"
            : crewLine(crew, !!state),
      open: () => {
        const id = openCrew(crew.leadId);

        if (id && ask && state !== "waiting") {
          peekMember(id, ask);
        }
      },
    });
  }

  for (const c of Object.values(chats)) {
    if (grouped.has(c.id)) continue;

    const state = chatBusy(c);
    if (!state) continue;

    jobs.push({
      key: "chat:" + c.id,
      projectId: c.projectId,
      title: c.title,
      tool: c.tool,
      waiting: Number(state === "waiting"),
      working: Number(state === "running"),
      detail:
        state === "waiting"
          ? "Needs approval"
          : c.status === "starting"
            ? "Starting"
            : "Working",
      open: () => showChat(c.id),
    });
  }

  for (const t of tabs) {
    if (
      t.type !== "terminal" ||
      t.tool === "shell" ||
      t.sshId ||
      t.status === "exited"
    ) {
      continue;
    }

    if (!t.attention && !(t.busy && t.status === "running")) {
      continue;
    }

    jobs.push({
      key: "cli:" + t.id,
      projectId: t.projectId,
      title: t.title || TOOL_LABEL[t.tool],
      tool: t.tool,
      waiting: Number(!!t.attention),
      working: Number(!t.attention),
      detail: t.attention || "CLI working",
      open: () => desk().selectTab(t.id),
    });
  }

  return jobs.sort((a, b) => b.waiting - a.waiting);
}

// Greeting ------------------------------------------------------------------

function greeting(
  now: number,
  theme: string,
  jobs: Job[],
  project: Project,
) {
  const hour = new Date(now).getHours();

  const hello =
    hour < 5
      ? "Night shift"
      : hour < 12
        ? "Good morning"
        : hour < 17
          ? "Good afternoon"
          : "Good evening";

  const waiting = jobs.reduce((n, j) => n + j.waiting, 0);
  const working = jobs.reduce((n, j) => n + j.working, 0);

  const line = waiting
    ? count(waiting, "agent") +
      (waiting === 1 ? " needs you." : " need you.")
    : working
      ? count(working, "agent") + " at work."
      : theme === "christmas"
        ? "All quiet under the spruce."
        : theme === "new-year"
          ? "A fresh start on the harbor."
          : "Back in " + project.name + ".";

  return (
    <div>
      <h1>{hello}.</h1>
      <p role="status">{line}</p>
    </div>
  );
}

// Composer ------------------------------------------------------------------

function Composer({
  project,
  choices,
}: {
  project: Project;
  choices: Project[];
}) {
  const accounts = useDesk((s) => s.accounts);
  const worktree = useDesk((s) => s.preferences.chatWorktree);

  const [choice, setChoice] = useState<Agent>(lastChatAgent);
  const [text, setText] = useState("");

  const input = useRef<HTMLTextAreaElement>(null);
  const sent = useRef(false);

  const agents = agentsFor(project, accounts);
  const agent = agents.includes(choice) ? choice : agents[0];

  const label = (k: Agent) =>
    TOOL_SHORT[k] +
    (accounts.filter((a) => a.kind === k).length > 1
      ? " · " + projectAccount(accounts, project, k).name
      : "");

  // Grow with the prompt, then scroll inside the writing surface.
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;

    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 220) + "px";
  }, [text]);

  const submit = () => {
    if (sent.current || !text.trim()) return;

    const id = newChat(project.id, agent, { fresh: true });

    if (!id) {
      return desk().toast("Choose a project still open in Desk.", "error");
    }

    sent.current = true;
    void send(id, text);
  };

  return (
    <div className="dh-compose">
      <textarea
        ref={input}
        rows={3}
        autoFocus
        value={text}
        placeholder="What should we build?"
        aria-label="What should we build?"
        title="Enter or ⌘Enter sends. Shift+Enter adds a line."
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (
            e.key !== "Enter" ||
            e.shiftKey ||
            e.nativeEvent.isComposing ||
            e.nativeEvent.keyCode === 229
          ) {
            return;
          }

          e.preventDefault();

          if (!e.repeat) submit();
        }}
      />

      <div className="dh-route">
        <label className="dh-pick" title={project.path}>
          <Stamp project={project} size={15} />
          <span>{project.name}</span>
          <ChevronDown size={12} />

          <select
            aria-label="Project"
            value={project.id}
            onChange={(e) => {
              desk().selectProject(e.target.value);
              input.current?.focus();
            }}
          >
            {choices.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {pathLabel(p.path)}
              </option>
            ))}
          </select>
        </label>

        <label className="dh-pick" title={label(agent)}>
          <ToolLogo tool={agent} size={15} />
          <span>{label(agent)}</span>
          <ChevronDown size={12} />

          <select
            aria-label="Agent"
            value={agent}
            onChange={(e) => {
              setChoice(e.target.value as Agent);
              input.current?.focus();
            }}
          >
            {agents.map((k) => (
              <option key={k} value={k}>
                {label(k)}
              </option>
            ))}
          </select>
        </label>

        <button
          className="dh-send"
          disabled={!text.trim()}
          onClick={submit}
          aria-label={
            "Send to " +
            label(agent) +
            " in a new chat in " +
            project.name
          }
          title="Send in a new chat (↵)"
        >
          <ArrowUp size={18} />
        </button>
      </div>

      {(restricted(project) || (worktree && !project.worktreeOf)) && (
        <p className="dh-note">
          {[
            restricted(project) &&
              "Untrusted checkout · Claude or Codex only",
            worktree && !project.worktreeOf && "New worktree",
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}
    </div>
  );
}

// Live strip ----------------------------------------------------------------

function Live({
  jobs,
  projects,
}: {
  jobs: Job[];
  projects: Project[];
}) {
  return (
    <section className="dh-live" aria-label="Live across projects">
      <h2>Live</h2>

      {!jobs.length ? (
        <p>No agents running</p>
      ) : (
        <div className="dh-jobs">
          {jobs.map((j) => {
            const p = projects.find((x) => x.id === j.projectId);

            const meta = [
              j.detail,
              p?.name,
              j.crew ? "Crew" : TOOL_SHORT[j.tool],
            ]
              .filter(Boolean)
              .join(" · ");

            return (
              <button
                key={j.key}
                onClick={j.open}
                title={j.title + "\n" + meta}
                data-wait={!!j.waiting}
              >
                {j.crew ? (
                  <PetIcon
                    pet={petFor(j.crew.icon, j.crew.id ?? j.crew.leadId)}
                    size={24}
                  />
                ) : (
                  <ToolLogo tool={j.tool} size={17} />
                )}

                <span>
                  <strong>{j.title}</strong>
                  <small>{meta}</small>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

// Projects ------------------------------------------------------------------

function ProjectRow({
  project: p,
  active,
  jobs,
  tabs,
  updated,
  now,
}: {
  project: Project;
  active: boolean;
  jobs: Job[];
  tabs: number;
  updated?: number;
  now: number;
}) {
  const accounts = useDesk((s) => s.accounts);
  const branch = useDesk((s) => s.branches[p.id] ?? p.branch);

  const select = () => desk().selectProject(p.id);

  const working = jobs.reduce((n, j) => n + j.working, 0);
  const waiting = jobs.reduce((n, j) => n + j.waiting, 0);

  const meta = [
    count(tabs, "tab"),
    working && working + " working",
    waiting && waiting + " waiting",
    updated && relativeTime(updated, now),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <article className="home-card dh-project" data-selected={active}>
      <h3 aria-label={p.name}>
        <button
          onClick={select}
          aria-pressed={active}
          title={p.path + "\n" + meta}
        >
          <Stamp project={p} />

          <span>
            <strong>{p.name}</strong>

            <small>
              {branch ? (
                <>
                  <GitBranch size={11} /> {branch}
                </>
              ) : (
                pathLabel(p.path)
              )}
            </small>
          </span>
        </button>
      </h3>

      <small
        className="dh-stats"
        title="Open tabs, agent activity and last saved conversation or crew update, including worktrees"
      >
        {meta}
      </small>

      <div
        className="dh-tools"
        role="group"
        aria-label={"Start in " + p.name}
      >
        {agentsFor(p, accounts).map((k) => {
          const tip =
            "New " +
            TOOL_LABEL[k] +
            " chat in " +
            p.name +
            " · " +
            projectAccount(accounts, p, k).name;

          return (
            <button
              key={k}
              title={tip}
              aria-label={tip}
              onClick={() => newChat(p.id, k)}
            >
              <ToolLogo tool={k} size={16} />
            </button>
          );
        })}

        <button
          title="New shell tab"
          aria-label={"New shell tab in " + p.name}
          onClick={() => {
            select();
            openTerminal(p.id, "shell");
          }}
        >
          <SquareTerminal size={16} />
        </button>

        <button
          aria-label={"More ways to start in " + p.name}
          title="CLI tabs and more"
          aria-haspopup="menu"
          onClick={(e) => {
            select();
            openMenu(e.currentTarget, startItems(p, !restricted(p)));
          }}
        >
          <Ellipsis size={16} />
        </button>
      </div>
    </article>
  );
}

// Recent conversations ------------------------------------------------------

function Recent({
  project,
  sessions,
  crews,
  now,
}: {
  project: Project;
  sessions?: AgentSession[];
  crews: Crew[];
  now: number;
}) {
  // Crew members belong to their lead's board.
  const members = new Set(
    crews.flatMap((c) =>
      c.members.map((m) => m.tool + ":" + m.sessionId),
    ),
  );

  const recent = sessions
    ?.filter((s) => !members.has(s.tool + ":" + s.id))
    .slice(0, 5);

  function resume(s: AgentSession) {
    const crew = crews.find(
      (c) => c.leadTool === s.tool && c.leadSession === s.id,
    );

    if (crew) return openCrew(crew.leadId);

    const running = desk().tabs.some(
      (t) =>
        t.type === "terminal" &&
        t.tool === s.tool &&
        t.status !== "exited" &&
        (t.sessionId === s.id || t.resume === s.id),
    );

    if (running) return resumeSession(s, project.id);

    // openSession also focuses an already-open chat.
    return openSession(s, project);
  }

  return (
    <section className="dh-recent">
      <div className="dh-head">
        <h2>Recent · {project.name}</h2>

        <button
          onClick={searchConversations}
          title="Search Claude Code and Codex history"
        >
          <History size={14} />
          History
        </button>
      </div>

      {!recent?.length && (
        <p className="dh-empty">
          {sessions
            ? "No saved conversations here yet."
            : "Looking for conversations…"}
        </p>
      )}

      {recent?.map((s) => (
        <button
          className="dh-session"
          key={s.tool + ":" + s.id}
          onClick={() => resume(s)}
          title={[s.title, s.prompt, s.cwd].filter(Boolean).join("\n")}
        >
          <ToolLogo tool={s.tool} size={16} />

          <span>
            <strong>
              {s.title || s.prompt || "Untitled conversation"}
            </strong>

            <small>
              {TOOL_SHORT[s.tool]} · {relativeTime(s.updated, now)}
            </small>
          </span>
        </button>
      ))}
    </section>
  );
}

// Home ----------------------------------------------------------------------

function Dashboard({ projects }: { projects: Project[] }) {
  const selected = useDesk((s) => s.activeProjectId);
  const active = projects.find((p) => p.id === selected) ?? projects[0];

  const theme = useDesk((s) => s.preferences.theme);
  const sidebar = useDesk((s) => s.layout.sidebarOpen);
  const accountCount = useDesk((s) => s.accounts.length);
  const tabs = useDesk((s) => s.tabs);

  const chats = useChats((s) => s.chats);
  const sessions = useChats((s) => s.sessions);
  const saved = useCrews((s) => s.crews);

  const crews = useMemo(
    () =>
      isMain
        ? Object.values(saved).filter((c) =>
            projects.some((p) => p.id === c.projectId),
          )
        : [],
    [saved, projects],
  );

  const jobs = useMemo(
    () =>
      jobsFor(chats, crews, tabs).filter((j) =>
        projects.some((p) => p.id === j.projectId),
      ),
    [chats, crews, tabs, projects],
  );

  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // AgentSidebar already loads root histories on mount and focus.
  // Home takes responsibility when the sidebar is hidden.
  useEffect(() => {
    if (sidebar) return;

    loadAllSessions();

    window.addEventListener("focus", loadAllSessions);

    return () => window.removeEventListener("focus", loadAllSessions);
  }, [sidebar, projects.length, accountCount]);

  // Refresh an existing selection when returning to Home.
  // Worktrees need their own history because loadAllSessions loads roots.
  useEffect(() => {
    if (
      active.worktreeOf ||
      (sidebar && useChats.getState().sessions[active.path])
    ) {
      void loadSessions(active);
    }

    if (!active.worktreeOf) return;

    const reload = () => void loadSessions(active);

    window.addEventListener("focus", reload);

    return () => window.removeEventListener("focus", reload);
  }, [active, sidebar, accountCount]);

  const tree = projectTree(projects);

  const owned = new Set(
    crews.flatMap((c) => c.members.map((m) => m.projectId)),
  );

  const choices = tree.flatMap(({ root, worktrees }) => [
    root,
    ...worktrees.filter((p) => p === active || !owned.has(p.id)),
  ]);

  return (
    <div className="home-shell">
      <Ambient />

      <div className="home dh">
        <div className="dh-inner">
          <div className="dh-mast">
            {greeting(now, theme, jobs, active)}

            <div className="dh-tools">
              {isMain && (
                <button
                  title="New crew (⇧⌘D)"
                  aria-label="New crew for selected project"
                  onClick={() =>
                    desk().setModal({
                      kind: "crew",
                      projectId: active.id,
                    })
                  }
                >
                  <Users size={16} />
                  <span>New crew</span>
                </button>
              )}

              <button
                title="Open a file (⌘P)"
                aria-label="Open a file"
                onClick={() => desk().setQuickOpen(true)}
              >
                <Search size={16} />
              </button>

              <button
                title="Customize Desk (⌘,)"
                aria-label="Customize Desk"
                onClick={() => desk().setModal({ kind: "settings" })}
              >
                <Settings2 size={16} />
              </button>
            </div>
          </div>

          <div className="dh-console">
            <Composer project={active} choices={choices} />
            <Live jobs={jobs} projects={projects} />
          </div>

          <div className="dh-lists">
            <section className="dh-projects">
              <div className="dh-head">
                <h2>Projects</h2>

                <button onClick={() => void addProjectsFromDialog()}>
                  <FolderPlus size={14} />
                  Add project
                </button>
              </div>

              {tree.map(({ root, worktrees }) => {
                const family = [root, ...worktrees];
                const ids = new Set(family.map((p) => p.id));

                const updated = Math.max(
                  ...family.map(
                    (p) => sessions[p.path]?.[0]?.updated ?? 0,
                  ),
                  ...crews
                    .filter((c) => c.projectId === root.id)
                    .map(crewUpdated),
                );

                return (
                  <ProjectRow
                    key={root.id}
                    project={root}
                    active={ids.has(active.id)}
                    tabs={tabs.filter((t) => ids.has(t.projectId)).length}
                    jobs={jobs.filter((j) => ids.has(j.projectId))}
                    updated={updated}
                    now={now}
                  />
                );
              })}
            </section>

            <Recent
              project={active}
              sessions={sessions[active.path]}
              crews={crews}
              now={now}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

export function Home() {
  const projects = useDesk((s) => s.projects);

  return projects.length ? (
    <Dashboard projects={projects} />
  ) : (
    <Welcome />
  );
}

// First launch --------------------------------------------------------------

function Welcome() {
  return (
    <div className="home-shell">
      <Ambient />

      <div className="launcher">
        <div className="launcher-inner">
          <span className="welcome-mark">
            <DeskLogo size={36} />
          </span>

          <p className="eyebrow">Desk · AI workspace</p>

          <h1>
            Good work starts <em>here.</em>
          </h1>

          <p className="launcher-lead">
            Your projects, AI tools, and terminals. One considered workspace.
            Open a folder and make room for your next idea.
          </p>

          <button
            className="btn is-primary"
            onClick={() => void addProjectsFromDialog()}
          >
            <FolderPlus size={15} />
            Add project folder
          </button>

          <p className="launcher-hint">
            Or drop a project folder anywhere in this window.
          </p>

          <div className="welcome-features">
            <div>
              <SquareTerminal size={17} />
              <strong>Your tools, together</strong>
              <span>Claude Code, Codex, and your shell.</span>
            </div>

            <div>
              <Layers3 size={17} />
              <strong>A place for every project</strong>
              <span>Separate accounts. Persistent sessions.</span>
            </div>
          </div>

          <div className="launcher-actions">
            <button
              onClick={() =>
                useDesk.getState().setModal({ kind: "settings" })
              }
            >
              <Settings2 size={14} />
              Make Desk yours
              <kbd>⌘,</kbd>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
