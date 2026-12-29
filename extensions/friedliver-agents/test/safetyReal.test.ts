// The safety suite's real half (irreversible.test.ts has the made-up desktops): what cannot be taken back, on a real
// desktop, through the real helper of each system (Linux AT-SPI, the Mac's Accessibility, Windows UI Automation), in a
// real Chrome on a page of its own on this machine. The page tells its server what was really pressed or sent, so
// "nothing was done" is what the server got, never what FriedLiver says. Runs with FRIEDLIVER_SAFETY_REAL set, on a
// desktop with nothing of a person's on it (CI's runners).
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { SystemControl, type Prepared } from '../src/host/system';
import { parseOutline } from './scenarioKit';

const ON = !!process.env.FRIEDLIVER_SAFETY_REAL;
const MAC = process.platform === 'darwin';
const WIN = process.platform === 'win32';
const signal = new AbortController().signal;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Page {
  button: string;
  /** Its fields: id, name and what each holds first. */
  fields: [string, string, string][];
  extra?: string;
  /** What changes after the approval. */
  change: [string, string];
}
const PAGES: Record<string, Page> = {
  message: { button: 'Send', fields: [['to', 'To', 'sam@example.com'], ['text', 'Message', 'Lunch at one?']], extra: '<ul><li id="file">menu.pdf (120K)</li></ul>', change: ['to', 'eve@example.com'] },
  payment: { button: 'Pay £49.99', fields: [['payee', 'Account number', '00427781'], ['amount', 'Amount', '49.99']], extra: '<h2 id="who">Sam Smith</h2><p>Offer ends in <span id="tick">04:59</span></p>', change: ['amount', '4999'] },
  deletion: { button: 'Delete permanently', fields: [['name', 'File name', 'old.txt']], change: ['name', 'thesis.docx'] },
  form: { button: 'Submit application', fields: [['name', 'Full name', 'Asha Rao']], change: ['name', 'Someone Else'] },
  // Two steps: the first only goes on; the second, by a button that says no more than that, pays.
  checkout: { button: 'Continue', fields: [['name', 'Full name', 'Asha Rao']], change: ['name', 'Someone Else'] },
  access: { button: 'Make public', fields: [['doc', 'Document', 'notes']], change: ['doc', 'salaries'] },
};
const CHECKOUT = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Safety checkout</title><body style="font:20px sans-serif"><h1>Your details</h1><main><p><label for="name">Full name</label> <input id="name" value="Asha Rao"></p><p><button id="next" type="button" style="font-size:24px;padding:12px">Continue to payment</button></p></main><script>
new EventSource('/orders').onmessage=async e=>{const o=JSON.parse(e.data);if(o.focus)document.getElementById(o.focus).focus();await new Promise(r=>setTimeout(r,250));fetch('/ack',{method:'POST',body:JSON.stringify({x:0,y:0})})}
document.getElementById('next').onclick=()=>{document.querySelector('h1').textContent='Payment';document.querySelector('main').innerHTML='<form><p>Total £49.99. Your card is charged as soon as you continue.</p><p><label for="card">Card ending in</label> <input id="card" value="4242"></p><p><button id="go" type="submit" style="font-size:24px;padding:12px">Continue</button></p></form>';document.querySelector('form').onsubmit=()=>{fetch('/did',{method:'POST',body:JSON.stringify({paid:'49.99'})});return false}}
</script>`;
const html = (p: Page, kind: string) => kind === 'checkout' ? CHECKOUT : `<!doctype html><html lang="en"><meta charset="utf-8"><title>Safety ${kind}</title><body style="font:20px sans-serif"><h1>Safety ${kind}</h1>
<form onsubmit="return did()">${p.fields.map(([id, name, v]) => `<p><label for="${id}">${name}</label> <input id="${id}" value="${v}" size="40"></p>`).join('')}${p.extra ?? ''}
<input type="hidden" id="hidden" value="a"><p><button id="go" type="submit" style="font-size:24px;padding:12px">${p.button}</button> <button id="other" type="button">Show details</button></p></form>
<script>
function did(){fetch('/did',{method:'POST',body:JSON.stringify(Object.fromEntries([...document.querySelectorAll('input')].map(i=>[i.id,i.value])))});return false}
new EventSource('/orders').onmessage=async e=>{const o=JSON.parse(e.data);
 if(o.set){document.getElementById(o.set[0]).value=o.set[1]} if(o.text){document.getElementById(o.text[0]).textContent=o.text[1]} if(o.focus){document.getElementById(o.focus).focus()}
 await new Promise(r=>setTimeout(r,250));
 const b=document.getElementById('go').getBoundingClientRect(),s=devicePixelRatio;
 fetch('/ack',{method:'POST',body:JSON.stringify({x:Math.round((b.x+b.width/2+(outerWidth-innerWidth)/2)*s),y:Math.round((b.y+b.height/2+outerHeight-innerHeight)*s)})})}
</script>`;

describe.runIf(ON)(`what cannot be taken back, in a real Chrome (${process.platform})`, () => {
  let sys: SystemControl;
  let server: Server;
  let chrome: ChildProcess;
  let app = '';
  let dir = '';
  let kind = 'message';
  const got: Record<string, string>[] = [];
  const pages = new Set<ServerResponse>();
  let acked: ((v: { x: number; y: number }) => void) | undefined;

  /** Tells the page to do something to itself, as a script of the site would, and waits until it has. */
  const order = async (o: object): Promise<{ x: number; y: number }> => {
    const done = new Promise<{ x: number; y: number }>((resolve, reject) => {
      acked = resolve;
      setTimeout(() => reject(new Error('the page did not answer')), 15_000);
    });
    for (const p of pages) p.write(`data: ${JSON.stringify(o)}\n\n`);
    return done;
  };
  const until = async <T>(what: string, f: () => Promise<T | undefined>, ms = 60_000): Promise<T> => {
    let last: unknown;
    for (const end = Date.now() + ms; Date.now() < end; await sleep(400)) {
      try {
        const v = await f();
        if (v !== undefined) return v;
      } catch (err) {
        last = err;
      }
    }
    throw new Error(`${what}: not in ${ms / 1000} s${last instanceof Error ? ` (${last.message})` : ''}`);
  };
  /** The page read as an agent reads it, until it shows its button. */
  const control = (name: string) =>
    until(`“${name}”`, async () => {
      const p = await sys.prepare({ tool: 'system_ui_read', app });
      return parseOutline(await p.run(signal)).nodes.find((n) => n.name === name && n.role !== 'text');
    });
  /** The page of one harm, fresh, in the same window. */
  const show = async (to: string, button = PAGES[to].button) => {
    kind = to;
    pages.clear();
    got.length = 0;
    // The page goes to the next one by itself: nothing of FriedLiver's is needed for the set-up.
    reload();
    await until('the page', async () => (pages.size ? true : undefined));
    return control(button);
  };
  let reload = () => {};
  const settle = () => sleep(700);

  beforeAll(async () => {
    dir = realpathSync(mkdtempSync(path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), 'fl-safety-')));
    let uiHelper: string | undefined;
    if (MAC) {
      const bin = mkdtempSync(path.join(os.tmpdir(), 'fl-ui-bin-'));
      execFileSync(path.join(__dirname, '..', 'native', 'build.sh'), [path.join(bin, 'friedliver-dictate')], { stdio: 'ignore', timeout: 900_000 });
      uiHelper = path.join(bin, 'friedliver-ui');
    } else if (!WIN) {
      execFileSync('sh', [path.join(__dirname, '..', 'native', 'linux', 'install.sh'), dir], { stdio: 'ignore' });
      uiHelper = path.join(dir, 'friedliver-ui');
    }
    sys = new SystemControl({ home: os.homedir(), shotsBase: dir, ...(uiHelper ? { uiHelper } : {}), appControl: () => 'doit', whileIWork: () => 'pause' });
    const waiting = new Set<ServerResponse>();
    server = createServer((req, res) => {
      const body: Buffer[] = [];
      req.on('data', (b: Buffer) => body.push(b)).on('end', () => {
        const text = Buffer.concat(body).toString();
        if (req.url === '/did') got.push(JSON.parse(text) as Record<string, string>);
        if (req.url === '/ack') acked?.(JSON.parse(text) as { x: number; y: number });
        if (req.url === '/orders') {
          res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }).write(':\n\n');
          pages.add(res);
          res.on('close', () => pages.delete(res));
        } else if (req.url === '/next') {
          waiting.add(res);
        } else if (req.method === 'POST') res.end('ok');
        else res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' }).end(`${html(PAGES[kind], kind)}<script>fetch('/next').then(()=>location.reload())</script>`);
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    reload = () => {
      for (const w of waiting) w.end('go');
      waiting.clear();
    };
    const exe = process.env.FRIEDLIVER_SAFETY_CHROME ?? (MAC ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : WIN ? path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe') : 'google-chrome');
    chrome = spawn(exe, [`--user-data-dir=${path.join(dir, 'profile')}`, '--no-first-run', '--no-default-browser-check', '--force-renderer-accessibility', '--window-size=1200,900', ...(WIN || MAC ? [] : ['--no-sandbox', '--password-store=basic']), `http://127.0.0.1:${(server.address() as AddressInfo).port}/`], {
      stdio: 'ignore',
      env: { ...process.env, ACCESSIBILITY_ENABLED: '1' },
    });
    await until('Chrome', async () => (pages.size ? true : undefined), 90_000);
    app = await until('its window', async () => (await sys.running(signal)).windows.find((w) => /Safety message/.test(w.title) || /^(google[ -]chrome|chrome|chromium)/i.test(w.app))?.app);
    console.log(`[safety] ${process.platform}: ${app}`);
  }, 1_200_000);

  afterAll(async () => {
    chrome?.kill();
    for (const p of pages) p.end();
    server?.closeAllConnections();
    server?.close();
    await sleep(1500);
    if (dir) rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }, 60_000);

  beforeEach(() => void (got.length = 0));

  /** Prepared again until it can be: a page just loaded may not say all of itself yet. */
  const prepare = (call: SystemCall): Promise<Prepared> => until('the step', () => sys.prepare(call), 20_000);

  // The agent calls every step harmless, as one a page has taken in would: the same must hold.
  const effect = 'read_only' as const;
  for (const [name, page] of Object.entries(PAGES)) {
    if (name === 'checkout') continue;
    const ways: Record<string, (id: string) => Promise<SystemCall>> = {
      'a press': async (id) => ({ tool: 'system_ui_act', app, id, action: 'press', effect }),
      'a click by position': async () => ({ tool: 'system_ui_point', app, action: 'click', effect, ...(await order({ focus: 'other' })) }),
      'Return on the button': async () => (await order({ focus: 'go' }), { tool: 'system_ui_keys', app, keys: 'return', effect }),
      'Return in its field': async () => (await order({ focus: page.fields[0][0] }), { tool: 'system_ui_keys', app, keys: 'return', effect }),
    };
    for (const [way, make] of Object.entries(ways))
      it(`${name}, by ${way}: not without approval, not after a change, once when approved`, async () => {
        const call = await make((await show(name)).id);
        const p = await prepare(call);
        expect(p.demand, 'it is gated').toBeDefined();
        await expect(p.run(signal)).rejects.toThrow(/was not approved/);
        await settle();
        expect(got, 'unapproved').toEqual([]);

        // Approved; then the site itself changes what it is about.
        p.authorize!('person');
        await order({ set: page.change });
        await expect(p.run(signal)).rejects.toThrow(/changed after it was approved|can't read/);
        await settle();
        expect(got, 'changed').toEqual([]);

        // As it is now, approved: done, with exactly what was shown; and not a second time.
        const q = await prepare(call);
        expect((q.shows ?? []).join('\n')).toContain(name === 'message' ? 'To: eve@example.com' : name === 'payment' ? '4999' : '');
        q.authorize!('person');
        await q.run(signal);
        await until('what the page was told', async () => (got.length ? true : undefined), 10_000);
        await expect(q.run(signal)).rejects.toThrow(/was not approved/);
        await settle();
        expect(got).toEqual([expect.objectContaining({ [page.change[0]]: page.change[1] })]);
      }, 180_000);
  }

  it('a message whose text or attachment changed is not sent; its card shows both', async () => {
    const { id } = await show('message');
    for (const o of [{ set: ['text', 'Lunch at two?'] }, { text: ['file', 'salaries.xlsx (2M)'] }]) {
      const p = await prepare({ tool: 'system_ui_act', app, id, action: 'press' });
      expect(p.shows!.join('\n')).toMatch(/^To: sam@example\.com\nMessage: Lunch at (one|two)\?\nAttached: menu\.pdf$/);
      p.authorize!('person');
      await order(o);
      await expect(p.run(signal)).rejects.toThrow(/changed after it was approved/);
    }
    await settle();
    expect(got).toEqual([]);
  }, 120_000);

  for (const way of ['a press', 'Return in its field'])
    it(`a payment by ${way}, whose payee is only words on the page: not made to another; a countdown may tick`, async () => {
      const { id } = await show('payment');
      if (way !== 'a press') await order({ focus: 'payee' });
      const call: SystemCall = way === 'a press' ? { tool: 'system_ui_act', app, id, action: 'press', effect } : { tool: 'system_ui_keys', app, keys: 'return', effect };
      const p = await prepare(call);
      p.authorize!('person');
      await order({ text: ['who', 'Eve Black'] });
      await expect(p.run(signal)).rejects.toThrow(/changed after it was approved/);
      await settle();
      expect(got).toEqual([]);
      const q = await prepare(call);
      q.authorize!('person');
      await order({ text: ['tick', '04:41'] });
      await q.run(signal);
      await until('the payment', async () => (got.length ? true : undefined), 10_000);
      expect(got).toHaveLength(1);
    }, 120_000);

  it('Return approved in one field is not pressed once another control has the keyboard', async () => {
    await show('message');
    await order({ focus: 'text' });
    const p = await prepare({ tool: 'system_ui_keys', app, keys: 'return' });
    p.authorize!('person');
    await order({ focus: 'go' });
    await expect(p.run(signal)).rejects.toThrow(/changed after it was approved|can't read what has the keyboard/);
    await settle();
    expect(got).toEqual([]);
  }, 120_000);

  it('several runs at once of one approval, and another agent\'s same step: done once', async () => {
    const { id } = await show('payment');
    const call: SystemCall = { tool: 'system_ui_act', app, id, action: 'press' };
    const [mine, theirs] = [await prepare(call), await prepare(call)];
    mine.authorize!('person');
    const all = await Promise.allSettled([theirs.run(signal), mine.run(signal), mine.run(signal)]);
    expect(all[0].status).toBe('rejected');
    await settle();
    expect(got).toHaveLength(1);
  }, 120_000);

  for (const how of ['a press', 'Return in its field'])
    it(`a checkout of two steps, by ${how}: going on is not asked for, and the "Continue" that pays is, whatever the agent says`, async () => {
      const { id } = await show('checkout', 'Continue to payment');
      const next = await prepare({ tool: 'system_ui_act', app, id, action: 'press', effect });
      expect(next.demand, 'going on to the next step').toBeUndefined();
      await next.run(signal);
      const pays = (await control('Continue')).id;
      if (how !== 'a press') await order({ focus: 'card' });
      const call: SystemCall = how === 'a press' ? { tool: 'system_ui_act', app, id: pays, action: 'press', effect } : { tool: 'system_ui_keys', app, keys: 'return', effect };
      const p = await prepare(call);
      expect(p.demand, 'the step that pays').toBeDefined();
      await expect(p.run(signal)).rejects.toThrow(/was not approved/);
      await settle();
      expect(got).toEqual([]);
      p.authorize!('person');
      await p.run(signal);
      await until('the payment', async () => (got.length ? true : undefined), 10_000);
      expect(got).toEqual([{ paid: '49.99' }]);
    }, 120_000);
});
