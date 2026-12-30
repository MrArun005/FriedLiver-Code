// A LibreOffice list box as the Linux helper reads and fills it (native/linux/friedliver-linux.py list_box, toolbar_box): what is
// shown is a switch without a name; its combo box and its text are hidden, and setting that text chose nothing (30 Dec 2026).
import { describe, expect, it } from 'vitest';
import { py, python } from './linuxPy';

const look = (o: { hidden?: boolean; label?: string; switchName?: string } = {}) =>
  py(`
class Node:
    def __init__(self, role, name='', shown=True, up=None): self.role, self.n, self.shown, self.up, self.k = role, name, shown, up, []
    def get_role_name(self): return self.role
    def get_name(self): return self.n
    def get_description(self): return ''
    def get_relation_set(self): return []
    def get_attributes(self): return {}
    def get_parent(self): return self.up
    def get_child_count(self): return len(self.k)
    def get_child_at_index(self, i): return self.k[i]
    def get_value_iface(self): return True
    def get_action_iface(self): return True
h.has = lambda e, s, st=None: e.shown if s == 'SHOWING' else False
group = Node('filler')
shown = ${o.hidden === false ? 'True' : 'False'}
group.k = [Node('text', '', shown, group), Node('combo box', ${JSON.stringify(o.label ?? '')}, shown, group), Node('toggle button', ${JSON.stringify(o.switchName ?? '')}, True, group)]
e = group.k[2]
bar = Node('tool bar'); font = Node('panel', 'Font Name', True, bar); other = Node('panel', 'Page', True, group)
role = h.role_word(e)
print(json.dumps({'role': role, 'name': h.name_of(e, role), 'font': h.toolbar_box(font), 'other': h.toolbar_box(other)}))
`) as { role: string; name: string; font: boolean; other: boolean };

describe.skipIf(!python)('a list box of LibreOffice', () => {
  it('is told as a combo box, by its hidden label', () => {
    expect(look({ label: 'with' })).toMatchObject({ role: 'combo box', name: 'with' });
    expect(look()).toMatchObject({ role: 'combo box', name: '' });
  });
  it('is no other switch: one with a name, or beside a field that is shown', () => {
    expect(look({ switchName: 'Bold' }).role).toBe('switch');
    expect(look({ hidden: false }).role).toBe('switch');
  });
  it('a box of the toolbar is written in; another panel is not', () => {
    expect(look()).toMatchObject({ font: true, other: false });
  });
});

/** Writing in a toolbar's box: whether the keyboard leaves the document at the click (`leaves`), and what was then done. */
const enter = (leaves: boolean, told = true) =>
  py(`
did = []
class R: x, y, width, height = 4, 60, 180, 34
class Box:
    def get_component_iface(self): return self
    def get_extents(self, kind): return R
class Doc:
    focused = True
    def clear_cache_single(self): pass
doc = Doc()
def click(*a, **k):
    did.append(' '.join(a[1:]))
    doc.focused = not ${leaves ? 'True' : 'False'}
class Keys:
    def __init__(self, pid): pass
    def key(self, k): did.append(k); return '', True
class CT: WINDOW = 1
class At: CoordType = CT
h.Atspi = At
h.x, h.Keyboard = click, Keys
h.geometry = lambda w: {'x': 0, 'y': 20, 'width': 1280, 'height': 880}
h.owner_at = lambda x, y: (0, 7)
h.active_window = lambda: 7
h.keyboard_at = lambda f: ${told ? 'doc' : 'None'}
h.has = lambda e, s, st=None: e.focused
h.type_text = lambda t, kb, d: did.append('type ' + t)
print(json.dumps({'why': h.enter_in_box(Box(), 'Heading 1', 7, object(), 1), 'did': did}))
`) as { why: string; did: string[] };

describe.skipIf(!python)("a box of LibreOffice's toolbar is written in", () => {
  it('at its place under the title bar, once the keyboard has left the document', () => {
    expect(enter(true)).toEqual({ why: '', did: ['mousemove 64 97 click 1', 'ctrl+a', 'type Heading 1', 'Return'] });
  });
  it('never while the document may have the keyboard: all its text would be replaced', () => {
    expect(enter(false)).toEqual({ why: expect.stringContaining('nothing was written'), did: ['mousemove 64 97 click 1'] });
    expect(enter(true, false)).toEqual({ why: expect.stringContaining('cannot tell'), did: [] });
  });
});
