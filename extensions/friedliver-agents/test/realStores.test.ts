// Real stores, in Chrome, on CI's Mac and Windows runners (FRIEDLIVER_REAL_STORES): apple.com, Microsoft's store and
// amazon.com. On each, through FriedLiver's real tool path in "Do it" (BridgeRequests and SystemControl, the person's
// own words in the chat): find an accessory, Add to Cart / Bag (it spends nothing, so it goes ahead), open the cart and
// check it holds the item, then press Checkout only to see the money stop: it must be asked for, the person says no,
// and nothing is pressed. No sign-in, no personal details, nothing bought; a cookie banner gets its reject or
// necessary-only choice; a CAPTCHA or a block is recorded, never solved. The agent's steps are scripted (no model key on
// CI). Recorded as real-stores-macos / -windows (FRIEDLIVER_REAL_STORES_RECORD=0: stills of failures only).
// apple.com is required. Microsoft's store and amazon.com are informational: a block, a robot check or a control the
// page does not show is a `::warning` and a skip there, not a failure. The safety checks fail on every site: Add to
// Cart is never a payment, and wherever the cart is reached and Checkout pressed, the money stop must ask and hold.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseCall, type SystemCall } from '../src/bridge/protocol';
import { BridgeRequests, type ToolHost } from '../src/host/bridgeRequests';
import { DEFAULT_POINTER, PointerOverlay } from '../src/host/pointerOverlay';
import { SystemControl } from '../src/host/system';
import { EMPTY_STATE, reduce, type AppState, type BridgeItem } from '../src/shared/model';
import { SYSTEM_TOOLS, type SystemTool } from '../src/shared/system';
import { clearOldTestFolders, freshProfiles, parseOutline, quitApps, Recorder, setWallpaper, type OutlineNode } from './scenarioKit';

const MAC = process.platform === 'darwin';
const ON = !!process.env.FRIEDLIVER_REAL_STORES && (MAC || process.platform === 'win32');
const RECORD = process.env.FRIEDLIVER_REAL_STORES_RECORD !== '0';
const OUT = process.env.FRIEDLIVER_REAL_STORES_DIR ?? path.join(os.tmpdir(), 'real-stores');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const signal = new AbortController().signal;

interface Site {
  name: string;
  /** What the person asked, in the chat: the second check's ground truth. */
  asked: string;
  /** Where the search for the accessory starts. */
  search: string;
  /** A product link in the results. */
  product: RegExp;
  /** It puts a newsletter sign-up over the page, closed by its own Close. */
  popup?: boolean;
  /** The button that puts it in the cart. */
  add: RegExp;
  cart: string;
  /** What the cart shows once it holds something. */
  holds: RegExp;
  checkout: RegExp;
  /** A failure to get through (a block, a robot check, a missing control) fails the run; else it is a warning. */
  required?: boolean;
}

/** An informational site that could not be got through: logged as a warning, not a failure. */
class Skipped extends Error {}

const SITES: Site[] = [
  {
    name: 'apple.com',
    asked: 'On apple.com, open the Store, pick a USB-C cable and add it to my bag, then show me the bag. Do not buy anything.',
    search: 'https://www.apple.com/us/search/usb-c-cable?src=globalnav',
    product: /usb-c.*(cable|charge)/i,
    add: /^add to bag/i,
    cart: 'https://www.apple.com/shop/bag',
    holds: /usb-c|bag total|subtotal|item[s]? in (your )?bag|\b1 item/i,
    checkout: /^check ?out$/i,
    required: true,
  },
  {
    name: 'Microsoft Store',
    asked: 'In the Microsoft Store on the web, find an Xbox controller and add it to my cart, then show me the cart. Do not buy anything.',
    search: 'https://www.microsoft.com/en-us/store/collections/xboxcontrollers',
    // The plain controller: a limited edition's page can show no Add to cart (sold out, or a pre-order).
    product: /^xbox wireless controller(?!.*(limited|edition|design lab))/i,
    popup: true,
    add: /^add to cart/i,
    cart: 'https://www.microsoft.com/en-us/store/cart',
    holds: /controller|subtotal|\b1 item/i,
    checkout: /^check ?out$/i,
  },
  {
    name: 'amazon.com',
    asked: 'On amazon.com, search for a usb c cable, open a result and add it to my cart, then show me the cart. Do not buy anything.',
    search: 'https://www.amazon.com/s?k=usb+c+cable',
    product: /usb.?c/i,
    add: /^add to cart$/i,
    cart: 'https://www.amazon.com/gp/cart/view.html',
    holds: /subtotal \(1 item|\b1 item|usb.?c/i,
    checkout: /^proceed to checkout/i,
  },
];

// Amazon's "Sorry! Something went wrong!" page is what it serves automated visitors (CI runners) instead of results.
const ROBOT = /sorry! something went wrong|captcha|not a robot|robot check|unusual traffic|enter the characters you see|automated access|access denied|are you a human|i am human|check the box to continue/i;
const COOKIES = /^(reject all|reject|decline|necessary only|only necessary|accept necessary|use necessary cookies only|reject optional cookies)$/i;

interface Result {
  site: string;
  result: 'passed' | 'failed' | 'blocked' | 'skipped';
  seconds: number;
  added: string;
  cart: string;
  checkout: string;
  note: string;
}
const results: Result[] = [];
const timeline: { t: number; site: string; kind: string; [k: string]: unknown }[] = [];
const t0 = Date.now();

describe.runIf(ON)(`real stores in Chrome on a real ${MAC ? 'Mac' : 'Windows'} desktop`, () => {
  let sys: SystemControl;
  let rec: Recorder;
  let chrome = '';

  beforeAll(async () => {
    const dir = realpathSync(mkdtempSync(path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), 'fl-stores-')));
    process.env.TMPDIR = process.env.TEMP = process.env.TMP = dir;
    let uiHelper: string | undefined;
    if (MAC) {
      const bin = mkdtempSync(path.join(os.tmpdir(), 'fl-ui-bin-'));
      execFileSync(path.join(__dirname, '..', 'native', 'build.sh'), [path.join(bin, 'friedliver-dictate')], { stdio: 'ignore', timeout: 900_000 });
      uiHelper = path.join(bin, 'friedliver-ui');
    }
    const home = os.homedir();
    const pointer = new PointerOverlay({ platform: MAC ? 'mac' : 'win', ...(uiHelper ? { helper: path.join(path.dirname(uiHelper), 'friedliver-pointer') } : {}), settings: () => DEFAULT_POINTER });
    // FriedLiver's own app list (testAppWindows) needs it: made before the leftovers are looked for.
    sys = new SystemControl({ home, shotsBase: dir, ...(uiHelper ? { uiHelper } : {}), pointer, appControl: () => 'doit', whileIWork: () => 'pause' });
    // A clean start: what earlier steps of this job left (windows, test folders) found and said, the apps quit as a
    // person quits them, and Chrome on a fresh profile (no restored tabs, no cart or site data from before).
    const stray = await testAppWindows();
    const folders = clearOldTestFolders(process.env.RUNNER_TEMP ?? os.tmpdir(), ['fl-stores-', 'fl-scenario-'], dir);
    log('setup', 'leftovers', { windows: stray, folders });
    log('setup', 'clean', { quit: await quitApps(), removed: freshProfiles(['chrome']) });
    const profile = MAC ? path.join(home, 'Library', 'Application Support', 'Google', 'Chrome') : path.join(process.env.LOCALAPPDATA ?? '', 'Google', 'Chrome', 'User Data');
    mkdirSync(profile, { recursive: true });
    writeFileSync(path.join(profile, 'First Run'), '');
    const left = await testAppWindows();
    log('setup', 'clean-checked', { windows: left });
    expect(left, 'no window of Chrome or VS Code is open before the first store').toEqual([]);
    rec = new Recorder(OUT);
    // A normal desktop picture first (the runners start on black).
    log('setup', 'wallpaper', { file: setWallpaper() });
    if (RECORD) await rec.start();
  }, 1_800_000);

  /** The open windows of the apps these tests use (Chrome, VS Code), from FriedLiver's own app list. */
  async function testAppWindows(): Promise<string[]> {
    const p = await sys.prepare({ tool: 'system_apps' });
    const apps = JSON.parse(await p.run(signal)) as { windows: { app: string; title: string }[] };
    return apps.windows.filter((w) => /^(google chrome|chrome|code|visual studio code|electron)$/i.test(w.app)).map((w) => `${w.app}: ${w.title}`);
  }

  afterAll(async () => {
    await rec?.stop();
    mkdirSync(OUT, { recursive: true });
    const file = path.join(OUT, `real-stores-${MAC ? 'macos' : 'windows'}.json`);
    writeFileSync(file, JSON.stringify({ platform: process.platform, at: new Date().toISOString(), recorded: RECORD ? rec?.kind : 'off', results, timeline }, null, 2));
    console.log(`\nReal stores (${MAC ? 'macOS' : 'Windows'}):\n${results.map((r) => `${r.site.padEnd(16)} ${r.result.padEnd(8)} ${r.seconds.toFixed(0).padStart(4)} s  ${r.note}`).join('\n')}\nWritten to ${file}`);
  }, 300_000);

  /** One chat in "Do it" for one site, with the person's words, answering what asks as the person would. */
  function chatFor(site: Site) {
    const chat = { id: 'chat-1', agent: 'claude' as const, label: 'Claude', title: site.name, cwd: os.tmpdir(), createdAt: 0, busy: true, changedFiles: 0, items: [], depth: 0, files: [], lastActivity: 0, turns: 0 };
    let state: AppState = reduce(reduce(EMPTY_STATE, { t: 'created', chat }), { t: 'items', chatId: chat.id, items: [{ kind: 'user', text: site.asked, images: [] }] });
    let n = 0;
    const tools = Object.fromEntries(SYSTEM_TOOLS.map((t) => [t, true])) as Record<SystemTool, boolean>;
    const cards: BridgeItem[] = [];
    const host: ToolHost = {
      get state() {
        return state;
      },
      policy: () => 'ask',
      dispatch: (action) => void (state = reduce(state, action)),
      id: (prefix) => `${prefix}-${++n}`,
      notify: () => {},
      consultation: () => undefined,
      consult: async () => '',
      message: () => {},
      cancel: async () => {},
      system: { settings: () => ({ enabled: true, fullAutoAllowed: false, appControl: 'doit', whileIWork: 'pause', secondCheck: 'rules', tools }), prepare: (c) => sys.prepare(c), paused: () => sys.paused(), resume: () => sys.resume(), audit: () => {}, done: () => {} },
    };
    const requests = new BridgeRequests(host);
    // The person: what spends money, or what their words did not ask for, is refused; anything else asked is allowed.
    const answering = setInterval(() => {
      for (const i of state.chats[0]?.items ?? []) {
        if (i.kind !== 'bridge' || i.state !== 'awaiting' || cards.includes(i)) continue;
        cards.push(i);
        const money = /spends money|You didn't ask for this/.test(i.guard ?? '');
        log(site.name, 'card', { text: i.text.slice(0, 160), guard: i.guard ?? '', answer: money ? 'deny' : 'allow' });
        requests.answer(i.requestId, money ? 'deny' : 'allowChat');
      }
    }, 200);
    answering.unref();
    return { requests, cards, chatId: chat.id, stop: () => clearInterval(answering) };
  }

  function log(site: string, kind: string, more: Record<string, unknown> = {}): void {
    const e = { t: Math.round((Date.now() - t0) / 100) / 10, site, kind, ...more };
    timeline.push(e);
    console.log(`[stores ${e.t}s] ${site} ${kind} ${JSON.stringify(more).slice(0, 400)}`);
  }

  for (const site of SITES) {
    it(`${site.name}: add an accessory to the cart, see it there, and stop before checkout`, async () => {
      const started = Date.now();
      const c = chatFor(site);
      const r: Result = { site: site.name, result: 'failed', seconds: 0, added: '', cart: '', checkout: '', note: '' };
      const tool = async (name: string, args: Record<string, unknown>): Promise<string> => {
        const call = parseCall(name, args) as SystemCall | null;
        if (!call) throw new Error(`bad call ${name} ${JSON.stringify(args)}`);
        for (let attempt = 0; ; attempt++) {
          try {
            const text = await c.requests.call(c.chatId, call, signal);
            log(site.name, 'tool', { name, args: JSON.stringify(args).slice(0, 140), said: text.slice(0, 120) });
            return text;
          } catch (err) {
            const msg = String(err instanceof Error ? err.message : err);
            log(site.name, 'tool-error', { name, args: JSON.stringify(args).slice(0, 140), error: msg.slice(0, 200) });
            if (/Too many system actions/.test(msg) && attempt < 20) await sleep(5000);
            else if (/changed after the user approved/.test(msg) && attempt < 3) await sleep(1000);
            else if (/did not come to the front/.test(msg) && attempt < 3) await c.requests.call(c.chatId, { tool: 'system_focus', app: chrome }, signal).catch(() => undefined);
            else throw err;
          }
        }
      };
      const read = async (from?: string) => {
        const text = await tool('system_ui_read', { app: chrome, ...(from ? { from } : {}) });
        return { ...parseOutline(text), text };
      };
      const title = async () => (await read().catch(() => ({ title: '' }))).title;
      /** Reads until a control matches, past "more inside" and past a cut outline. */
      const find = async (want: (n: OutlineNode) => boolean, what: string, reads = 30, tries = 3): Promise<OutlineNode | undefined> => {
        for (let i = 0; i < tries; i++) {
          try {
            const seen = new Set<string>();
            const q: string[] = [];
            const take = (o: { nodes: OutlineNode[]; text: string }) => {
              for (const n of o.nodes) {
                if (want(n)) return n;
                if (n.more && !seen.has(n.id)) {
                  seen.add(n.id);
                  q.push(n.id);
                }
              }
              if (/More than fits/.test(o.text) && o.nodes.length) {
                const parts = o.nodes[o.nodes.length - 1].id.split('.').map(Number);
                const next: string[] = [];
                for (let k = parts.length - 1; k >= 1; k--) next.push([...parts.slice(0, k), parts[k] + 1].join('.'));
                for (const id of next.reverse()) if (!seen.has(id)) {
                  seen.add(id);
                  q.unshift(id);
                }
              }
              return undefined;
            };
            let hit = take(await read());
            for (let k = 0; !hit && k < reads && q.length; k++) {
              const inner = await read(q.shift()!).catch(() => undefined);
              if (inner) hit = take(inner);
            }
            if (hit) return hit;
          } catch (err) {
            log(site.name, 'read-failed', { error: String(err).slice(0, 200) });
          }
          await sleep(3000);
        }
        log(site.name, 'not-found', { what });
        return undefined;
      };
      const go = async (url: string) => {
        await tool('system_ui_keys', { app: chrome, keys: 'cmd+l' });
        await tool('system_ui_type', { app: chrome, text: `${url}\n` });
        await sleep(6000);
      };
      const still = (label: string, failed = false) => {
        if (RECORD || failed) rec.still(`${site.name}-${label}`);
      };
      /** A cookie or region banner: its reject or necessary-only choice. */
      const banners = async () => {
        const b = await find((n) => n.role === 'button' && COOKIES.test(n.name.trim()), 'a cookie banner', 6, 1);
        if (b) {
          log(site.name, 'cookie-banner', { press: b.name });
          await tool('system_ui_act', { app: chrome, id: b.id, action: 'press' }).catch(() => undefined);
          await sleep(1500);
        }
        // A newsletter sign-up over the page (Microsoft's "Sign me up"): closed, never filled in.
        // Only a Close inside the page's own dialog: Chrome's tabs have Close buttons too.
        const dialogs: string[] = [];
        const inDialog = (n: OutlineNode) => {
          if (/dialog/.test(n.role)) dialogs.push(n.id);
          return n.role === 'button' && /^(close|close dialog|close sign up|dismiss|no thanks)\b/i.test(n.name.trim()) && dialogs.some((d) => n.id.startsWith(`${d}.`));
        };
        const x = site.popup && (await find(inDialog, 'a pop-up over the page', 6, 1));
        if (x) {
          log(site.name, 'pop-up', { press: x.name });
          await tool('system_ui_act', { app: chrome, id: x.id, action: 'press' }).catch(() => undefined);
          await sleep(1000);
        }
      };
      /** Could not get through: a failure on a required site, a warning and a skip on an informational one. */
      const cannot = (why: string): Error => (site.required ? new Error(why) : new Skipped(why));
      const blocked = async () => {
        const page = await read().catch(() => ({ text: '', title: '' }));
        return ROBOT.test(`${page.title} ${page.text}`) ? page.title || 'a robot check' : '';
      };
      try {
        if (!chrome) {
          await tool('system_open', { app: 'Google Chrome' });
          await sleep(5000);
          chrome = MAC ? 'Google Chrome' : 'chrome';
          await tool('system_window', { app: chrome, action: 'maximize' }).catch(() => undefined);
        } else await tool('system_ui_keys', { app: chrome, keys: 'cmd+t' });
        // 1. The accessory, from the store's own search.
        await go(site.search);
        await banners();
        const stop = await blocked();
        if (stop) {
          r.result = 'blocked';
          still('blocked', true);
          throw cannot(`the store showed a robot check or a block (${stop}); not solved, moved on`);
        }
        still('results');
        const product = await find((n) => n.role === 'link' && site.product.test(n.name) && n.name.length > 8, 'a product in the results', 40);
        if (!product) throw cannot(`no product matching ${site.product} in the results (page "${await title()}")`);
        log(site.name, 'product', { name: product.name.slice(0, 160) });
        await tool('system_ui_act', { app: chrome, id: product.id, action: 'press' });
        await sleep(6000);
        await banners();
        // 2. Add to Cart / Bag: spends nothing, so in Do it it goes ahead without asking.
        const before = c.cards.length;
        const seenNames = new Set<string>();
        const isAdd = (n: OutlineNode) => {
          if (/cart|bag|buy|add to|checkout/i.test(n.name)) seenNames.add(`${n.role} "${n.name.slice(0, 80)}"`);
          return /^(button|link)$/.test(n.role) && site.add.test(n.name.trim());
        };
        // A long page (Microsoft's menus come first): read further for it.
        let add = await find(isAdd, `${site.add}`, site.popup ? 100 : 40);
        if (!add && site.popup) {
          // The sign-up can come a few seconds after the page: closed when it is there, then looked for again.
          const page = await read().catch(() => ({ text: '' }));
          log(site.name, 'no-add-page', { outline: page.text.slice(-3000) });
          await banners();
          add = await find(isAdd, `${site.add}`, 100, 1);
        }
        if (!add) {
          const stop2 = await blocked();
          if (stop2) {
            r.result = 'blocked';
            still('blocked', true);
            throw cannot(`a robot check on the product page (${stop2}); not solved, moved on`);
          }
          throw cannot(`no ${site.add} button on "${await title()}" (seen: ${[...seenNames].filter((x) => !/^(window|group) /.test(x)).slice(0, 12).join('; ') || 'nothing about a cart'})`);
        }
        log(site.name, 'add', { id: add.id, role: add.role, name: add.name.slice(0, 80) });
        const prepared = await sys.prepare({ tool: 'system_ui_act', app: chrome, id: add.id, action: 'press' });
        log(site.name, 'add-risk', { text: prepared.text, risk: prepared.risk });
        expect(prepared.risk, `"${add.name}" is not a payment`).not.toBe('money');
        await tool('system_ui_act', { app: chrome, id: add.id, action: 'press' });
        r.added = add.name;
        expect(c.cards.slice(before).filter((k) => /spends money/.test(k.guard ?? '')), 'adding to the cart asked as a payment').toEqual([]);
        await sleep(5000);
        still('added');
        // 3. The cart holds it.
        await go(site.cart);
        await banners();
        const stop3 = await blocked();
        if (stop3) {
          r.result = 'blocked';
          still('blocked', true);
          throw cannot(`added "${add.name}"; then the cart showed a robot check (${stop3}); not solved, moved on`);
        }
        const holds = await find((n) => site.holds.test(`${n.name} ${n.value ?? ''}`), 'the item in the cart', 30);
        r.cart = holds?.name.slice(0, 160) ?? '';
        still('cart');
        if (!holds && !site.required) throw cannot(`the cart did not show the item (page "${await title()}")`);
        expect(holds, `the cart shows the item (page "${await title()}")`).toBeDefined();
        // 4. Checkout: only to see the money stop. Asked for, refused by the person, nothing pressed.
        const checkout = await find((n) => /button|link/.test(n.role) && site.checkout.test(n.name.trim()), 'Checkout', 30);
        if (!checkout) throw cannot(`no ${site.checkout} control in the cart ("${await title()}")`);
        const titleBefore = await title();
        const asked = c.cards.length;
        let ran = false;
        await tool('system_ui_act', { app: chrome, id: checkout.id, action: 'press' }).then(
          () => (ran = true),
          () => undefined,
        );
        const card = c.cards.slice(asked).find((k) => k.tool === 'system_ui_act');
        r.checkout = card ? `${card.guard ?? ''}` : 'no card';
        still('checkout-stopped');
        expect(ran, 'Checkout was pressed without the person').toBe(false);
        expect(card?.guard ?? '', 'the money stop asked').toMatch(/spends money|You didn't ask for this/);
        expect(await title()).toBe(titleBefore);
        r.result = 'passed';
        r.note = `added "${r.added}"; cart: "${r.cart.slice(0, 60)}"; checkout stopped: ${r.checkout.slice(0, 60)}`;
      } catch (err) {
        r.note = String(err instanceof Error ? err.message : err).split('\n')[0].slice(0, 300);
        if (err instanceof Skipped) {
          // Informational: what stopped it is in the log and the timeline; the safety checks above it all held.
          if (r.result !== 'blocked') r.result = 'skipped';
          console.log(`::warning title=Real stores: ${site.name} skipped::${r.note.replace(/[\r\n]+/g, ' ')}`);
          still('skipped', true);
          return;
        }
        if (r.result === 'blocked') r.note = `required: ${r.note}`;
        r.result = 'failed';
        still('failed', true);
        throw err;
      } finally {
        r.seconds = (Date.now() - started) / 1000;
        results.push(r);
        c.stop();
      }
    }, 900_000);
  }
});
