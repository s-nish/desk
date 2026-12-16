// Permission modes: remembered for new chats, switched while Claude Code works, shared
// between a crew and its lead, and never loosened in untrusted or read-only places.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mockDesktop } from './desktop-mock.mjs';

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
try {
  await page.addInitScript(mockDesktop);
  // Agents that say nothing until the test does, so a turn stays open.
  await page.addInitScript(() => {
    const base = window.__TAURI_INTERNALS__.invoke;
    const agents = {};
    let next = 500;
    window.agentSays = (id, record) => { const a = agents[id]; a.channel({ index: a.index++, message: JSON.stringify(record) }); };
    window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
      if (cmd !== 'chat_spawn') return base(cmd, args);
      const id = next++;
      window.testCalls.push({ cmd, args, id });
      agents[id] = { channel: window.testCallbacks.get(args.onLine.id), index: 0 };
      return id;
    };
  });
  await page.goto(process.env.DESK_TEST_URL || 'http://localhost:1420');
  await page.getByRole('button', { name: 'Add project folder', exact: true }).last().click();
  await page.getByRole('heading', { name: 'studio', exact: true }).waitFor();

  const r = await page.evaluate(async () => {
    const { useDesk } = await import('/src/store.ts');
    const chat = await import('/src/chat.ts');
    const crew = await import('/src/crew.ts');
    const desk = () => useDesk.getState();
    const get = (id) => chat.useChats.getState().chats[id];
    const patch = (id, p) => chat.useChats.getState().patch(id, p);
    const wait = async (fn) => { for (let i = 0; i < 100; i++) { const v = fn(); if (v) return v; await new Promise((f) => setTimeout(f, 20)); } throw new Error('timed out: ' + fn); };
    const tick = () => new Promise((f) => setTimeout(f, 60));
    const modeWrites = (proc) => window.testCalls.filter((c) => c.cmd === 'chat_write' && c.args.id === proc).map((c) => JSON.parse(c.args.line)).filter((m) => m.request?.subtype === 'set_permission_mode');
    const kills = (proc) => window.testCalls.filter((c) => c.cmd === 'chat_kill' && c.args.id === proc).length;
    const argsOf = (proc) => window.testCalls.find((c) => c.cmd === 'chat_spawn' && c.id === proc).args.opts.args;
    const FLAG = '--allow-dangerously-skip-permissions';
    const root = desk().projects[0];
    desk().setPreferences({ uiMode: 'chat', chatWorktree: false });
    const distrust = (id, untrusted) => useDesk.setState((s) => ({ projects: s.projects.map((p) => (p.id === id ? { ...p, untrusted } : p)) }));
    const session = (tool, id, cwd = root.path) => ({ tool, id, dir: null, title: 'Old', prompt: null, cwd, updated: 1 });
    const out = {};

    // Full access picked while Claude Code is working.
    const a = chat.newChat(root.id, 'claude');
    out.first = get(a).mode;
    void chat.send(a, 'hello');
    const proc = await wait(() => get(a).proc);
    out.started = [argsOf(proc)[argsOf(proc).indexOf('--permission-mode') + 1], argsOf(proc).includes(FLAG)];
    window.agentSays(proc, { type: 'system', subtype: 'init', session_id: get(a).sessionId, permissionMode: 'default' });
    window.agentSays(proc, { type: 'control_request', request_id: 'ask1', request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'ls' } } });
    await tick();
    chat.setMode(a, 'bypassPermissions');
    await tick();
    const sent = modeWrites(proc);
    out.live = [get(a).status !== 'idle', sent.map((m) => m.request.mode), kills(proc), get(a).proc === proc];
    out.askStays = get(a).items.find((i) => i.id === 'ask1').state;
    // An older report doesn't undo a choice that's still on its way.
    window.agentSays(proc, { type: 'system', subtype: 'status', permissionMode: 'default' });
    await tick(); out.pendingKept = get(a).mode;
    window.agentSays(proc, { type: 'control_response', response: { subtype: 'success', request_id: sent[0].request_id, response: { mode: 'bypassPermissions' } } });
    window.agentSays(proc, { type: 'system', subtype: 'status', permissionMode: 'bypassPermissions' });
    window.agentSays(proc, { type: 'result', subtype: 'success' });
    await wait(() => get(a).status === 'idle');
    out.after = [get(a).mode, get(a).proc === proc, kills(proc)];
    // Approving a plan changes the mode in Claude Code; Desk shows it but doesn't save it.
    chat.setMode(a, 'plan'); await tick();
    out.planNotSaved = desk().preferences.chatModes.claude;
    window.agentSays(proc, { type: 'control_response', response: { subtype: 'success', request_id: modeWrites(proc).at(-1).request_id } });
    window.agentSays(proc, { type: 'system', subtype: 'status', permissionMode: 'acceptEdits' });
    await tick(); out.shown = [get(a).mode, desk().preferences.chatModes.claude];

    // An agent that refuses restarts once its turn ends, not during it.
    void chat.send(a, 'again'); await tick();
    chat.setMode(a, 'bypassPermissions'); await tick();
    window.agentSays(proc, { type: 'control_response', response: { subtype: 'error', request_id: modeWrites(proc).at(-1).request_id, error: 'not launched with it' } });
    await tick();
    out.refused = [kills(proc), get(a).mode, get(a).items.some((i) => i.kind === 'notice' && /restart in that mode/.test(i.text))];
    window.agentSays(proc, { type: 'system', subtype: 'status', permissionMode: 'default' });
    window.agentSays(proc, { type: 'result', subtype: 'success' });
    await wait(() => get(a).status === 'idle'); await tick();
    out.restarted = [kills(proc), get(a).proc, get(a).mode];

    // Changed while it was still starting.
    chat.setMode(a, 'default');
    void chat.send(a, 'third');
    chat.setMode(a, 'acceptEdits');
    const proc2 = await wait(() => get(a).proc); await tick();
    out.race = [argsOf(proc2)[argsOf(proc2).indexOf('--permission-mode') + 1], modeWrites(proc2).at(-1)?.request.mode].includes('acceptEdits');
    window.agentSays(proc2, { type: 'control_response', response: { subtype: 'success', request_id: modeWrites(proc2).at(-1)?.request_id } });
    window.agentSays(proc2, { type: 'result', subtype: 'success' });
    await wait(() => get(a).status === 'idle');

    // New, reopened and switched chats start with the last pick, per agent.
    chat.setMode(a, 'bypassPermissions');
    const b = chat.newChat(root.id, 'claude');
    out.fresh = get(b).mode;
    chat.setTool(b, 'codex'); out.codexFirst = get(b).mode;
    chat.setMode(b, 'danger-full-access');
    chat.setTool(b, 'claude'); out.back = get(b).mode;
    chat.setTool(b, 'codex'); out.codexAgain = get(b).mode;
    out.reopened = [get(chat.openSession(session('claude', 'aaaaaaaa-0000-4000-8000-000000000001'), root)).mode, get(chat.openSession(session('codex', 'aaaaaaaa-0000-4000-8000-000000000002'), root)).mode];
    // Codex can't change mid-turn, and says so.
    patch(b, { status: 'running' }); chat.setMode(b, 'read-only');
    out.codexNotice = get(b).items.some((i) => i.kind === 'notice' && /next message/.test(i.text));
    patch(b, { status: 'idle' }); chat.setMode(b, 'danger-full-access');
    const good = desk().preferences.chatModes;
    desk().setPreferences({ chatModes: { claude: 'nonsense' } });
    out.invalid = get(chat.openSession(session('claude', 'aaaaaaaa-0000-4000-8000-000000000003'), root)).mode;
    desk().setPreferences({ chatModes: good });

    // Untrusted: read-only, even for a trusted-looking project inside one, and nothing is saved from there.
    const bad = desk().addProject('/demo/bad'); distrust(bad, true);
    const inner = desk().addProject('/demo/bad/inner');
    const u = chat.newChat(bad, 'claude');
    out.untrusted = [get(u).mode, get(chat.newChat(inner, 'claude')).mode, get(chat.newChat(inner, 'codex')).mode];
    void chat.send(u, 'look');
    const up = await wait(() => get(u).proc);
    out.untrustedFlag = argsOf(up).includes(FLAG);
    const before = JSON.stringify(desk().preferences.chatModes);
    chat.setMode(u, 'default');
    out.untrustedSaved = JSON.stringify(desk().preferences.chatModes) !== before;

    // Crews: the lead starts with the crew's permission, and changing either changes both.
    const account = (kind) => desk().accounts.find((x) => x.kind === kind);
    const make = (permission, tool = 'claude') => crew.startCrew({ projectId: root.id, lead: { tool, accountId: account(tool).id, model: '', effort: '' }, allowed: [], maxParallel: 4, permission, roles: {} });
    const the = (id) => crew.useCrews.getState().crews[id];
    out.leads = ['full', 'auto', 'ask', 'readonly'].map((p) => get(make(p)).mode).concat(get(make('full', 'codex')).mode);
    const lead = make('ask');
    const member = (name, tool, readonly, projectId = root.id) => {
      const mode = tool === 'codex' ? (readonly ? 'read-only' : 'workspace-write') : readonly ? 'plan' : 'default';
      const chatId = chat.newBackgroundChat(projectId, tool, account(tool), { title: name, crew: { role: 'member', leadId: lead, name }, mode });
      return { name, chatId, tool, accountId: account(tool).id, model: '', effort: '', readonly, task: 'x', state: 'done', branch: null, sessionId: null, cwd: null, projectId, startedAt: 1, updatedAt: 1 };
    };
    const team = [member('build', 'claude', false), member('fix', 'codex', false), member('audit', 'claude', true), member('away', 'claude', false, bad)];
    crew.useCrews.setState((s) => ({ crews: { ...s.crews, [lead]: { ...s.crews[lead], members: team } } }));
    patch(team[0].chatId, { proc: 4242, status: 'running' });
    const modes = () => team.map((m) => get(m.chatId).mode);
    chat.setMode(lead, 'bypassPermissions'); await tick();
    out.crewFull = [the(lead).permission, modes(), modeWrites(4242).at(-1)?.request.mode];
    chat.setMode(lead, 'plan');
    out.leadPlan = [the(lead).permission, modes()[0]];
    crew.setCrewPermission(lead, 'ask'); await tick();
    out.crewAsk = [the(lead).permission, get(lead).mode, modes(), modeWrites(4242).at(-1)?.request.mode];
    const ro = make('readonly');
    chat.setMode(ro, 'bypassPermissions'); crew.setCrewPermission(ro, 'full');
    out.readonlyCrew = the(ro).permission;
    out.crewNotSaved = JSON.stringify(desk().preferences.chatModes) === before;
    // Untrusted since: changing the lead doesn't loosen the crew.
    distrust(root.id, true);
    chat.setMode(lead, 'bypassPermissions'); crew.setCrewPermission(lead, 'full');
    out.crewUntrusted = [the(lead).permission, modes()[0]];
    distrust(root.id, false);

    // A saved lead comes back with its crew's permission.
    const id = 'bbbbbbbb-0000-4000-8000-000000000009';
    crew.useCrews.setState((s) => ({ crews: { ...s.crews, 'saved:k': { ...the(lead), id: 'k', leadId: 'saved:k', fresh: undefined, permission: 'auto', members: [], leadTool: 'claude', leadSession: id } } }));
    out.savedLead = get(crew.openCrew('saved:k'))?.mode;
    // The card's menu.
    const shown = make('full'); out.shown2 = shown;
    desk().selectProject(root.id); desk().setLayout({ filesOpen: true, panel: 'crew' });
    return out;
  });

  assert.equal(r.first, 'default', 'Ask first until you pick something');
  assert.deepEqual(r.started, ['default', true]);
  assert.deepEqual(r.live, [true, ['bypassPermissions'], 0, true], 'switches mid-turn without stopping the agent');
  assert.equal(r.askStays, 'pending', 'a question already asked is still yours to answer');
  assert.equal(r.pendingKept, 'bypassPermissions');
  assert.deepEqual(r.after, ['bypassPermissions', true, 0], 'and it lasts past the turn');
  assert.equal(r.planNotSaved, 'bypassPermissions');
  assert.deepEqual(r.shown, ['acceptEdits', 'bypassPermissions']);
  assert.deepEqual(r.refused, [0, 'bypassPermissions', true]);
  assert.deepEqual(r.restarted, [1, null, 'bypassPermissions']);
  assert.equal(r.race, true, 'a change made while starting gets there');
  assert.equal(r.fresh, 'bypassPermissions');
  assert.equal(r.codexFirst, 'workspace-write');
  assert.equal(r.back, 'bypassPermissions');
  assert.equal(r.codexAgain, 'danger-full-access');
  assert.deepEqual(r.reopened, ['bypassPermissions', 'danger-full-access']);
  assert.equal(r.codexNotice, true);
  assert.equal(r.invalid, 'default');
  assert.deepEqual(r.untrusted, ['plan', 'plan', 'read-only']);
  assert.equal(r.untrustedFlag, false);
  assert.equal(r.untrustedSaved, false);
  assert.deepEqual(r.leads, ['bypassPermissions', 'acceptEdits', 'default', 'default', 'danger-full-access']);
  assert.deepEqual(r.crewFull, ['full', ['bypassPermissions', 'danger-full-access', 'plan', 'default'], 'bypassPermissions'], 'read-only and untrusted members keep theirs');
  assert.deepEqual(r.leadPlan, ['full', 'bypassPermissions']);
  assert.deepEqual(r.crewAsk, ['ask', 'default', ['default', 'workspace-write', 'plan', 'default'], 'default']);
  assert.equal(r.readonlyCrew, 'readonly');
  assert.equal(r.crewNotSaved, true, "a crew's permission isn't the default for other chats");
  assert.deepEqual(r.crewUntrusted, ['ask', 'default']);
  assert.equal(r.savedLead, 'acceptEdits');

  const card = page.locator('.crew-card.is-active');
  await card.getByRole('button', { name: 'Permissions: Full access' }).click();
  await page.getByRole('menuitem', { name: 'Ask', exact: true }).click();
  await card.getByRole('button', { name: 'Permissions: Ask' }).waitFor();
  assert.equal(await page.evaluate(async (id) => (await import('/src/chat.ts')).useChats.getState().chats[id].mode, r.shown2), 'default');
  if (process.env.SHOT) { await page.mouse.move(5, 5); await page.waitForTimeout(400); await page.screenshot({ path: process.env.SHOT }); }

  // The pick survives a restart.
  await page.waitForTimeout(1200);
  await page.reload();
  await page.waitForTimeout(1200);
  assert.equal(await page.evaluate(async () => (await import('/src/store.ts')).useDesk.getState().preferences.chatModes?.claude), 'bypassPermissions');
  assert.deepEqual(errors, []);
  console.log('permissions: all checks passed');
} finally {
  await browser.close();
}
