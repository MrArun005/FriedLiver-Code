// Chromium browsers opened by the Linux helper (native/linux/friedliver-linux.py) tell their controls: they are started
// asked to, from a copy of their own menu entry; everything else is opened exactly as it was asked.
import { describe, expect, it } from 'vitest';
import { py, python } from './linuxPy';

const entry = (exec: string) => `# made by a package\n[Desktop Entry]\nVersion=1.0\nName=Google Chrome\nExec=${exec}\nStartupWMClass=google-chrome\n\n[Desktop Action new-window]\nName=New Window\nExec=/usr/bin/google-chrome-stable\n`;
const FLAG = '--force-renderer-accessibility';
const changed = (text: string) => py(`print(json.dumps(h.saying_all(${JSON.stringify(text)})))`) as string | null;

describe.skipIf(!python)('a Chromium browser opened on Linux', () => {
  it('is asked to tell its controls, right after its program, its other words and actions as they were', () => {
    for (const [was, now] of [
      ['/usr/bin/google-chrome-stable %U', `/usr/bin/google-chrome-stable ${FLAG} %U`],
      ['"/opt/brave.com/brave" --incognito %U', `"/opt/brave.com/brave" ${FLAG} --incognito %U`],
      ['env BAMF_DESKTOP_FILE_HINT=/x/chromium.desktop /snap/bin/chromium %U', `env BAMF_DESKTOP_FILE_HINT=/x/chromium.desktop /snap/bin/chromium ${FLAG} %U`],
      ['microsoft-edge-beta %U', `microsoft-edge-beta ${FLAG} %U`],
    ]) expect(changed(entry(was)), was).toBe(entry(now));
  });

  it('any other app, or a browser asked already, is left alone', () => {
    for (const exec of ['firefox %u', 'gedit %U', '/usr/bin/flatpak run com.google.Chrome @@u %U @@', 'chrome-remote-desktop', 'sh -c chromium', `chromium ${FLAG} %U`]) expect(changed(entry(exec)), exec).toBeNull();
    // Only the entry's own command counts, not one of its actions'.
    expect(changed('[Desktop Entry]\nName=X\nExec=x\n[Desktop Action b]\nExec=chromium\n')).toBeNull();
    expect(changed('[Desktop Entry]\nName=X\n[Desktop Action b]\nExec=chromium\n')).toBeNull();
  });

  it('opens the copy with the address it was given; the entry itself is not changed', () => {
    const text = entry('chromium %U');
    const r = py(`
import os, tempfile
with tempfile.TemporaryDirectory() as d:
    f, out = os.path.join(d, 'chromium.desktop'), os.path.join(d, 'out')
    os.mkdir(out)
    open(f, 'w').write(${JSON.stringify(text)})
    args, env = h.browser_entry(['launch', f, 'https://example.com/'], out)
    print(json.dumps({'args': [args[0], os.path.basename(args[1]), args[2]], 'moved': args[1] != f, 'env': env, 'copy': open(args[1]).read(), 'own': open(f).read(),
        'missing': h.browser_entry(['launch', f + 'x.desktop'], out)[0] == ['launch', f + 'x.desktop'], 'other': h.browser_entry(['open', f], out)[1]}))
`) as Record<string, unknown>;
    expect(r).toEqual({ args: ['launch', 'chromium.desktop', 'https://example.com/'], moved: true, env: { ACCESSIBILITY_ENABLED: '1' }, copy: entry(`chromium ${FLAG} %U`), own: text, missing: true, other: {} });
  });
});

/** What has the keyboard in a Chromium window that says all of `focused` ("role name", in its order) is focused. */
const keyboardIn = (focused: string[]) =>
  py(`
class E:
    def __init__(self, role): self.role = role
    def get_toolkit_name(self): return 'Chromium'
    def get_role_name(self): return self.role
h.states = lambda e: None
h.has = lambda e, name, st=None: False
h.all_focused = lambda front: [E(r) for r in ${JSON.stringify(focused)}]
got = h.focused_in(E('frame'))
print(json.dumps(got and got.role))
`) as string | null;

describe.skipIf(!python)('what has the keyboard in a Chromium browser', () => {
  // Chrome 158: its toolbar (a "section") says it is focused all the time, and its page often.
  const always = ['section', 'document web'];

  it('is the password field, so nothing is typed into it, whatever else says it is focused', () => {
    expect(keyboardIn([...always, 'password text'])).toBe('password text');
    expect(keyboardIn(['entry', ...always, 'password text'])).toBe('password text');
  });

  it('is the field, else the button, else the page, else what is left', () => {
    expect(keyboardIn([...always, 'push button', 'entry'])).toBe('entry');
    expect(keyboardIn([...always, 'check box'])).toBe('check box');
    expect(keyboardIn(always)).toBe('document web');
    expect(keyboardIn(['section'])).toBe('section');
    expect(keyboardIn([])).toBeNull();
  });
});

/** `fill_by_keys` with what the field takes in (`takes`), and the programs it ran. */
const fill = (value: string, over = '') =>
  py(`
import io, contextlib, subprocess
ran, held = [], {'text': 'old', 'focus': False}
class C:
    def grab_focus(self): held['focus'] = True; return True
class E:
    def get_component_iface(self): return C()
    def clear_cache_single(self): pass
def x(*args, **k):
    if args[1] == 'getactivewindow': return subprocess.CompletedProcess(args, 0, '5', '')
    ran.append(' '.join(args))
    if args[-1] in ('ctrl+a', 'Delete'): held['text'] = ''
    return subprocess.CompletedProcess(args, 0, '', '')
class T:
    def type(self, ch, delay): ran.append('type ' + ch); held['text'] += ch; return True
    def close(self): pass
h.x, h.WORKER, h.Typist, h.xlib, h.window_pid = x, True, T, lambda: None, lambda w: 7
h.has = lambda e, name, st=None: held['focus']
h.text_of = lambda e: held['text']
${over}
said = io.StringIO()
ok = False
try:
    with contextlib.redirect_stdout(said): ok = h.fill_by_keys(E(), ${JSON.stringify(value)})
except h.Finished: pass
print(json.dumps({'ok': ok, 'ran': ran, 'error': json.loads(said.getvalue() or '{}').get('error', '')}))
`) as { ok: boolean; ran: string[]; error: string };

describe.skipIf(!python)("a page's field filled by keys", () => {
  it('has its text chosen and typed over, and is read back', () => {
    const r = fill('Mia Li');
    expect(r).toMatchObject({ ok: true, error: '' });
    expect(r.ran[0]).toMatch(/ctrl\+a$/);
    // One character at a time: the keyboard is looked at before each.
    expect(r.ran.slice(1)).toEqual([...'Mia Li'].map((ch) => `type ${ch}`));
    expect(fill('').ok).toBe(true);
  });

  it('gets no key when it does not have the keyboard, nor several lines in a field of one', () => {
    expect(fill('a\nb', "h.has = lambda e, name, st=None: held['focus'] and name != 'MULTI_LINE'")).toMatchObject({ ok: false, ran: [], error: expect.stringMatching(/one line/) });
    expect(fill('a', 'h.has = lambda e, name, st=None: False')).toMatchObject({ ok: false, ran: [], error: expect.stringMatching(/did not take the keyboard/) });
  });

  it('gets a new line as Shift+Return, never Return alone (which may send)', () => {
    const r = fill('Hi\r\n\nyou', "h.has = lambda e, name, st=None: held['focus'] or name == 'MULTI_LINE'\nh.text_of = lambda e: held['text'].replace('Hi', 'Hi ')");
    expect(r).toMatchObject({ ok: true, error: '' });
    expect(r.ran.slice(1).map((k) => k.replace(/^.*key\b.* /, ''))).toEqual(['type H', 'type i', 'shift+Return', 'shift+Return', 'type y', 'type o', 'type u']);
  });

  it('gets no more keys once another field has the keyboard', () => {
    const r = fill('Mia Li', "h.has = lambda e, name, st=None: held['focus'] and 'type a' not in ran");
    expect(r).toMatchObject({ ok: false, error: 'another field took the keyboard, so typing stopped after 3 of 6 characters: the text is not all typed' });
    expect(r.ran.slice(1)).toEqual(['type M', 'type i', 'type a']);
  });

  it('is not said to be filled when it holds something else afterwards', () => {
    expect(fill('Mia', "h.text_of = lambda e: 'M'")).toMatchObject({ ok: false, error: expect.stringMatching(/does not hold that text/) });
  });
});

/** `fill_date` on a field with these parts, in its order: what was typed, part by part, and what it holds then. */
const date = (parts: string[], value: string, stays = false) =>
  py(`
import io, contextlib
typed, at = [], {'n': None}
class N:
    def __init__(self, name): self.name, self.v = name, 0
    def get_name(self): return self.name + ' Due'
    def get_role_name(self): return 'spin button'
    def clear_cache_single(self): pass
    def get_value_iface(self): return self
    def get_current_value(self): return float(self.v)
    def get_component_iface(self): return self
    def grab_focus(self): at['n'] = self; return True
ns = [N(p) for p in ${JSON.stringify(parts)}]
class K:
    def __init__(self, *a): pass
    def key(self, k): typed.append(k); at['n'] = ns[ns.index(at['n']) + 1]; return '', True
def type_text(text, kb, delay, done=0, of=0):
    n = at['n']; typed.append(text); n.v = {'A': 1, 'P': 2}.get(text) or int(text)
    if ${stays ? 'True' : 'False'}: n.v = 1
    if n.name != 'Year' and n is not ns[-1]: at['n'] = ns[ns.index(n) + 1]
h.WORKER, h.kids = True, lambda e, *a: list(ns)
h.has = lambda e, name, st=None: e is at['n']
h.Keyboard, h.type_text, h.focused_pid = K, type_text, lambda: 1
h.wait_until = lambda f, *a: f()
said, ok = io.StringIO(), None
try:
    with contextlib.redirect_stdout(said): ok = h.fill_date(object(), ${JSON.stringify(value)})
except h.Finished: pass
print(json.dumps({'ok': ok, 'typed': typed, 'error': json.loads(said.getvalue() or '{}').get('error', '')}))
`) as { ok: boolean | null; typed: string[]; error: string };

describe.skipIf(!python)("a page's date or time field", () => {
  it('is filled whole, each part in the order the field has them', () => {
    expect(date(['Month', 'Day', 'Year'], '2027-01-12')).toEqual({ ok: true, typed: ['01', '12', '2027'], error: '' });
    expect(date(['Day', 'Month', 'Year'], '2027-01-12').typed).toEqual(['12', '01', '2027']);
    // A year first does not go on by itself.
    expect(date(['Year', 'Month', 'Day'], '2027-01-12').typed).toEqual(['2027', 'Right', '01', '12']);
    // Written as the field writes it: its own order.
    expect(date(['Day', 'Month', 'Year'], '03/04/2027').typed).toEqual(['03', '04', '2027']);
  });
  it('takes a time in either way of telling it', () => {
    expect(date(['Hours', 'Minutes', 'AM/PM'], '14:30').typed).toEqual(['02', '30', 'P']);
    expect(date(['Hours', 'Minutes', 'AM/PM'], '12:05 am').typed).toEqual(['12', '05', 'A']);
    expect(date(['Hours', 'Minutes'], '2:30 PM').typed).toEqual(['14', '30']);
  });
  it('says the time it holds, midnight too, and nothing while a part of it is empty', () => {
    const time = (parts: [string, string, number][]) =>
      py(`
class N:
    def __init__(self, name, text, v): self.name, self.text, self.v = name, text, v
    def get_role_name(self): return 'spin button'
    def get_name(self): return self.name + ' Time'
    def get_attributes(self): return {'valuetext': self.text}
    def get_value_iface(self): return self
    def get_current_value(self): return self.v
ns = [N(*p) for p in ${JSON.stringify(parts)}]
h.kids = lambda e, *a: list(ns)
print(json.dumps(h.date_value(object())))
`) as string | null;
    expect(time([['Hours', '09', 9], ['Minutes', '00', 0], ['AM/PM', 'AM', 1]])).toBe('09:00');
    expect(time([['Hours', '12', 12], ['Minutes', '05', 5], ['AM/PM', 'AM', 1]])).toBe('00:05');
    expect(time([['Hours', '02', 2], ['Minutes', '30', 30], ['AM/PM', 'PM', 2]])).toBe('14:30');
    expect(time([['Hours', '00', 0], ['Minutes', '00', 0]])).toBe('00:00');
    expect(time([['Hours', '09', 9], ['Minutes', '0', 0], ['AM/PM', 'AM', 1]])).toBeNull();
    expect(time([['Hours', '09', 9], ['Minutes', '00', 0], ['AM/PM', '0', 0]])).toBeNull();
  });
  it('is left alone for what is no date, and is not said to be filled when it holds another', () => {
    for (const s of ['tomorrow', '14:30', '25:00', '']) expect(date(['Month', 'Day', 'Year'], s), s).toMatchObject({ ok: null, typed: [] });
    expect(date(['Month', 'Day', 'Year'], '2027-02-12', true)).toMatchObject({ ok: null, error: expect.stringMatching(/does not hold that date/) });
  });
});

describe.skipIf(!python)('a link on Linux', () => {
  const opened = (mime: string, url: string, exec = 'chromium %U', settings = '') =>
    py(`
import io, contextlib, os, subprocess, tempfile
ran = {}
class P:
    def __init__(self, args, **k):
        ran['args'], ran['on'] = args, k['env'].get('ACCESSIBILITY_ENABLED')
        ran['exec'] = open(args[2]).read().split('Exec=')[1].split('\\n')[0] if args[1] == 'launch' else ''
    def wait(self, timeout): return 0
with tempfile.TemporaryDirectory() as d:
    os.mkdir(os.path.join(d, 'applications'))
    open(os.path.join(d, 'applications', 'web.desktop'), 'w').write(${JSON.stringify(entry('EXEC'))}.replace('EXEC', ${JSON.stringify(exec)}))
    h.ENV['XDG_DATA_HOME'] = d
    h.x = lambda *a, **k: subprocess.CompletedProcess(a, 0, ${JSON.stringify(mime)} if a[0] == 'gio' else ${JSON.stringify(settings)}, '')
    h.subprocess = type('S', (), {'Popen': P, 'DEVNULL': subprocess.DEVNULL, 'TimeoutExpired': subprocess.TimeoutExpired})
    h.WORKER, h.ARGS = True, ['launch', 'xdg-open', ${JSON.stringify(url)}]
    try:
        with contextlib.redirect_stdout(io.StringIO()): h.launch()
    except h.Finished: pass
print(json.dumps({'by': os.path.basename(ran['args'][0]), 'last': ran['args'][-1], 'exec': ran['exec'], 'on': ran['on']}))
`) as { by: string; last: string; exec: string; on: string | null };
  const MIME = 'Default application for “x-scheme-handler/https”: web.desktop\nRegistered applications:\n';

  it('opens in the default browser telling its controls, when that is made from Chromium', () => {
    expect(opened(MIME, 'https://example.com/')).toEqual({ by: 'gio', last: 'https://example.com/', exec: `chromium ${FLAG} %U`, on: '1' });
    // None was ever chosen: the one xdg-settings finds.
    expect(opened('No default applications\n', 'https://example.com/', undefined, 'web.desktop\n')).toMatchObject({ by: 'gio', on: '1' });
  });
  it('any other browser, no default, or a file is opened as before', () => {
    const before = { by: 'xdg-open', exec: '', on: null };
    expect(opened(MIME, 'https://example.com/', 'firefox %u')).toEqual({ ...before, last: 'https://example.com/' });
    expect(opened('No default applications for “x-scheme-handler/https”\n', 'https://example.com/')).toEqual({ ...before, last: 'https://example.com/' });
    expect(opened(MIME, '/home/me/a.pdf')).toEqual({ ...before, last: '/home/me/a.pdf' });
  });
});
