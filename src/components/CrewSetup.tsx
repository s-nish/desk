import { useMemo, useState } from "react";
import { Check, ChevronDown, Minus, Plus, Users } from "lucide-react";
import { AGENTS, TOOL_LABEL, limitKey, useDesk } from "../store";
import { rootProject } from "../actions";
import { startCrew, type CrewPermission } from "../crew";
import { MAX_PARALLEL } from "../crewCore";
import { isAcpAgent } from "../acp";
import { Shell } from "./Modals";
import { ToolLogo } from "./ToolLogo";
import { openMenu } from "./Menu";
import type { Account, Agent } from "../types";

const PERMISSIONS: { id: CrewPermission; label: string; hint: string }[] = [
  { id: "full", label: "Full access", hint: "Crew run without asking, each sealed in its own worktree and branch. Nothing merges without you." },
  { id: "ask", label: "Ask", hint: "Crew ask before edits and commands. Approve from the board, the notch or your phone." },
  { id: "auto", label: "Auto-edit", hint: "Crew edit their own branch without asking. Commands still ask." },
  { id: "readonly", label: "Read-only", hint: "Crew read and report. Claude Code and Codex only." },
];

/** "New crew": the goal first, then who leads, who works, and how freely. */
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
  // Lead: Claude Code if there is one (it follows the crew rules best), with the most room.
  const firstLead = useMemo(() => [...agentAccounts].sort((a, b) => (a.kind === "claude" ? 0 : 1) - (b.kind === "claude" ? 0 : 1) || (left(b) ?? 50) - (left(a) ?? 50))[0], [agentAccounts]);
  const [leadId, setLeadId] = useState(firstLead?.id ?? "");
  const [allowed, setAllowed] = useState<string[]>(agentAccounts.map((a) => a.id));
  const [parallel, setParallel] = useState(4);
  const [permission, setPermission] = useState<CrewPermission>("full");
  const [goal, setGoal] = useState("");
  if (!root) return null;
  const lead = agentAccounts.find((a) => a.id === leadId) ?? firstLead;
  const usable = agentAccounts.filter((a) => allowed.includes(a.id) && !(permission === "readonly" && isAcpAgent(a.kind as Agent)));
  const ready = !!lead && !!goal.trim() && usable.length > 0;
  const toggle = (id: string) => setAllowed((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  const name = (a: Account) => `${TOOL_LABEL[a.kind]} · ${a.name}`;

  const pickLead = (at: Element) => openMenu(at, agentAccounts.map((a) => ({
    label: name(a),
    hint: left(a) != null ? `${left(a)}% left` : undefined,
    icon: <ToolLogo tool={a.kind as Agent} size={14} />,
    checked: a.id === lead?.id,
    onSelect: () => setLeadId(a.id),
  })));

  const submit = () => {
    if (!ready || !lead) return;
    const desk = useDesk.getState();
    if (desk.preferences.uiMode !== "chat") desk.setPreferences({ uiMode: "chat" });
    startCrew({ projectId: root.id, lead: { tool: lead.kind as Agent, accountId: lead.id, model: lead.model ?? "", effort: lead.effort ?? "" }, allowed: usable.map((a) => a.id), maxParallel: parallel, permission, goal: goal.trim() });
    desk.setModal(null);
  };

  return (
    <Shell title="New crew">
      <form className="modal-body crew-setup" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <div className="crew-goal">
          <textarea
            autoFocus
            rows={3}
            value={goal}
            aria-label="Goal"
            placeholder={`What should the crew do in ${root.name}?`}
            onChange={(e) => setGoal(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit(); } }}
          />
          <p>A lead plans it and hands pieces to the crew, each on its own branch. You hear only what needs you.</p>
        </div>

        <div className="crew-line">
          <span className="crew-label">Lead</span>
          {lead ? (
            <button type="button" className="crew-chip is-select" onClick={(e) => pickLead(e.currentTarget)}>
              <ToolLogo tool={lead.kind as Agent} size={13} />{name(lead)}<ChevronDown size={12} />
            </button>
          ) : <span className="crew-muted">Add an agent account first</span>}
          <span className="crew-spacer" />
          <span className="crew-label">At once</span>
          <span className="crew-stepper">
            <button type="button" aria-label="Fewer at once" disabled={parallel <= 1} onClick={() => setParallel((n) => n - 1)}><Minus size={12} /></button>
            <output>{parallel}</output>
            <button type="button" aria-label="More at once" disabled={parallel >= MAX_PARALLEL} onClick={() => setParallel((n) => n + 1)}><Plus size={12} /></button>
          </span>
        </div>

        <div className="crew-line is-top">
          <span className="crew-label">Crew</span>
          <div className="crew-pills">
            {agentAccounts.map((a) => {
              const on = allowed.includes(a.id);
              const blocked = permission === "readonly" && isAcpAgent(a.kind as Agent);
              const low = (left(a) ?? 100) < 15;
              return (
                <button type="button" key={a.id} aria-pressed={on} disabled={blocked} title={blocked ? `${TOOL_LABEL[a.kind]} can't be held to read-only` : low ? "Near its usage limit" : name(a)}
                  className={"crew-chip is-toggle" + (on && !blocked ? " is-on" : "") + (low ? " is-low" : "")} onClick={() => toggle(a.id)}>
                  {on && !blocked ? <Check size={11} className="crew-check" /> : <ToolLogo tool={a.kind as Agent} size={12} />}
                  <span>{TOOL_LABEL[a.kind].replace(/ (Code|CLI|Agent)$/, "")}</span>
                  <i style={{ background: a.color }} /><small>{a.name}</small>
                  {left(a) != null && <em>{left(a)}%</em>}
                </button>
              );
            })}
          </div>
        </div>

        <div className="crew-line">
          <span className="crew-label">Crew may</span>
          <div className="crew-seg" role="radiogroup" aria-label="Crew permissions">
            {PERMISSIONS.map((p) => <button type="button" role="radio" aria-checked={permission === p.id} key={p.id} className={permission === p.id ? "is-on" : ""} onClick={() => setPermission(p.id)}>{p.label}</button>)}
          </div>
        </div>
        <p className="crew-hint">{PERMISSIONS.find((p) => p.id === permission)?.hint}</p>

        <footer className="modal-foot">
          <button type="button" className="btn" onClick={() => useDesk.getState().setModal(null)}>Cancel</button>
          <button className="btn is-primary" disabled={!ready}><Users size={14} />Start crew<kbd>⌘↵</kbd></button>
        </footer>
      </form>
    </Shell>
  );
}
