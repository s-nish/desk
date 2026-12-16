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

const petSource = ts.transpileModule(readFileSync(`${root}src/crewPets.ts`, "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const pets = await import(`data:text/javascript;base64,${Buffer.from(petSource).toString("base64")}`);

check("every character is a full grid with a color for each letter", () => {
  assert.equal(new Set(pets.PETS.map((p) => p.id)).size, pets.PETS.length);
  for (const p of pets.PETS) {
    const rows = p.art.trim().split(/\s+/);
    assert.ok(rows.length === 16 && rows.every((r) => r.length === 8), p.id);
    const { body, eyes } = pets.petLayers(p);
    assert.ok(eyes.length, `${p.id} has eyes`);
    for (const part of [...body, ...eyes]) assert.match(part.color ?? "", /^#[0-9a-f]{6}$/, p.id);
  }
});

check("crews keep their character, and new ones get one nobody has", () => {
  assert.equal(pets.petFor("fox", "x").id, "fox");
  assert.equal(pets.petFor(undefined, "crew-1").id, pets.petFor("gone", "crew-1").id);
  const ids = pets.PETS.map((p) => p.id);
  assert.equal(pets.freshPet(ids.filter((id) => id !== "frog")), "frog");
  assert.ok(ids.includes(pets.freshPet(ids, () => 0.999)));
  for (const r of [0, 0.5, 0.999]) assert.notEqual(pets.otherPet("cat", () => r), "cat");
});

check("names are cleaned to file-safe slugs", () => {
  assert.equal(core.cleanName("  Fix Form! "), "fix-form");
  assert.equal(core.cleanName("../../etc"), "etc");
  assert.equal(core.cleanName("!!!"), null);
  assert.equal(core.cleanName("x".repeat(50)).length, 32);
});

check("the lead follows the crew's permission, and the crew follows the lead", () => {
  assert.equal(core.leadMode("claude", "full"), "bypassPermissions");
  assert.equal(core.leadMode("claude", "auto"), "acceptEdits");
  assert.equal(core.leadMode("codex", "full"), "danger-full-access");
  assert.equal(core.leadMode("claude", "readonly"), "default");
  assert.equal(core.leadMode("codex", "readonly"), "workspace-write", "it has to reach Desk");
  assert.equal(core.leadMode("grok", "full"), "");
  assert.equal(core.permissionFromLead("bypassPermissions", "ask"), "full");
  assert.equal(core.permissionFromLead("default", "full"), "ask");
  assert.equal(core.permissionFromLead("workspace-write", "full"), "ask");
  assert.equal(core.permissionFromLead("workspace-write", "auto"), "auto");
  assert.equal(core.permissionFromLead("plan", "full"), null, "planning doesn't change the crew");
  assert.equal(core.permissionFromLead("bypassPermissions", "readonly"), null, "read-only crews stay read-only");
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

check("a role the user set wins over the lead's flags", () => {
  const roles = { coder: { tool: "codex", accountId: "acc1", model: "gpt-6.2-astra", effort: "medium" } };
  const ask = (over) => ({ role: "", agent: "", account: "", model: "", effort: "", ...over });
  const seat = core.resolveSeat(roles, ask({ role: "coder", agent: "claude", model: "opus", effort: "max" }));
  assert.deepEqual([seat.agent, seat.account, seat.model, seat.effort, seat.role], ["codex", "acc1", "gpt-6.2-astra", "medium", "coder"]);
  assert.ok(seat.seat);
  // A role left to the lead needs an agent, and uses the lead's flags.
  assert.match(core.resolveSeat(roles, ask({ role: "reviewer" })), /left the reviewer to you/);
  const own = core.resolveSeat(roles, ask({ role: "reviewer", agent: "claude", model: "opus" }));
  assert.deepEqual([own.agent, own.model, own.role, own.seat], ["claude", "opus", "reviewer", undefined]);
  assert.match(core.resolveSeat(roles, ask({ role: "boss" })), /Unknown role/);
  // Crews saved before roles.
  assert.equal(core.resolveSeat(undefined, ask({ agent: "codex" })).agent, "codex");
  assert.match(core.resolveSeat(undefined, ask({})), /Pick an --agent/);
});

check("a pinned default overrides the account's; an unpinned one doesn't", () => {
  assert.deepEqual(core.memberChoice(member({ pinned: true })), { model: "", effort: "" });
  assert.deepEqual(core.memberChoice(member({})), {});
  assert.deepEqual(core.memberChoice(member({ model: "opus" })), { model: "opus" });
});

check("the lead hears about roles only when the user set them", () => {
  const base = { maxParallel: 3, permission: "full", agents: "claude/Personal" };
  assert.doesNotMatch(core.leadInstructions(base), /The user chose who does/);
  const text = core.leadInstructions({ ...base, roles: { coder: "Codex gpt-6.2-astra", reviewer: "Claude Code opus" } });
  assert.match(text, /coder = Codex gpt-6\.2-astra; reviewer = Claude Code opus/);
  assert.match(text, /--role coder or --role reviewer/);
  assert.match(text, /review its branch/);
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
  assert.match(text, /already greeted the user/);
  assert.match(text, /without spawning anyone/);
});

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
check("the sidebar line says what matters most", () => {
  const crew = (members, more = {}) => ({ members, status: "", createdAt: 5, ...more });
  const on = (...states) => states.map((state, i) => member({ name: `m${i + 1}`, state, updatedAt: 10 + i }));
  assert.equal(core.crewLine(crew([], { fresh: true }), false), "Not started yet");
  assert.equal(core.crewLine(crew([]), true), "Lead is thinking");
  assert.equal(core.crewLine(crew(on("running")), true), "m1 is working");
  assert.equal(core.crewLine(crew(on("running", "starting")), false), "m1 and m2 are working");
  assert.equal(core.crewLine(crew(on("running", "running", "running")), false), "3 crew are working");
  assert.equal(core.crewLine(crew(on("running", "waiting")), false), "m2 needs you");
  assert.equal(core.crewLine(crew(on("interrupted", "done"), { status: "Building" }), false), "m1 was interrupted");
  assert.equal(core.crewLine(crew(on("done"), { status: "Search is ready to review" }), false), "Search is ready to review");
  assert.equal(core.crewLine(crew(on("done", "done")), false), "All done");
  assert.equal(core.crewLine(crew([]), false), "Ready");
  assert.equal(core.crewUpdated(crew(on("done", "done"))), 11);
  assert.equal(core.crewUpdated(crew([], { updatedAt: 40 })), 40);
});

check("usage: the lead takes the tightest account that can lead, crew get the roomy ones", () => {
  const r = (id, kind, left) => ({ id, kind, left });
  // The user's case: one account 63% used, two with plenty left.
  const rooms = [r("a", "claude", 37), r("b", "claude", 90), r("c", "codex", 85)];
  assert.equal(core.pickLead(rooms).id, "a");
  assert.equal(core.pickWorker(rooms, "a").id, "b");
  // Busy crew count against an account.
  assert.equal(core.pickWorker(rooms, "a", { b: 1 }).id, "c");
  // Too tight to lead: the next one up.
  assert.equal(core.pickLead([r("a", "claude", 10), r("b", "codex", 60), r("c", "claude", 95)]).id, "b");
  // All low: the most room.
  assert.equal(core.pickLead([r("a", "claude", 5), r("b", "codex", 12)]).id, "b");
  // Claude Code or Codex lead over ACP agents, even with less room.
  assert.equal(core.pickLead([r("g", "gemini", 30), r("b", "claude", 80)]).id, "b");
  // Unknown room counts as half; ties go to Claude Code.
  assert.equal(core.pickLead([r("x", "codex", null), r("y", "claude", null)]).id, "y");
  // The lead's own account only when the others are spent.
  assert.equal(core.pickWorker([r("a", "claude", 80), r("b", "claude", 5)], "a").id, "a");
  assert.equal(core.pickWorker([r("a", "claude", 80)], "a").id, "a");
  assert.match(core.leadInstructions({ maxParallel: 2, permission: "full", agents: "x", byUsage: true }), /most room/);
  assert.doesNotMatch(core.leadInstructions({ maxParallel: 2, permission: "full", agents: "x" }), /Mind usage limits/);
});

check("timeline: one run per message, bars per member, quiet gaps squeezed", () => {
  const m = (t, name, state) => ({ t, k: "member", name, state });
  const log = [
    { t: 0, k: "ask", text: "Fix login" }, { t: 0, k: "lead", on: true },
    m(5000, "api", "queued"), m(5000, "api", "starting"), m(8000, "api", "running"),
    { t: 10000, k: "lead", on: false },
    m(30000, "api", "waiting"), m(40000, "api", "running"), m(60000, "api", "done"),
    { t: 62000, k: "report", names: ["api"] }, { t: 62000, k: "lead", on: true }, { t: 70000, k: "lead", on: false },
    { t: 1_000_000, k: "ask", text: "Now tests" }, { t: 1_000_000, k: "lead", on: true },
    m(1_005_000, "tests", "queued"), m(1_005_000, "tests", "running"),
  ];
  const runs = core.crewRuns(log, 1_020_000);
  assert.equal(runs.length, 2);
  const [a, b] = runs;
  assert.equal(a.text, "Fix login");
  assert.equal(a.lead.length, 2);
  assert.equal(a.lanes.length, 1);
  const bar = a.lanes[0].bars[0];
  assert.deepEqual([bar.start, bar.end, bar.outcome], [5000, 60000, "done"]);
  assert.deepEqual(bar.segs.map((s) => s.state), ["queued", "starting", "running", "waiting", "running"]);
  assert.equal(a.lanes[0].spawnedAt, 5000);
  assert.equal(a.marks[0].k, "report");
  assert.equal(a.live, false);
  assert.equal(a.last, 70000);
  assert.equal(b.live, true);
  assert.equal(b.lanes[0].name, "tests");
  assert.equal(b.lanes[0].bars[0].end, null);
  // Work that runs across a new message shows in both, open at the seam.
  const across = core.crewRuns([{ t: 0, k: "ask", text: "a" }, m(10, "x", "running"), { t: 100, k: "ask", text: "b" }, m(150, "x", "done")], 200);
  assert.equal(across[0].lanes[0].bars[0].after, true);
  assert.equal(across[1].lanes[0].bars[0].before, true);
  assert.equal(across[1].lanes[0].bars[0].outcome, "done");
  assert.equal(across[1].lanes[0].spawnedAt, undefined);
  // An hour of nothing takes 6 seconds of timeline.
  const sc = core.squeeze([[0, 10000], [3_610_000, 3_620_000]], 0, 3_620_000);
  assert.equal(sc.breaks.length, 1);
  assert.equal(sc.total, 26000);
  assert.equal(sc.x(10000), 10000);
  assert.equal(sc.x(3_620_000), 26000);
  // After a restart, open work and turns close where the log stops.
  const closed = core.closeLog([{ t: 0, k: "lead", on: true }, m(5, "x", "running")]);
  assert.deepEqual(closed.slice(2).map((e) => e.k === "lead" ? e.on : e.state), [false, "interrupted"]);
  // Older crews: a log from what members remember.
  const fb = core.fallbackLog([{ name: "x", state: "done", startedAt: 1, updatedAt: 9 }]);
  assert.equal(core.crewRuns(fb, 10)[0].lanes[0].bars[0].outcome, "done");
  assert.equal(core.span(185000), "3m 05s");
  assert.equal(core.leadTurnOpen(undefined), false);
  assert.equal(core.leadTurnOpen([{ t: 0, k: "lead", on: true }, m(1, "x", "running")]), true);
  assert.equal(core.leadTurnOpen([{ t: 0, k: "lead", on: true }, { t: 2, k: "lead", on: false }]), false);
});

console.log("crew: all checks passed");
