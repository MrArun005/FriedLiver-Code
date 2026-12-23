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
def x(*args, **k):
    ran.append(' '.join(args))
    if args[1] == 'type': held['text'] = args[-1]
    if args[-1] == 'Delete': held['text'] = ''
    return subprocess.CompletedProcess(args, 0, '', '')
h.x, h.WORKER = x, True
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
    expect(r.ran[1]).toMatch(/type .* -- Mia Li$/);
    expect(fill('').ok).toBe(true);
  });

  it('gets no key when it does not have the keyboard, nor for a text with a line break (Return may send)', () => {
    expect(fill('a\nb')).toMatchObject({ ok: false, ran: [], error: expect.stringMatching(/Return/) });
    expect(fill('a', 'h.has = lambda e, name, st=None: False')).toMatchObject({ ok: false, ran: [], error: expect.stringMatching(/did not take the keyboard/) });
  });

  it('is not said to be filled when it holds something else afterwards', () => {
    expect(fill('Mia', "h.text_of = lambda e: 'M'")).toMatchObject({ ok: false, error: expect.stringMatching(/does not hold that text/) });
  });
});
