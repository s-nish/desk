// The Vercel Sandbox provider: the `sandbox` CLI calls it makes and how it reads
// their answers. No network: a fake runner stands in for the CLI.
import ts from "typescript";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const root = new URL("..", import.meta.url).pathname;
const js = (path) => ts.transpileModule(readFileSync(`${root}${path}`, "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const url = (code) => `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
const types = url(js("src/sandbox/types.ts"));
const source = js("src/sandbox/providers.ts")
  .replace(/^import \{ ipc \} from "\.\.\/ipc";$/m, "const ipc = {};")
  .replace(/from "\.\/types"/, `from "${types}"`);
const { vercel, provider } = await import(url(source));

const calls = [];
const runner = (answers) => async (args) => {
  calls.push(args);
  const a = answers(args);
  return { code: 0, stdout: "", stderr: "", ...a };
};

assert.equal(provider("vercel"), vercel);
assert.deepEqual(await vercel.whoami(), ["sandbox", "list", "--limit", "1"]);
assert.deepEqual(await vercel.exec("desk-a", "echo hi"), ["sandbox", "exec", "--stdin", "desk-a", "--", "sh", "-lc", "echo hi"]);
assert.equal(vercel.shell("desk-a"), "sandbox connect desk-a");
assert.equal(vercel.tty("desk-a", "claude --resume x"), "sandbox exec --interactive --tty desk-a -- sh -lc 'claude --resume x'");

// Create: a clean name, the hours as a timeout, vCPUs within range.
calls.length = 0;
let id = await vercel.create(runner(() => ({})), "My Project_1", { hours: 8, cpus: 16 }, () => {});
assert.equal(id, "desk-my-project-1");
assert.deepEqual(calls[0], ["sandbox", "create", "--name", "desk-my-project-1", "--timeout", "8h", "--vcpus", "8"]);

// A Hobby plan refuses long sessions: Desk retries at 45 minutes and says so.
calls.length = 0;
const said = [];
id = await vercel.create(runner((a) => (a.includes("8h") ? { code: 1, stderr: "Error: timeout exceeds the maximum session duration for your plan" } : {})), "x", { hours: 8 }, (t) => said.push(t));
assert.equal(calls.length, 2);
assert.equal(calls[1][5], "45m");
assert.ok(said.some((t) => /45 minutes/.test(t)));
// Any other failure is reported, not retried.
await assert.rejects(vercel.create(runner(() => ({ code: 1, stderr: "Not authenticated" })), "x", { hours: 2 }, () => {}), /Not authenticated/);

// Status from `sandbox list --all`: the row whose name matches exactly.
const list = "NAME              STATUS    CREATED\ndesk-a-2          running   1m ago\ndesk-a            stopped   2h ago\n";
assert.equal(await vercel.status(runner(() => ({ stdout: list })), "desk-a"), "stopped");
assert.equal(await vercel.status(runner(() => ({ stdout: list })), "desk-a-2"), "running");
assert.equal(await vercel.status(runner(() => ({ stdout: list })), "desk-b"), "missing");
assert.equal(await vercel.status(runner(() => ({ code: 1, stderr: "network down" })), "desk-a"), "stopped");

// Waking runs a no-op in it; keeping alive sets the session length, never adds to it.
calls.length = 0;
assert.equal(await vercel.resume(runner(() => ({})), "desk-a"), true);
await vercel.keepAlive(runner(() => ({})), "desk-a", 30);
assert.deepEqual(calls, [["sandbox", "exec", "desk-a", "--", "true"], ["sandbox", "config", "timeout", "desk-a", "24h"]]);

console.log("PASS vercel-sandbox: commands, names, Hobby retry, status rows, wake, session length");
