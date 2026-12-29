// A number put in a stepper by the Linux helper (native/linux/friedliver-linux.py set_number): as its value, so the app
// has it. LibreOffice's Insert Table showed 3 columns and made 2 when only the text was set (2026-12-23).
import { describe, expect, it } from 'vitest';
import { py, python } from './linuxPy';

/** `set_number` on a control that shows `text` for the value 2, and takes 1 to 100. */
const set = (value: string, o: { text?: string; role?: string; takes?: string; answers?: string } = {}) =>
  py(`
import io, contextlib
held = {'v': 2.0}
class GError(Exception): pass
class V:
    def get_minimum_value(self): return 1.0
    def get_maximum_value(self): return 100.0
    def get_current_value(self): ${o.answers ?? "return held['v']"}
    def set_current_value(self, n): held['v'] = ${o.takes ?? 'n'}; return True
class E:
    def get_role_name(self): return ${JSON.stringify(o.role ?? 'spin button')}
    def get_value_iface(self): return V()
h.text_of = lambda e: ${JSON.stringify(o.text ?? '2')}
h.WORKER, said, r = True, io.StringIO(), 'refused'
try:
    with contextlib.redirect_stdout(said): r = h.set_number(E(), ${JSON.stringify(value)})
except h.Finished: pass
except KeyError: r = 'KeyError'
print(json.dumps({'r': r, 'v': held['v'], 'error': json.loads(said.getvalue() or '{}').get('error', '')}))
`) as { r: boolean | null | 'refused' | 'KeyError'; v: number; error: string };

describe.skipIf(!python)('a number put in a stepper', () => {
  it('is its value, and checked to be', () => {
    expect(set('3')).toEqual({ r: true, v: 3, error: '' });
    expect(set('3', { takes: '2.0' })).toMatchObject({ r: false });
  });

  it('is refused outside what it takes, never clipped', () => {
    expect(set('500')).toEqual({ r: 'refused', v: 2, error: 'it takes a number from 1 to 100' });
  });

  it('is filled as any field where the app gives no answer for its value (Chrome), and another error is not hidden', () => {
    expect(set('3', { answers: "raise GError('atspi_error: Get failed (1)')" })).toEqual({ r: null, v: 2, error: '' });
    expect(set('3', { answers: "raise KeyError('x')" })).toMatchObject({ r: 'KeyError' });
  });

  it('is filled as text in any other field, with units, or when it is no number', () => {
    for (const r of [set('3', { role: 'entry' }), set('3', { text: '2.00 cm' }), set('3', { text: '200' }), set('three')]) expect(r).toEqual({ r: null, v: 2, error: '' });
  });
});
