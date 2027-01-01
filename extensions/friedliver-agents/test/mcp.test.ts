import { spawn } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { keysApart, OMIT_ENV, PROTOCOL_VERSIONS, TOOLS, handle, instructionsFor, omittedTools, toolsFor } from '../src/bridge/mcp';
import { BRIDGE_LIMITS, parseCall, TOKEN_ENV, BRIDGE_ENV } from '../src/bridge/protocol';
import { AGENT_KEYS } from '../src/shared/model';
import { SYSTEM_TOOLS, UI_TOOLS, type SystemTool } from '../src/shared/system';
import { buildBridge } from './helpers';

const request = (id: number, method: string, params?: object) => ({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) });

describe('the FriedLiver tools server (MCP)', () => {
  it('takes several keys in one step as a step each, and nothing else apart', () => {
    const step = { do: 'keys', effect: 'read_only' };
    expect(keysApart({ ...step, keys: 'ctrl+Home right*2 shift+down*4', expect: { title: 'x' } })).toEqual([{ ...step, keys: 'ctrl+Home' }, { ...step, keys: 'right*2' }, { ...step, keys: 'shift+down*4', expect: { title: 'x' } }]);
    for (const keys of ['ctrl + s', 'down', 'hello there', 'down cmd+q']) expect(keysApart({ ...step, keys })).toEqual([{ ...step, keys }]);
    expect(keysApart({ do: 'type', text: 'up down' })).toEqual([{ do: 'type', text: 'up down' }]);
  });

  it('offers another agent only for when the user wants one, and says how a file is written without a file tool', () => {
    expect(TOOLS.find((t) => t.name === 'ask_agent')!.description).toMatch(/do app work yourself/);
    const told = instructionsFor(TOOLS);
    expect(told).toMatch(/write files in an editor app/);
    expect(told).not.toMatch(/other coding agents/);
  });

  it('agrees on a protocol version and describes itself', () => {
    expect(handle(request(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {} }))).toEqual({
      reply: {
        jsonrpc: '2.0',
        id: 1,
        result: {
          protocolVersion: '2025-06-18',
          capabilities: { tools: { listChanged: true } },
          serverInfo: { name: 'friedliver', version: '1.0.0' },
          instructions: expect.stringMatching(/Tools from FriedLiver[\s\S]*index_search[\s\S]*index_outline[\s\S]*index_read[\s\S]*index_diff/),
        },
      },
    });
    const newest = handle(request(2, 'initialize', { protocolVersion: '1999-01-01' }));
    expect(newest && 'reply' in newest && (newest.reply as { result: { protocolVersion: string } }).result.protocolVersion).toBe(PROTOCOL_VERSIONS[0]);
    expect(handle(request(3, 'ping'))).toEqual({ reply: { jsonrpc: '2.0', id: 3, result: {} } });
    expect(handle(request(4, 'resources/list'))).toEqual({ reply: { jsonrpc: '2.0', id: 4, error: { code: -32601, message: 'Method not found' } } });
  });

  it('lists the tools with schemas that match what the editor accepts', () => {
    const listed = handle(request(5, 'tools/list'));
    expect(listed && 'reply' in listed && (listed.reply as { result: { tools: unknown } }).result.tools).toBe(TOOLS);
    expect(TOOLS.map((t) => t.name)).toEqual(['list_agents', 'list_chats', 'ask_agent', 'send_to_chat', 'read_chat', 'remember', 'maya_friedliver', 'maya_learned', 'task_checkpoint', 'index_search', 'index_symbols', 'index_read', 'index_outline', 'index_related', 'index_diff', 'index_changes', 'browser_open', 'browser_snapshot', 'browser_click', 'browser_type', 'browser_screenshot', 'browser_draw', 'browser_blender', 'browser_console', 'browser_back', 'browser_reload', ...SYSTEM_TOOLS]);
    const ask = TOOLS[2].inputSchema as unknown as { properties: Record<string, { pattern?: string; maxLength?: number }>; required: string[] };
    // The built-in agents but Demo, and custom ones by their key.
    const agent = new RegExp(ask.properties.agent.pattern!);
    for (const a of AGENT_KEYS) expect(agent.test(a), a).toBe(a !== 'demo');
    expect(agent.test('custom:kimi')).toBe(true);
    expect(agent.test('custom:Kimi; rm')).toBe(false);
    expect(ask.properties.prompt.maxLength).toBe(BRIDGE_LIMITS.text);
    expect(ask.required).toEqual(['agent', 'prompt']);
    expect((TOOLS[4].inputSchema as unknown as { properties: { last: { maximum: number } } }).properties.last.maximum).toBe(BRIDGE_LIMITS.last);
    for (const t of TOOLS) expect(t.execution).toEqual({ taskSupport: 'forbidden' });
  });

  it('passes good calls on with their progress token, and answers bad ones itself', () => {
    expect(handle(request(6, 'tools/call', { name: 'ask_agent', arguments: { agent: 'demo', prompt: 'hi' }, _meta: { progressToken: 'p1' } }))).toEqual({
      call: 'ask_agent',
      args: { agent: 'demo', prompt: 'hi' },
      id: 6,
      progressToken: 'p1',
    });
    expect(handle(request(7, 'tools/call', { name: 'list_chats' }))).toEqual({ call: 'list_chats', args: {}, id: 7 });
    for (const [name, args] of [
      ['ask_agent', { agent: 'someone', prompt: 'hi' }],
      ['ask_agent', { agent: 'demo' }],
      ['read_chat', { chat_id: 'not a chat id!' }],
      ['read_chat', { chat_id: 'chat-1', last: 51 }],
      ['send_to_chat', { chat_id: 'chat-1', message: 'x'.repeat(BRIDGE_LIMITS.text + 1) }],
      ['list_agents', 'not an object'],
    ] as const) {
      const out = handle(request(8, 'tools/call', { name, arguments: args }));
      expect(out, `${name} ${JSON.stringify(args).slice(0, 40)}`).toMatchObject({ reply: { id: 8, result: { isError: true, content: [{ type: 'text', text: expect.stringContaining('Invalid arguments') }] } } });
    }
    expect(handle(request(9, 'tools/call', { name: 'rm_rf' }))).toMatchObject({ reply: { result: { isError: true, content: [{ text: 'MCP error -32602: Tool rm_rf not found' }] } } });
  });

  it('answers no notification and no garbage', () => {
    expect(handle({ jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull();
    expect(handle({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 6 } })).toBeNull();
    for (const junk of [null, 42, 'tools/list', [], { id: 1 }, { id: {}, method: 'ping' }]) expect(handle(junk)).toBeNull();
  });

  it('runs over stdio, says when the editor is gone, and exits when the agent closes it', async () => {
    const script = await buildBridge();
    const child = spawn(process.execPath, [script], { env: { ...process.env, [BRIDGE_ENV]: '/nonexistent/friedliver.sock', [TOKEN_ENV]: 'a'.repeat(64) }, stdio: ['pipe', 'pipe', 'inherit'] });
    const lines: Record<string, unknown>[] = [];
    let buffer = '';
    child.stdout.setEncoding('utf8').on('data', (d: string) => {
      buffer += d;
      for (let nl = buffer.indexOf('\n'); nl >= 0; nl = buffer.indexOf('\n')) {
        lines.push(JSON.parse(buffer.slice(0, nl)));
        buffer = buffer.slice(nl + 1);
      }
    });
    const exited = new Promise<number | null>((r) => child.once('exit', r));
    child.stdin.write(`${JSON.stringify(request(1, 'initialize', { protocolVersion: '2025-06-18' }))}\n{not json\n`);
    child.stdin.write(`${JSON.stringify([{ jsonrpc: '2.0', method: 'notifications/initialized' }, request(2, 'tools/list')])}\n`);
    child.stdin.write(`${JSON.stringify(request(3, 'tools/call', { name: 'list_agents' }))}\n`);
    const end = Date.now() + 10_000;
    while (lines.length < 3 && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
    expect(lines.map((l) => l.id)).toEqual([1, 2, 3]);
    expect(lines[2]).toMatchObject({ result: { isError: true, content: [{ text: expect.stringContaining('FriedLiver closed the connection') }] } });
    child.stdin.end();
    expect(await exited).toBe(0);
  }, 20_000);
});

describe('tools/list carries only what a session can use', () => {
  const allOn = Object.fromEntries(SYSTEM_TOOLS.map((t) => [t, true])) as Record<SystemTool, boolean>;
  const names = (omit: string[]) => toolsFor(omit).map((t) => t.name);

  it('sends no $schema in any input schema', () => {
    expect(JSON.stringify(TOOLS)).not.toContain('$schema');
  });

  it('leaves out system_* where unsupported or turned off, and index_* with the index off', () => {
    expect(omittedTools({ platform: 'mac', system: { enabled: true, tools: allOn }, index: true })).toEqual([]);
    // Windows has no Shortcuts.
    expect(omittedTools({ platform: 'win', system: { enabled: true, tools: allOn }, index: true })).toEqual(['system_shortcut']);
    // No tool that works in an app: no checkpoints of that work either.
    const noApps = [...SYSTEM_TOOLS, 'task_checkpoint'].sort();
    expect(omittedTools({ platform: 'other', system: { enabled: true, tools: allOn }, index: true }).sort()).toEqual(noApps);
    expect(omittedTools({ platform: 'mac', system: { enabled: false, tools: allOn }, index: true }).sort()).toEqual(noApps);
    expect(omittedTools({ platform: 'mac', index: true }).sort()).toEqual(noApps);
    const uiOff = Object.fromEntries(SYSTEM_TOOLS.map((t) => [t, !t.startsWith('system_ui_')])) as Record<SystemTool, boolean>;
    expect(omittedTools({ platform: 'mac', system: { enabled: true, tools: uiOff }, index: true })).toContain('task_checkpoint');
    expect(omittedTools({ platform: 'mac', system: { enabled: true, tools: { ...allOn, system_volume: false } as Record<SystemTool, boolean> }, index: true })).toEqual(['system_volume']);
    const noIndex = omittedTools({ platform: 'mac', system: { enabled: true, tools: allOn }, index: false });
    expect(noIndex.length).toBe(7);
    expect(noIndex.every((n) => n.startsWith('index_'))).toBe(true);

    const linux = omittedTools({ platform: 'other', system: { enabled: true, tools: allOn }, index: false });
    expect(names(linux).some((n) => /^(system|index)_/.test(n))).toBe(false);
    expect(names(linux)).toContain('browser_open');
    // Smaller by the schemas left out, and the same object each time (cheap to answer every session).
    expect(JSON.stringify(toolsFor(linux)).length).toBeLessThan(JSON.stringify(TOOLS).length * 0.7);
    expect(toolsFor(linux)).toBe(toolsFor([...linux].reverse()));
  });

  it('says what a table action takes, and a move is not refused for asking for the folder it makes itself', () => {
    const said = (args: object) => JSON.stringify(handle(request(3, 'tools/call', { name: 'system_table', arguments: { path: 'C:/a/sales.csv', ...args } })));
    expect(said({ action: 'total', column: 'Amount', by: 'State' })).toContain('use action \\"sums\\"');
    expect(said({ action: 'add_column', column: 'Pay', left: 'Hours' })).toContain('op, right missing');
    expect(said({ action: 'sort', column: 'State', by: 'x' })).toContain('not by');
    const paths = ['C:/a/x.jpg'];
    expect(handle(request(4, 'tools/call', { name: 'system_files', arguments: { action: 'move', paths, to: 'C:/a/Photos', create_folder: true } }))).toEqual({ call: 'system_files', args: { action: 'move', paths, to: 'C:/a/Photos' }, id: 4 });
    expect(handle(request(5, 'tools/call', { name: 'system_files', arguments: { action: 'trash', paths, create_folder: true } }))).toMatchObject({ reply: { result: { isError: true } } });
  });

  it('an argument given as null is one left out; a file action says what it takes', () => {
    expect(handle(request(6, 'tools/call', { name: 'system_ui_read', arguments: { app: 'msedge', from: null, menus: false } }))).toEqual({ call: 'system_ui_read', args: { app: 'msedge', menus: false }, id: 6 });
    expect(JSON.stringify(handle(request(7, 'tools/call', { name: 'system_ui_read', arguments: { app: null } })))).toContain('app is required');
    const said = (args: object) => JSON.stringify(handle(request(8, 'tools/call', { name: 'system_files', arguments: args })));
    expect(said({ action: 'move', paths: ['C:/a/*tax*', 'C:/Taxes'] })).toContain('move needs `to`, the folder they go in');
    expect(said({ action: 'create_folder', path: 'C:/a/Food', to: 'C:/a' })).toContain('create_folder takes no `to`');
    expect(said({ action: 'rename', paths: ['C:/a/1.png', 'C:/a/2.png'], to: 'x.png' })).toContain('one call for each file');
  });

  it('answers tools/list, tools/call and the instructions to match', () => {
    const omit = omittedTools({ platform: 'other', index: false });
    const list = handle(request(1, 'tools/list'), false, omit) as { reply: { result: { tools: { name: string }[] } } };
    expect(list.reply.result.tools.map((t) => t.name)).toEqual(names(omit));
    expect(handle(request(2, 'tools/call', { name: 'index_search', arguments: { query: 'x' } }), false, omit)).toMatchObject({ reply: { result: { isError: true, content: [{ text: expect.stringContaining('not found') }] } } });
    const init = handle(request(3, 'initialize', { protocolVersion: '2025-06-18' }), false, omit) as { reply: { result: { instructions: string } } };
    expect(init.reply.result.instructions).not.toMatch(/index_|system_/);
    expect(init.reply.result.instructions).toContain('browser_*');
  });

  it('tells an agent that can draw and type in apps to draw with the mouse in a drawing app, never a file', () => {
    const told = instructionsFor([{ name: 'system_open' }, { name: 'system_ui_point' }, { name: 'system_ui_type' }]);
    expect(told).toMatch(/draw, sketch or paint[\s\S]*never as a file[\s\S]*Freeform on a Mac, Paint on Windows[\s\S]*system_ui_point \(action "path"/);
    expect(told).not.toMatch(/write it as one such file/);
    // Without the pointer or typing (Linux, or turned off): nothing about it.
    expect(instructionsFor([{ name: 'system_open' }, { name: 'system_ui_type' }])).not.toMatch(/draw, sketch or paint/);
    expect(instructionsFor([{ name: 'browser_open' }])).not.toMatch(/draw, sketch or paint/);
  });

  it('tells an agent that reads apps to read text (the outline, then OCR on this computer) before taking a picture', () => {
    const told = instructionsFor([{ name: 'system_ui_read' }, { name: 'system_screenshot_window' }]);
    expect(told).toMatch(/system_ui_read: its outline is text[\s\S]*ocr: true, which reads the text on this computer[\s\S]*screenshot only to see what words cannot say/);
    expect(instructionsFor([{ name: 'system_open' }])).not.toMatch(/ocr: true/);
  });

  it('with the Live panel on, tells the agent a new page is shown as it is written, so not to open it after', () => {
    const page = /\.html, \.htm or \.svg file, FriedLiver shows it[\s\S]*do not open it in a browser/;
    expect(instructionsFor([{ name: 'index_search' }], true)).toMatch(page);
    expect(instructionsFor([{ name: 'index_search' }])).not.toMatch(page);
    // An outside client's writes never pass through FriedLiver: never told so, whatever the environment says.
    const before = process.env.FRIEDLIVER_LIVE_WRITING;
    process.env.FRIEDLIVER_LIVE_WRITING = '1';
    try {
      const init = (external: boolean) => JSON.stringify(handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, external));
      expect(init(false)).toMatch(/FriedLiver shows it/);
      expect(init(true)).not.toMatch(/FriedLiver shows it/);
    } finally {
      if (before === undefined) delete process.env.FRIEDLIVER_LIVE_WRITING;
      else process.env.FRIEDLIVER_LIVE_WRITING = before;
    }
  });

  it('takes the list the editor worked out over stdio', async () => {
    const script = await buildBridge();
    const child = spawn(process.execPath, [script], { env: { ...process.env, [BRIDGE_ENV]: '/nonexistent/friedliver.sock', [TOKEN_ENV]: 'a'.repeat(64), [OMIT_ENV]: 'index_search,system_open' }, stdio: ['pipe', 'pipe', 'inherit'] });
    let out = '';
    child.stdout.setEncoding('utf8').on('data', (d: string) => (out += d));
    child.stdin.write(`${JSON.stringify(request(1, 'tools/list'))}\n`);
    const end = Date.now() + 10_000;
    while (!out.includes('\n') && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
    const tools = (JSON.parse(out.split('\n')[0]) as { result: { tools: { name: string }[] } }).result.tools.map((t) => t.name);
    expect(tools).not.toContain('index_search');
    expect(tools).not.toContain('system_open');
    expect(tools).toContain('index_read');
    child.stdin.end();
  }, 20_000);
});

describe('a fresh install (no settings of the user’s) on the Mac and Windows', () => {
  it('offers the agent the tools that act in apps: its tools/list over stdio has system_ui_*, system_window and system_screen', async () => {
    const { systemSettings } = await import('../src/host/system');
    const fresh = systemSettings(() => undefined);
    for (const platform of ['mac', 'win'] as const) {
      const omit = omittedTools({ platform, system: fresh, index: true });
      const script = await buildBridge();
      const child = spawn(process.execPath, [script], { env: { ...process.env, [BRIDGE_ENV]: '/nonexistent/friedliver.sock', [TOKEN_ENV]: 'a'.repeat(64), [OMIT_ENV]: omit.join(',') }, stdio: ['pipe', 'pipe', 'inherit'] });
      let out = '';
      child.stdout.setEncoding('utf8').on('data', (d: string) => (out += d));
      child.stdin.write(`${JSON.stringify(request(1, 'tools/list'))}\n`);
      const end = Date.now() + 10_000;
      while (!out.includes('\n') && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
      child.stdin.end();
      const tools = (JSON.parse(out.split('\n')[0]) as { result: { tools: { name: string }[] } }).result.tools.map((t) => t.name);
      for (const t of UI_TOOLS) expect(tools, `${platform}: ${t}`).toContain(t);
      expect(tools).toContain('system_open');
      // The tools an agent would otherwise reach for PowerShell or AppleScript instead of.
      expect(tools.filter((t) => t.startsWith('system_ui_')).length).toBeGreaterThanOrEqual(8);
      if (platform === 'win') expect(tools).not.toContain('system_shortcut');
    }
    // Linux: none, as before.
    expect(toolsFor(omittedTools({ platform: 'other', system: fresh, index: true })).some((t) => t.name.startsWith('system_'))).toBe(false);
  }, 40_000);
});

describe('typed text with tabs in it', () => {
  const call = (args: object, omit: string[] = []) => handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'system_ui_type', arguments: args } }, false, omit) as { call?: string; args?: object; reply?: { result: { isError?: boolean; content: { text: string }[] } } };
  it('is the plan the agent was told to make of it: the pieces typed, the Tab key between, each with its effect', () => {
    expect(call({ app: 'Calc', text: 'Team\tPoints\nRovers\t\t31', effect: 'reversible' })).toMatchObject({
      call: 'system_ui_plan',
      args: {
        app: 'Calc',
        steps: [
          { do: 'type', text: 'Team', effect: 'reversible' },
          { do: 'keys', keys: 'tab', effect: 'reversible' },
          { do: 'type', text: 'Points\nRovers', effect: 'reversible' },
          { do: 'keys', keys: 'tab', effect: 'reversible' },
          { do: 'keys', keys: 'tab', effect: 'reversible' },
          { do: 'type', text: '31', effect: 'reversible' },
        ],
      },
    });
    expect(call({ app: 'Calc', text: 'no tab', effect: 'reversible' })).toMatchObject({ call: 'system_ui_type', args: { text: 'no tab' } });
  });
  it('is refused with the reason, as before, where that is no plan or plans are off', () => {
    for (const r of [call({ app: 'Calc', text: 'a\tb'.repeat(30), effect: 'reversible' }), call({ app: 'Calc', text: '\t', effect: 'reversible' }), call({ app: 'Calc', text: 'a\tb', effect: 'reversible' }, ['system_ui_plan'])]) {
      expect(r.reply?.result.isError).toBe(true);
      expect(r.reply?.result.content[0].text).toContain('a tab is not typed as text');
    }
  });
});

describe('a call that can only mean one thing', () => {
  const taken = (name: string, args: object) => {
    const h = handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) as { call?: string; args?: object };
    return h.call ? { call: h.call, args: h.args } : undefined;
  };
  it('is taken as that: an app to open, no window 0', () => {
    expect(taken('system_open', { in: 'Kate' })).toMatchObject({ args: { app: 'Kate' } });
    expect(taken('system_screenshot_window', { app: 'Kate', window: 0 })).toMatchObject({ args: { app: 'Kate' } });
  });
  it('a file with the app it is for: that file in that app', () => {
    expect(parseCall('system_open', taken('system_open', { app: 'Kate', path: '/a/b.txt' })!.args)).toEqual({ tool: 'system_open', path: '/a/b.txt', in: 'Kate' });
  });
  it('is as it was where it is right, and sent back where it could mean two', () => {
    expect(taken('system_open', { in: 'Kate', path: '/a/b.txt' })).toMatchObject({ args: { in: 'Kate', path: '/a/b.txt' } });
    expect(taken('system_open', { app: 'Kate' })).toMatchObject({ args: { app: 'Kate' } });
    for (const args of [{ app: 'Kate', in: 'Gedit', path: '/a/b.txt' }, { app: 'Kate', in: 'Gedit' }, { path: '/a', url: 'https://example.com/', app: 'Kate' }, {}]) expect(taken('system_open', args), JSON.stringify(args)).toBeUndefined();
    expect(taken('system_screenshot_window', { window: 0 })).toBeUndefined();
  });
  it('the same app said twice, beside the file', () => {
    expect(taken('system_open', { app: 'Kate', in: 'kate', path: '/a/b.txt' })).toMatchObject({ args: { in: 'kate', path: '/a/b.txt' } });
  });
  it('in a plan: a name beside an id, a read it names, a value chosen in a list', () => {
    const plan = (step: object) => (taken('system_ui_plan', { app: 'Kate', steps: [step, { do: 'wait', ms: 200 }] })?.args as { steps: object[] } | undefined)?.steps[0];
    expect(plan({ do: 'press', id: '0.1', name: 'Save', role: 'button', observation: 'o3', effect: 'reversible' })).toEqual({ do: 'press', id: '0.1', effect: 'reversible' });
    expect(plan({ do: 'select', id: '0.1', value: 'Chicago' })).toEqual({ do: 'set_value', id: '0.1', value: 'Chicago' });
    expect(plan({ do: 'press', name: 'Save', role: 'button' })).toEqual({ do: 'press', name: 'Save', role: 'button' });
  });
  it('a plan that is not understood is told which step, and what that takes', () => {
    const said = (steps: object[]) => JSON.stringify(handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'system_ui_plan', arguments: { app: 'Kate', steps } } }));
    expect(said([{ do: 'press', id: '0.1' }, { do: 'set_value', value: '=B2' }])).toMatch(/step 2, .*is not understood: .*set_value.* takes .*value.*Nothing was done/);
    expect(said([{ do: 'click', id: '0.1' }])).toMatch(/step 1, .*do.* is one of press, select/);
  });
});
