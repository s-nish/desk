import { MessageCircle, SquareTerminal } from "lucide-react";
import { EXTRA_AGENTS, TOOL_LABEL, useDesk } from "../store";
import { openTerminal } from "../actions";
import { newChat } from "../chat";
import { ToolLogo } from "./ToolLogo";
import type { Agent, MenuItem, Project } from "../types";

/** Agents beyond Claude Code and Codex that have an account here. */
export function extraAgents(): Agent[] {
  const { accounts } = useDesk.getState();
  return EXTRA_AGENTS.filter((k) => accounts.some((a) => a.kind === k));
}

/** "New …" for a project, in one list: chats (Chat UI), CLI tabs, and a shell tab. */
export function startItems(project: Project, withExtras = true): MenuItem[] {
  const agents: Agent[] = ["claude", "codex", ...(withExtras ? extraAgents() : [])];
  const cliHint: Partial<Record<Agent, string>> = { claude: "⌘D", codex: "⌘E" };
  const go = (fn: () => void) => () => { useDesk.getState().selectProject(project.id); fn(); };
  const logo = (k: Agent, chat: boolean) => (
    <span className={"menu-kind-icon" + (chat ? " is-chat" : " is-cli")}>
      <ToolLogo tool={k} size={14} />
      <span className="menu-kind-badge" aria-hidden="true">{chat ? <MessageCircle size={7} strokeWidth={3} /> : <SquareTerminal size={7} strokeWidth={3} />}</span>
    </span>
  );
  return [
    ...agents.map((k): MenuItem => ({ label: `New ${TOOL_LABEL[k]} chat`, hint: k === "claude" ? "⌘N" : undefined, icon: logo(k, true), onSelect: go(() => newChat(project.id, k)) })),
    { separator: true },
    ...agents.map((k): MenuItem => ({ label: `New ${TOOL_LABEL[k]} CLI tab`, hint: cliHint[k], icon: logo(k, false), onSelect: go(() => openTerminal(project.id, k)) })),
    { label: "New shell tab", hint: "⌘J", icon: <SquareTerminal size={14} />, onSelect: go(() => openTerminal(project.id, "shell")) },
  ];
}
