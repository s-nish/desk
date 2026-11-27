import { useMemo, useState } from "react";
import { Users } from "lucide-react";
import { AGENTS, TOOL_LABEL, limitKey, projectAccount, useDesk } from "../store";
import { rootProject } from "../actions";
import { startCrew, type CrewPermission } from "../crew";
import { MAX_PARALLEL } from "../crewCore";
import { Shell } from "./Modals";
import { ToolLogo } from "./ToolLogo";
import type { Account, Agent } from "../types";

const PERMISSIONS: { id: CrewPermission; label: string; hint: string }[] = [
  { id: "ask", label: "Ask me", hint: "Crew ask before edits and commands; you approve from Desk, the notch or your phone" },
  { id: "auto", label: "Auto in worktree", hint: "Crew edit their own branch without asking; commands still ask" },
  { id: "readonly", label: "Read-only", hint: "Crew read and report; nothing changes" },
];

/** "+ Crew": pick the lead, who the crew may be, and the goal. */
export function CrewSetup({ projectId }: { projectId: string }) {
  const project = useDesk((s) => s.projects.find((p) => p.id === projectId));
  const root = project ? rootProject(project) : undefined;
  const accounts = useDesk((s) => s.accounts);
  const limits = useDesk((s) => s.limits);
  const agentAccounts = useMemo(() => accounts.filter((a) => (AGENTS as string[]).includes(a.kind)), [accounts]);
  const left = (a: Account) => {
    const l = limits[limitKey(a.kind, a.dir)];
    return l?.session ? Math.max(0, Math.round(100 - l.session.used)) : null;
  };
  // Lead: Claude Code if there is one (best at following the crew rules), with the most room.
  const firstLead = useMemo(() => {
    const ranked = [...agentAccounts].sort((a, b) => (a.kind === "claude" ? 0 : 1) - (b.kind === "claude" ? 0 : 1) || (left(b) ?? 50) - (left(a) ?? 50));
    return ranked[0] ?? (root ? projectAccount(accounts, root, "claude") : undefined);
  }, [agentAccounts]);
  const [leadId, setLeadId] = useState(firstLead?.id ?? "");
  const [allowed, setAllowed] = useState<string[]>(agentAccounts.map((a) => a.id));
  const [parallel, setParallel] = useState(4);
  const [permission, setPermission] = useState<CrewPermission>("ask");
  const [goal, setGoal] = useState("");
  if (!root) return null;
  const lead = agentAccounts.find((a) => a.id === leadId) ?? firstLead;
  const toggle = (id: string) => setAllowed((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  const ready = !!lead && !!goal.trim() && allowed.length > 0;

  const submit = () => {
    if (!ready || !lead) return;
    const desk = useDesk.getState();
    if (desk.preferences.uiMode !== "chat") desk.setPreferences({ uiMode: "chat" });
    startCrew({ projectId: root.id, lead: { tool: lead.kind as Agent, accountId: lead.id, model: lead.model ?? "", effort: lead.effort ?? "" }, allowed, maxParallel: parallel, permission, goal: goal.trim() });
    desk.setModal(null);
  };

  return (
    <Shell title="New crew">
      <form className="modal-body crew-setup" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <p className="modal-text">A <strong>lead</strong> agent plans the goal and hands pieces to a <strong>crew</strong> of agents in <strong>{root.name}</strong>, each on its own branch. It tells you only what needs you.</p>

        <div className="field">
          <span>Lead</span>
          <div className="crew-accounts">
            {agentAccounts.map((a) => (
              <button type="button" key={a.id} className={"crew-account" + (lead?.id === a.id ? " is-on" : "")} onClick={() => setLeadId(a.id)} title={`${TOOL_LABEL[a.kind]} · ${a.name}`}>
                <ToolLogo tool={a.kind as Agent} size={14} />
                <span>{TOOL_LABEL[a.kind]}<small><i style={{ background: a.color }} />{a.name}</small></span>
                {left(a) != null && <em>{left(a)}%</em>}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <span>Crew may use</span>
          <div className="crew-accounts">
            {agentAccounts.map((a) => (
              <button type="button" key={a.id} className={"crew-account is-check" + (allowed.includes(a.id) ? " is-on" : "") + ((left(a) ?? 100) < 15 ? " is-low" : "")} aria-pressed={allowed.includes(a.id)} onClick={() => toggle(a.id)} title={(left(a) ?? 100) < 15 ? "Near its usage limit" : undefined}>
                <ToolLogo tool={a.kind as Agent} size={14} />
                <span>{TOOL_LABEL[a.kind]}<small><i style={{ background: a.color }} />{a.name}</small></span>
                {left(a) != null && <em>{left(a)}%</em>}
              </button>
            ))}
          </div>
        </div>

        <div className="crew-row">
          <div className="field">
            <span>At once</span>
            <div className="crew-stepper">
              <button type="button" className="icon-btn" aria-label="Fewer" disabled={parallel <= 1} onClick={() => setParallel((n) => n - 1)}>−</button>
              <output>{parallel}</output>
              <button type="button" className="icon-btn" aria-label="More" disabled={parallel >= MAX_PARALLEL} onClick={() => setParallel((n) => n + 1)}>+</button>
            </div>
          </div>
          <div className="field">
            <span>Crew permissions</span>
            <div className="segmented">
              {PERMISSIONS.map((p) => <button type="button" key={p.id} title={p.hint} className={permission === p.id ? "is-on" : ""} onClick={() => setPermission(p.id)}>{p.label}</button>)}
            </div>
          </div>
        </div>
        <p className="crew-hint">{PERMISSIONS.find((p) => p.id === permission)?.hint}</p>

        <label className="field">
          <span>Goal</span>
          <textarea autoFocus rows={4} value={goal} placeholder="Users say the sign-up form wipes itself when the email is taken. Fix it, add a test, and check the other forms." onChange={(e) => setGoal(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit(); } }} />
        </label>

        <footer className="modal-foot">
          <button type="button" className="btn" onClick={() => useDesk.getState().setModal(null)}>Cancel</button>
          <button className="btn is-primary" disabled={!ready}><Users size={14} />Start crew <kbd>⌘↵</kbd></button>
        </footer>
      </form>
    </Shell>
  );
}
