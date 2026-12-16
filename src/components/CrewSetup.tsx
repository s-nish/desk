import { useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, Code, Gauge, Compass, Folder, FolderPlus, Minus, Plus, ScanSearch } from "lucide-react";
import { AGENTS, TOOL_LABEL, limitKey, projectTree, useDesk } from "../store";
import { addProjectFromDialog, rootProject, untrustedPath } from "../actions";
import { ipc } from "../ipc";
import { probeAcpOptions } from "../chat";
import { newCrewIcon, startCrew, type CrewPermission, type CrewRole, type CrewSeat } from "../crew";
import { petFor } from "../crewPets";
import { LEAD_FLOOR, MAX_PARALLEL, pickLead } from "../crewCore";
import { isAcpAgent } from "../acp";
import { EFFORT_LABEL, choicesFor, useModelCatalogs } from "../modelChoices";
import { PetPicker, PetTile, ShuffleButton } from "./CrewPet";
import { Shell } from "./Modals";
import { ToolLogo } from "./ToolLogo";
import { openMenu } from "./Menu";
import type { Account, Agent, Project } from "../types";

const PERMISSIONS: { id: CrewPermission; label: string; hint: string }[] = [
  { id: "full", label: "Full access", hint: "The lead and crew can run any command on this Mac without asking (Claude Code and Codex; other agents keep their own rules). They're told not to merge or push." },
  { id: "ask", label: "Ask", hint: "Claude Code asks before edits and commands; approve from the board, the notch or your phone. Codex can't ask, so it stays inside its sandbox." },
  { id: "auto", label: "Auto-edit", hint: "Claude Code edits without asking, but asks before other commands. Codex stays inside its sandbox." },
  { id: "readonly", label: "Read-only", hint: "Crew read and report. Claude Code and Codex only." },
];

const ROLES: { id: CrewRole; title: string; hint: string; icon: React.ReactNode }[] = [
  { id: "coder", title: "Coder", hint: "Writes the changes", icon: <Code size={14} /> },
  { id: "reviewer", title: "Reviewer", hint: "Checks finished work", icon: <ScanSearch size={14} /> },
];

/** A seat on an account, starting from the model and effort set for it in Settings. */
const seatOn = (a: Account): CrewSeat => ({ tool: a.kind as Agent, accountId: a.id, model: a.model ?? "", effort: a.effort ?? "" });

const accountName = (a: Account) => `${TOOL_LABEL[a.kind]} · ${a.name}`;

const trusted = (p: Project) => !p.untrusted && !untrustedPath(p.path);

/** Whether crew can make changes in a folder: each works in its own Git worktree, which
 *  needs a repository with a commit. */
function useGitReady(path: string | undefined) {
  const [result, setResult] = useState<{ path: string; state: "ready" | "none" | "empty" } | null>(null);
  useEffect(() => {
    if (!path) return;
    let live = true;
    const done = (state: "ready" | "none" | "empty") => { if (live) setResult({ path, state }); };
    ipc.gitStatus(path).then((s) => done(s.lastCommit === null ? "empty" : "ready"), () => done("none"));
    return () => { live = false; };
  }, [path]);
  return result && result.path === path ? result.state : "checking";
}

/** "New crew": where, who does what, and how freely. What to do is said in the lead's chat.
 *  Without a project, it's the user's to choose. */
export function CrewSetup({ projectId }: { projectId?: string }) {
  const [chosen, setChosen] = useState(projectId);
  const [icon, setIcon] = useState(newCrewIcon);
  const projects = useDesk((s) => s.projects);
  const project = projects.find((p) => p.id === chosen);
  const found = project && rootProject(project);
  const root = found && trusted(found) ? found : undefined;
  const git = useGitReady(root?.path);
  const accounts = useDesk((s) => s.accounts);
  const limits = useDesk((s) => s.limits);
  const agentAccounts = useMemo(() => accounts.filter((a) => (AGENTS as string[]).includes(a.kind)), [accounts]);
  useModelCatalogs(agentAccounts);
  const left = (a: Account) => {
    const l = limits[limitKey(a.kind, a.dir)];
    return l?.session ? Math.max(0, Math.round(100 - l.session.used)) : null;
  };
  // Lead, until you pick one: by usage. Leading takes little, so it gets the account with the
  // least 5-hour room that can still carry it, and the crew get the roomy ones (pickLead).
  // Off: Claude Code if there is one (it follows the crew rules best), with the most room.
  const [byUsage, setByUsage] = useState(true);
  const autoLead = useMemo(() => {
    const best = byUsage
      ? agentAccounts.find((x) => x.id === pickLead(agentAccounts.map((a) => ({ id: a.id, kind: a.kind as Agent, left: left(a) })))?.id)
      : [...agentAccounts].sort((a, b) => (a.kind === "claude" ? 0 : 1) - (b.kind === "claude" ? 0 : 1) || (left(b) ?? 50) - (left(a) ?? 50))[0];
    return best && seatOn(best);
  }, [agentAccounts, limits, byUsage]);
  const [leadPick, setLeadPick] = useState<CrewSeat>();
  const lead = leadPick ?? autoLead;
  const leadAccount = agentAccounts.find((a) => a.id === lead?.accountId);
  const leadRoom = leadAccount ? left(leadAccount) : null;
  const leadHint = leadPick || !byUsage ? "Plans and delegates"
    : agentAccounts.length < 2 || leadRoom == null ? "Plans and delegates · picked by usage"
    : leadRoom >= LEAD_FLOOR ? `Auto by usage · ${leadRoom}% of 5h left`
    : `Auto · all low, most room (${leadRoom}% left)`;
  const [roles, setRoles] = useState<Partial<Record<CrewRole, CrewSeat>>>({});
  const [allowed, setAllowed] = useState<string[]>(agentAccounts.map((a) => a.id));
  const [parallel, setParallel] = useState(4);
  const [permission, setPermission] = useState<CrewPermission>("full");
  // Desk can only hold Claude Code and Codex to read-only.
  const blocked = (tool: Account["kind"]) => permission === "readonly" && isAcpAgent(tool as Agent);
  const usable = agentAccounts.filter((a) => allowed.includes(a.id) && !blocked(a.kind));
  const badRole = ROLES.find((r) => { const seat = roles[r.id]; return seat && blocked(seat.tool); });
  // Where crew make changes: each in its own worktree (needs Git with a commit) or all in the
  // project folder. Until you choose, worktrees when the project can have them.
  const [where, setWhere] = useState<"auto" | "folder" | "worktrees">("auto");
  const gitReady = git === "ready";
  const worktrees = where === "auto" ? gitReady : where === "worktrees";
  const noGit = root && permission !== "readonly" && worktrees && (git === "none" || git === "empty");
  const ready = !!root && !!lead && usable.length > 0 && !badRole && !noGit;
  const problem = noGit ? `${root.name} ${git === "none" ? "isn't a Git repository" : "has no commits yet"}. Worktrees need a repository with a commit. Choose Project folder, or set up Git first.` : badRole ? `${badRole.title}: ${TOOL_LABEL[roles[badRole.id]!.tool]} can't be read-only. Pick Claude Code or Codex.` : !usable.length ? "Let the lead use at least one account." : "";
  const toggle = (id: string) => setAllowed((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));

  const pickProject = (at: Element) => openMenu(at, [
    ...projectTree(projects).map((t) => t.root).filter(trusted).map((p) => ({
      label: p.name, hint: p.path, icon: <Folder size={14} />, checked: p.id === root?.id, onSelect: () => setChosen(p.id),
    })),
    { separator: true },
    {
      label: "Choose a folder…",
      icon: <FolderPlus size={14} />,
      onSelect: () => void addProjectFromDialog("Choose a folder for the crew").then((p) => {
        if (!p) return;
        if (trusted(rootProject(p))) setChosen(p.id);
        else useDesk.getState().toast("Crews only run in projects you trust.");
      }),
    },
  ]);

  const submit = () => {
    if (!ready || !lead || (git === "checking" && permission !== "readonly" && worktrees)) return;
    const desk = useDesk.getState();
    startCrew({ projectId: root.id, lead, roles, allowed: usable.map((a) => a.id), maxParallel: parallel, permission, icon, worktrees: permission === "readonly" ? true : worktrees, byUsage });
    desk.setModal(null);
  };

  return (
    <Shell title="New crew">
      <form
        className="crew-setup"
        onSubmit={(e) => { e.preventDefault(); submit(); }}
        onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit(); } }}
      >
        <div className="crew-scroll">
          <div className="crew-panel">
            <div className="crew-seat">
              <span className="crew-tile"><Folder size={14} /></span>
              <span className="crew-setting-text"><strong>Project</strong><small>Where the crew works</small></span>
              <span className="crew-picks">
                <button type="button" className={"crew-pick" + (root ? "" : " is-ask")} autoFocus={!root} aria-label="Project" title={root?.path} onClick={(e) => pickProject(e.currentTarget)}>
                  <span>{root ? root.name : "Choose a project or folder"}</span><ChevronDown size={12} />
                </button>
                {root && <small className="crew-path">{root.path}</small>}
              </span>
            </div>
            {permission !== "readonly" && (
              <div className="crew-setting is-stacked">
                <span className="crew-setting-text"><strong>Crew work in</strong><small>{worktrees ? "Each crew member gets its own branch and worktree, so parallel work never collides. You review and merge." : "Everyone edits the project folder directly. No Git needed; the lead keeps crew on separate files."}</small></span>
                <div className="crew-seg" role="radiogroup" aria-label="Crew work in">
                  <button type="button" role="radio" aria-checked={!worktrees} className={!worktrees ? "is-on" : ""} onClick={() => setWhere("folder")}>Project folder</button>
                  <button type="button" role="radio" aria-checked={worktrees} className={worktrees ? "is-on" : ""} disabled={!!root && git !== "ready" && git !== "checking"} title={!root || gitReady ? undefined : `${root.name} ${git === "none" ? "isn't a Git repository" : "has no commits yet"}`} onClick={() => setWhere("worktrees")}>New worktrees</button>
                </div>
              </div>
            )}
            <div className="crew-seat is-icon">
              <PetTile pet={petFor(icon, "")} />
              <span className="crew-setting-text"><strong>Icon</strong><small>{petFor(icon, "").name}</small></span>
              <ShuffleButton value={icon} onPick={setIcon} />
              <PetPicker value={icon} onPick={setIcon} />
            </div>
          </div>

          <div className="crew-panel">
            <div className="crew-setting">
              <span className="crew-setting-text"><strong>Pick by usage</strong><small>{byUsage ? "The lead takes the tightest account that can still lead; crew get the roomiest ones (5h limit)." : "Off: Claude Code with the most room leads, and crew go wherever the lead puts them."}</small></span>
              <button type="button" role="switch" aria-checked={byUsage} aria-label="Pick by usage" className={"toggle-track" + (byUsage ? " is-on" : "")} onClick={() => setByUsage((v) => !v)}><span /></button>
            </div>
            <SeatRow title="Lead" hint={leadHint} icon={<Compass size={14} />} seat={lead} accounts={agentAccounts} left={left} auto={byUsage ? { on: !leadPick, pick: () => setLeadPick(undefined) } : undefined} onChange={(seat) => seat && setLeadPick(seat)} />
            {ROLES.map((r) => (
              <SeatRow key={r.id} title={r.title} hint={r.hint} icon={r.icon} optional seat={roles[r.id]} accounts={agentAccounts.filter((a) => !blocked(a.kind))} left={left}
                onChange={(seat) => setRoles((all) => ({ ...all, [r.id]: seat }))} />
            ))}
          </div>

          <div className="crew-panel">
            <div className="crew-setting is-stacked">
              <span className="crew-setting-text"><strong>Accounts the lead can pick from</strong><small>For any work you haven't assigned above</small></span>
              <div className="crew-pills">
                {agentAccounts.map((a) => {
                  const off = blocked(a.kind);
                  const on = allowed.includes(a.id) && !off;
                  const room = left(a);
                  return (
                    <button type="button" key={a.id} aria-pressed={on} disabled={off} title={off ? `${TOOL_LABEL[a.kind]} can't be read-only` : accountName(a)}
                      className={"crew-chip" + (on ? " is-on" : "")} onClick={() => toggle(a.id)}>
                      {on ? <Check size={12} /> : <ToolLogo tool={a.kind as Agent} size={12} />}
                      <span>{TOOL_LABEL[a.kind].replace(/ (Code|CLI|Agent)$/, "")}</span><small>{a.name}</small>
                      {room != null && <em className={room < 15 ? "is-low" : ""} title="Left in the 5-hour limit">{room}%</em>}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="crew-setting">
              <span className="crew-setting-text"><strong>Run at once</strong><small>Extra crew wait for a free slot</small></span>
              <span className="crew-stepper">
                <button type="button" aria-label="Fewer at once" disabled={parallel <= 1} onClick={() => setParallel((n) => n - 1)}><Minus size={12} /></button>
                <output>{parallel}</output>
                <button type="button" aria-label="More at once" disabled={parallel >= MAX_PARALLEL} onClick={() => setParallel((n) => n + 1)}><Plus size={12} /></button>
              </span>
            </div>
            <div className="crew-setting is-stacked">
              <span className="crew-setting-text"><strong>Crew permissions</strong><small>{PERMISSIONS.find((p) => p.id === permission)?.hint}</small></span>
              <div className="crew-seg" role="radiogroup" aria-label="Crew permissions">
                {PERMISSIONS.map((p) => <button type="button" role="radio" aria-checked={permission === p.id} key={p.id} className={permission === p.id ? "is-on" : ""} onClick={() => setPermission(p.id)}>{p.label}</button>)}
              </div>
            </div>
          </div>
        </div>

        <footer className="crew-foot">
          <span className={"crew-problem" + (root ? "" : " is-hint")} role="status">{root ? problem : "Choose where the crew works."}</span>
          <button type="button" className="crew-btn" onClick={() => useDesk.getState().setModal(null)}>Cancel</button>
          <button type="submit" className="crew-btn is-primary" autoFocus={!!root} disabled={!ready}>Create crew<kbd>⌘↵</kbd></button>
        </footer>
      </form>
    </Shell>
  );
}

/** One job: who does it, on which model, thinking how hard. An optional one can be left to the lead. */
function SeatRow({ title, hint, icon, seat, accounts, left, optional, auto, onChange }: {
  title: string;
  hint: string;
  icon: React.ReactNode;
  seat: CrewSeat | undefined;
  accounts: Account[];
  left: (a: Account) => number | null;
  optional?: boolean;
  /** Desk picks the account by usage until you choose one. */
  auto?: { on: boolean; pick(): void };
  onChange: (seat: CrewSeat | undefined) => void;
}) {
  const account = useDesk((s) => s.accounts.find((a) => a.id === seat?.accountId));
  const [loading, setLoading] = useState(false);
  const { models, efforts, needsLoad } = seat && account ? choicesFor(account, seat.model) : { models: [], efforts: [], needsLoad: false };

  const pickAccount = (at: Element) => openMenu(at, [
    ...(optional ? [{ label: "Lead decides", checked: !seat, onSelect: () => onChange(undefined) }, { separator: true }] : []),
    ...(auto ? [{ label: "Auto, by 5h usage", hint: "Tightest account that can lead; crew get the roomy ones", icon: <Gauge size={14} />, checked: auto.on, onSelect: auto.pick }, { separator: true }] : []),
    ...accounts.map((a) => ({
      label: accountName(a),
      hint: left(a) != null ? `${left(a)}% left` : undefined,
      icon: <ToolLogo tool={a.kind as Agent} size={14} />,
      checked: !auto?.on && a.id === seat?.accountId,
      onSelect: () => onChange(seatOn(a)),
    })),
  ]);

  const load = () => {
    if (!account || !isAcpAgent(account.kind)) return;
    setLoading(true);
    probeAcpOptions(account.kind, account)
      .catch((e) => useDesk.getState().toast(e instanceof Error ? e.message : String(e), "error"))
      .finally(() => setLoading(false));
  };

  const pickModel = (at: Element) => {
    if (!seat || !account) return;
    const set = (model: string) => {
      // An effort the new model doesn't offer goes back to its default.
      const keep = choicesFor(account, model).efforts.some((x) => x.id === seat.effort);
      onChange({ ...seat, model, effort: keep ? seat.effort : "" });
    };
    openMenu(at, [
      { label: "Default model", hint: `Set in ${TOOL_LABEL[seat.tool]}`, checked: !seat.model, onSelect: () => set("") },
      ...models.map((m) => ({ label: m.label, hint: m.hint, checked: m.id === seat.model, onSelect: () => set(m.id) })),
      ...(needsLoad ? [{ separator: true }, { label: `Load ${TOOL_LABEL[seat.tool]}'s models`, hint: "Starts it for a moment", onSelect: load }] : []),
    ]);
  };

  const pickEffort = (at: Element) => {
    if (!seat) return;
    openMenu(at, [
      { label: "Default effort", checked: !seat.effort, onSelect: () => onChange({ ...seat, effort: "" }) },
      ...efforts.map((x) => ({ label: x.label, checked: x.id === seat.effort, onSelect: () => onChange({ ...seat, effort: x.id }) })),
    ]);
  };

  const modelName = seat?.model ? models.find((m) => m.id === seat.model)?.label ?? seat.model : "Default model";
  const effortName = seat?.effort ? efforts.find((x) => x.id === seat.effort)?.label ?? EFFORT_LABEL[seat.effort] ?? seat.effort : "Default effort";

  return (
    <div className="crew-seat">
      <span className="crew-tile">{icon}</span>
      <span className="crew-setting-text"><strong>{title}</strong><small>{hint}</small></span>
      <span className="crew-picks">
        <button type="button" className={"crew-pick" + (seat ? "" : " is-unset")} aria-label={`${title}: agent and account`} title={account ? accountName(account) : undefined} onClick={(e) => pickAccount(e.currentTarget)}>
          {account && <ToolLogo tool={account.kind as Agent} size={13} />}
          <span>{account ? accountName(account) : optional ? "Lead decides" : "Choose an agent"}</span><ChevronDown size={12} />
        </button>
        {seat && account && (
          <span className="crew-picks-model">
            <button type="button" className="crew-pick" disabled={loading} aria-label={`${title}: model`} title={modelName} onClick={(e) => pickModel(e.currentTarget)}>
              <span>{loading ? "Loading models…" : modelName}</span><ChevronDown size={12} />
            </button>
            {efforts.length > 0 && (
              <button type="button" className="crew-pick is-quiet" aria-label={`${title}: effort`} onClick={(e) => pickEffort(e.currentTarget)}>
                <span>{effortName}</span><ChevronDown size={12} />
              </button>
            )}
          </span>
        )}
      </span>
    </div>
  );
}
