import { Channel, invoke } from "@tauri-apps/api/core";
import type { AgentSession, Tool, DetectedAccount, DirEntry, GitStatus, SearchResults, Worktree, UsageLimits } from "./types";

export interface SpawnOpts {
  cwd: string;
  command: string | null;
  env: Record<string, string>;
  unset: string[];
  ssh?: string | null;
  keepShell?: boolean;
  cols: number;
  rows: number;
}

export const ipc = {
  exit: () => invoke<void>("workspace_exit"),
  ptySpawn(opts: SpawnOpts, onData: (bytes: Uint8Array) => void): Promise<number> {
    const channel = new Channel<ArrayBuffer>();
    channel.onmessage = (buf) => onData(new Uint8Array(buf));
    return invoke("pty_spawn", { opts, onData: channel });
  },
  ptyWrite: (id: number, data: string) => invoke<void>("pty_write", { id, data }),
  ptyWriteBytes: (id: number, data: number[]) => invoke<void>("pty_write_bytes", { id, data }),
  ptyResize: (id: number, cols: number, rows: number) => invoke<void>("pty_resize", { id, cols, rows }),
  ptyKill: (id: number) => invoke<void>("pty_kill", { id }),
  chatSpawn(opts: { cwd: string; args: string[]; env: Record<string, string>; unset: string[]; stdin: boolean }, onLine: (line: string) => void): Promise<number> {
    const channel = new Channel<string>();
    channel.onmessage = onLine;
    return invoke("chat_spawn", { opts, onLine: channel });
  },
  chatWrite: (id: number, line: string) => invoke<void>("chat_write", { id, line }),
  chatKill: (id: number) => invoke<void>("chat_kill", { id }),
  sandboxRun: (args: string[], opts: { stdin?: string; stdinBase64?: string; secrets?: { name: string; key: string }[]; timeoutSecs?: number } = {}) =>
    invoke<{ code: number | null; stdout: string; stderr: string }>("sandbox_run", { opts: { args, ...opts } }),
  sandboxResource: (name: string) => invoke<string>("sandbox_resource", { name }),
  sandboxHelper: (name: string) => invoke<string>("sandbox_helper", { name }),
  sandboxBridge: (key: string, conf: string) => invoke<{ bin: string; conf: string }>("sandbox_bridge", { key, conf }),
  sandboxSecretSet: (key: string, value: string) => invoke<void>("sandbox_secret_set", { key, value }),
  sandboxSecretHas: (key: string) => invoke<boolean>("sandbox_secret_has", { key }),
  sandboxSecretDelete: (key: string) => invoke<void>("sandbox_secret_delete", { key }),
  notchUpdate: (payload: unknown) => invoke<void>("notch_update", { payload }),
  remoteUpdate: (payload: unknown) => invoke<void>("remote_update", { payload }),
  trayUpdate: (items: { id: string; label: string; detail: string; waiting: boolean }[]) => invoke<void>("tray_update", { items }),
  attachmentSave: (name: string, data: string) => invoke<string>("attachment_save", { name, data }),
  attachmentImage: (path: string) => invoke<{ mediaType: string; data: string }>("attachment_image", { path }),
  codexModels: (dir: string | null) => invoke<{ id: string; label: string; description?: string; efforts?: string[]; defaultEffort?: string }[]>("codex_models", { dir }),
  chatContext: (tool: string, dir: string | null, cwd: string, id: string) =>
    invoke<{ used: number; window: number; model?: string } | null>("chat_context", { tool, dir, cwd, id }),
  chatHistory: (tool: string, dir: string | null, cwd: string, id: string) =>
    invoke<{ records: Record<string, unknown>[]; truncated: boolean }>("chat_history", { tool, dir, cwd, id }),
  ptySetBackground: (id: number, background: boolean) => invoke<void>("pty_set_background", { id, background }),

  accountsDetect: () => invoke<DetectedAccount[]>("accounts_detect"),
  accountInspect: (kind: string, dir: string | null) => invoke<DetectedAccount>("account_inspect", { kind, dir }),
  accountUsage: (path: string, dirs: (string | null)[]) =>
    invoke<{ dir: string | null; sessions: number; lastUsed: number; exact: boolean }[]>("account_usage", { path, dirs }),
  accountCreate: (kind: string, name: string) => invoke<string>("account_create", { kind, name }),
  toolInstalled: (bins: string[]) => invoke<boolean>("tool_installed", { bins }),

  sshSavePassword: (id: string, password: string) => invoke<void>("ssh_save_password", { id, password }),
  sshForgetPassword: (id: string) => invoke<void>("ssh_forget_password", { id }),
  sshHasPassword: (id: string) => invoke<boolean>("ssh_has_password", { id }),

  stateLoad: () => invoke<unknown>("state_load"),
  /** The main window's saved state (settings and accounts every window shares). */
  stateLoadMain: () => invoke<unknown>("state_load_main"),
  windowNew: () => invoke<string>("window_new"),
  windowLabels: () => invoke<string[]>("window_labels"),
  /** Closes this (extra) window for good. */
  windowForget: () => invoke<void>("window_forget"),
  /** Brings this window forward. */
  windowFocus: () => invoke<void>("window_focus"),
  stateSave: (state: unknown) => invoke<void>("state_save", { state }),

  listDir: (path: string) => invoke<DirEntry[]>("fs_list_dir", { path }),
  listFiles: (root: string) => invoke<string[]>("fs_list_files", { root }),
  readFile: (path: string) => invoke<{ content: string; mtime: number }>("fs_read", { path }),
  readBytes: (path: string) => invoke<ArrayBuffer>("fs_read_bytes", { path }),
  openDefault: (path: string) => invoke<void>("open_default", { path }),
  writeFile: (path: string, content: string) => invoke<number>("fs_write", { path, content }),
  createFile: (path: string) => invoke<void>("fs_create_file", { path }),
  createDir: (path: string) => invoke<void>("fs_create_dir", { path }),
  rename: (from: string, to: string) => invoke<void>("fs_rename", { from, to }),
  trash: (path: string) => invoke<void>("fs_trash", { path }),
  watch: (root: string) => invoke<void>("fs_watch", { root }),
  unwatch: (root: string) => invoke<void>("fs_unwatch", { root }),
  gitBranch: (root: string) => invoke<string | null>("git_branch", { root }),
  gitStatus: (root: string) => invoke<GitStatus>("git_status", { root }),
  gitDiff: (root: string, path: string, staged: boolean) => invoke<string>("git_diff", { root, path, staged }),
  gitStage: (root: string, path: string, staged: boolean) => invoke<void>("git_stage", { root, path, staged }),
  gitCommit: (root: string, message: string) => invoke<string>("git_commit", { root, message }),
  gitChangeCount: (root: string) => invoke<number>("git_change_count", { root }),
  gitStageAll: (root: string, staged: boolean) => invoke<void>("git_stage_all", { root, staged }),
  gitDiscard: (root: string, path: string) => invoke<void>("git_discard", { root, path }),
  gitWorktrees: (root: string) => invoke<Worktree[]>("git_worktrees", { root }),
  gitBranches: (root: string) => invoke<string[]>("git_branches", { root }),
  gitWorktreePath: (root: string, branch: string) => invoke<string>("git_worktree_path", { root, branch }),
  gitWorktreeAdd: (root: string, branch: string, base: string) => invoke<string>("git_worktree_add", { root, branch, base }),
  browserOpen: (url: string, x: number, y: number, width: number, height: number, slot?: "x") => invoke<void>("browser_open", { url, x, y, width, height, slot }),
  browserBounds: (x: number, y: number, width: number, height: number, visible: boolean, slot?: "x") => invoke<void>("browser_bounds", { x, y, width, height, visible, slot }),
  browserCommand: (action: "back" | "forward" | "reload" | "pick" | "unpick", slot?: "x") => invoke<void>("browser_command", { action, slot }),
  browserClose: (slot?: "x") => invoke<void>("browser_close", { slot }),
  ghRun: (cwd: string, args: string[], config: string | null) => invoke<string>("gh_run", { cwd, args, config }),
  gitPush: (root: string, config: string | null) => invoke<void>("git_push", { root, config }),
  gitBranchStat: (root: string, base: string) => invoke<[number, number, number]>("git_branch_stat", { root, base }),
  gitCommitsSince: (root: string, base: string) => invoke<string[]>("git_commits_since", { root, base }),
  ghPrWorktree: (root: string, number: number, config: string | null) => invoke<{ path: string; branch: string }>("gh_pr_worktree", { root, number, config }),
  gitTaskWorktree: (root: string, slug: string) => invoke<{ path: string; branch: string; base: string }>("git_task_worktree", { root, slug }),
  gitWorktreeRemove: (root: string, path: string, force: boolean) => invoke<void>("git_worktree_remove", { root, path, force }),
  gitBranchDelete: (root: string, branch: string) => invoke<void>("git_branch_delete", { root, branch }),
  sessionTrash: (tool: Tool, dir: string | null, cwd: string, id: string) => invoke<number>("session_trash", { tool, dir, cwd, id }),
  sessionsList: (project: string, claude: (string | null)[], codex: (string | null)[]) => invoke<AgentSession[]>("sessions_list", { project, claude, codex }),
  usageLimits: (claude: (string | null)[], codex: (string | null)[]) => invoke<UsageLimits[]>("usage_limits", { claude, codex }),
  usageRefresh: (claude: (string | null)[], codex: (string | null)[]) => invoke<UsageLimits[]>("usage_refresh", { claude, codex }),
  remoteStatus: () => invoke<{ running: boolean; port: number; page: boolean; devices: { hash: string; name: string; login: string; added: number; lastSeen: number }[] }>("remote_status"),
  remoteEnable: (on: boolean) => invoke<void>("remote_enable", { on }),
  remotePair: () => invoke<string>("remote_pair"),
  remoteRevoke: (hash: string) => invoke<void>("remote_revoke", { hash }),
  remoteLog: () => invoke<string[]>("remote_log"),
  remoteTailscale: () => invoke<{ installed: boolean; running: boolean; url: string | null; detail: string }>("remote_tailscale"),
  remoteServe: (on: boolean) => invoke<void>("remote_serve", { on }),
  remoteQr: (text: string) => invoke<string>("remote_qr", { text }),
  claudeTabHook: (dir: string | null, cwd: string, limits: boolean, launch: string) => invoke<{ settings: string; env: Record<string, string> }>("claude_tab_hook", { dir, cwd, limits, launch }),
  claudeLiveSession: (launch: string) => invoke<string | null>("claude_live_session", { launch }),
  codexLiveSession: (dir: string | null, prefix: string) => invoke<string | null>("codex_live_session", { dir, prefix }),
  codexOwnTitle: (dir: string | null, cwd: string) => invoke<boolean>("codex_own_title", { dir, cwd }),
  claudeSessionState: (dir: string | null, cwd: string, id: string) => invoke<"resumable" | "empty" | "missing">("claude_session_state", { dir, cwd, id }),
  attention: (count: number, bounce: boolean) => invoke<void>("attention", { count, bounce }),
  search: (root: string, query: string, caseSensitive: boolean) => invoke<SearchResults>("project_search", { root, query, caseSensitive }),
  replace: (root: string, query: string, replacement: string, caseSensitive: boolean, snapshots: { path: string; original: string }[]) => invoke<{ modified: string[]; errors: string[] }>("project_replace", { root, query, replacement, caseSensitive, snapshots }),
  pathExists: (path: string) => invoke<boolean>("path_exists", { path }),

  openExternal: (url: string) => invoke<void>("open_external", { url }),
  reveal: (path: string) => invoke<void>("reveal_in_finder", { path }),
};

export function errorText(e: unknown): string {
  return typeof e === "string" ? e : e instanceof Error ? e.message : JSON.stringify(e);
}
