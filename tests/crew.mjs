// Crews, the pure part (src/crewCore.ts): states, slots, report text, instructions.
import ts from "typescript";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const root = new URL("..", import.meta.url).pathname;
const source = readFileSync(`${root}src/crewCore.ts`, "utf8");
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const core = await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);

const failures = [];
const check = (name, fn) => { try { fn(); } catch (e) { failures.push(`${name}: ${e.message}`); } };
const label = (t) => ({ claude: "Claude Code", codex: "Codex", gemini: "Gemini CLI" })[t] ?? t;
const member = (over) => ({ name: "a", chatId: "c", tool: "claude", accountId: "x", model: "", effort: "", readonly: false, task: "do it", state: "running", branch: null, sessionId: null, cwd: null, projectId: null, startedAt: 0, updatedAt: 0, ...over });

check("names are cleaned to file-safe slugs", () => {
  assert.equal(core.cleanName("  Fix Form! "), "fix-form");
  assert.equal(core.cleanName("../../etc"), "etc");
  assert.equal(core.cleanName("!!!"), null);
  assert.equal(core.cleanName("x".repeat(50)).length, 32);
});

check("modes follow the crew permission", () => {
  assert.equal(core.memberMode("claude", "ask", false), "default");
  assert.equal(core.memberMode("claude", "full", false), "bypassPermissions");
  assert.equal(core.memberMode("codex", "full", false), "danger-full-access");
  assert.equal(core.memberMode("codex", "full", true), "read-only");
  assert.equal(core.memberMode("claude", "auto", false), "acceptEdits");
  assert.equal(core.memberMode("claude", "auto", true), "plan");
  assert.equal(core.memberMode("codex", "readonly", false), "read-only");
  assert.equal(core.memberMode("codex", "ask", false), "workspace-write");
  assert.equal(core.memberMode("gemini", "ask", false), "");
});

check("state from the chat", () => {
  const user = { kind: "user", text: "go" };
  assert.equal(core.stateOf({ status: "running", items: [user] }, "starting"), "running");
  assert.equal(core.stateOf({ status: "running", items: [user, { kind: "approval", state: "pending" }] }, "running"), "waiting");
  assert.equal(core.stateOf({ status: "idle", items: [user, { kind: "assistant", text: "done" }] }, "running"), "done");
  assert.equal(core.stateOf({ status: "idle", items: [user, { kind: "notice", text: "boom", tone: "error" }] }, "running"), "failed");
  assert.equal(core.stateOf({ status: "idle", items: [user, { kind: "notice", text: "Stopped." }] }, "running"), "stopped");
  // Not sent yet: keeps what it was.
  assert.equal(core.stateOf({ status: "idle", items: [] }, "starting"), "starting");
  // Chat gone (Desk restarted) while working.
  assert.equal(core.stateOf(undefined, "running"), "interrupted");
  assert.equal(core.stateOf(undefined, "done"), "done");
  // Reopened from its transcript, idle: not "done" until it actually runs again.
  assert.equal(core.stateOf({ status: "idle", items: [user, { kind: "tool", name: "Bash" }] }, "interrupted"), "interrupted");
  assert.equal(core.stateOf({ status: "running", items: [user] }, "interrupted"), "running");
});

check("last answer skips tools", () => {
  assert.equal(core.lastAnswer([{ kind: "assistant", text: "first" }, { kind: "tool", name: "Bash" }]), "first");
  assert.equal(core.lastAnswer([{ kind: "notice", text: "no auth", tone: "error" }]), "Error: no auth");
  assert.equal(core.lastAnswer([]), "");
});

check("only free slots start", () => {
  const members = [member({ name: "a", state: "running" }), member({ name: "b", state: "queued" }), member({ name: "c", state: "queued" }), member({ name: "d", state: "done" })];
  assert.deepEqual(core.startable(members, 2).map((m) => m.name), ["b"]);
  assert.deepEqual(core.startable(members, 1).map((m) => m.name), []);
  assert.deepEqual(core.startable(members, 4).map((m) => m.name), ["b", "c"]);
  // Waiting on the user still holds its slot.
  assert.deepEqual(core.startable([member({ state: "waiting" }), member({ name: "q", state: "queued" })], 1).map((m) => m.name), []);
});

check("report wakes the lead with what changed and a tally", () => {
  const done = { member: member({ name: "fix-form", state: "done", branch: "crew/fix-form" }), answer: "Fixed it. " + "x".repeat(900), changes: "2 uncommitted files" };
  const wait = { member: member({ name: "tests", tool: "codex", state: "waiting" }), answer: "", asking: "Bash: npm test" };
  const run = { member: member({ name: "audit", tool: "gemini", state: "running" }), answer: "" };
  const text = core.reportText([done, wait], [done, wait, run], label);
  assert.ok(text.startsWith("<crew-report>") && text.endsWith("</crew-report>"));
  assert.match(text, /## fix-form \(Claude Code\) finished on crew\/fix-form, 2 uncommitted files/);
  assert.match(text, /## tests \(Codex\) waiting on the user/);
  assert.match(text, /Asking: Bash: npm test/);
  assert.ok(!text.includes("x".repeat(700)), "answers are clipped");
  assert.match(text, /Crew: 1 done, 1 waiting, 1 running\./);
});

check("list text", () => {
  assert.match(core.listText([], label), /No crew yet/);
  const line = core.listText([{ member: member({ name: "fix", state: "done", branch: "crew/fix" }), answer: "" }], label);
  assert.match(line, /^fix\s+Claude Code\s+finished\s+crew\/fix$/);
});

check("lead instructions say to end the turn and never merge", () => {
  const text = core.leadInstructions({ maxParallel: 3, permission: "ask", agents: "claude/Personal" });
  assert.match(text, /END YOUR TURN/);
  assert.match(text, /Never merge/);
  assert.match(text, /At most 3 run at once/);
  assert.match(text, /claude\/Personal/);
});

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("crew: all checks passed");
