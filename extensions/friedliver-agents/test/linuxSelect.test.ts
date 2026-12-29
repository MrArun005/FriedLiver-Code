// `select` by the Linux helper (native/linux/friedliver-linux.py select_item): a GTK table takes no cell as selected, and the
// helper then did the cell's own action, which opens the row that is selected. In a file dialog that handed a file to the
// website, and not the one named (a real Chrome, 24 Dec 2026).
import { describe, expect, it } from 'vitest';
import { py, python } from './linuxPy';

/** A table of 3 rows of 4 columns after 4 headers, as GTK's: `at` is the child selected. What was done to it. */
const select = (at: number, o: { table?: boolean; takes?: boolean; nested?: boolean; answers?: boolean } = {}) =>
  py(`
did = []
class Table:
    rows = [0]
    def get_row_at_index(self, i): return (i - 4) // 4
    def get_index_at(self, r, c): return 4 + r * 4 + c
    def get_n_columns(self): return 4
    def get_selected_rows(self): return list(self.rows)
    def is_row_selected(self, r): return r in self.rows
    def add_row_selection(self, r):
        did.append('add %d' % r)
        if ${o.takes === false ? 'True' : 'False'}: return False
        self.rows.append(r); return True
    def remove_row_selection(self, r): self.rows.remove(r); return True
class Sel:
    def select_child(self, i): return ${o.answers ? 'True' : 'False'}
class Node:
    def __init__(self, role, up=None, i=0): self.role, self.up, self.i = role, up, i
    def get_role_name(self): return self.role
    def get_parent(self): return self.up
    def get_index_in_parent(self): return self.i
    def get_selection_iface(self): return Sel() if self.role == 'table' else None
    def get_table_iface(self): return t if self.role == 'table' and ${o.table === false ? 'False' : 'True'} else None
    def get_action_iface(self): did.append('ACTION'); raise SystemExit(1)
t = Table()
table = Node('table')
cell = Node('table cell', table, ${at})
if ${o.nested ? 'True' : 'False'}: cell = Node('table cell', cell, 1)
print(json.dumps({'ok': h.select_item(cell), 'rows': t.rows, 'far': h.selected_cells(table, 8)}))
`) as { ok: boolean; rows: number[]; far: number[] };

/** Pressing a cell by its own action: what is selected when it is done, or that it is not done. `takes`: the table takes the row. */
const press = (at: number, takes = true) =>
  py(`
class Table:
    rows = [0]
    def get_row_at_index(self, i): return (i - 4) // 4
    def get_selected_rows(self): return list(self.rows)
    def is_row_selected(self, r): return r in self.rows
    def add_row_selection(self, r):
        if ${takes ? 'True' : 'False'}: self.rows.append(r)
        return ${takes ? 'True' : 'False'}
    def remove_row_selection(self, r):
        if ${takes ? 'True' : 'False'}: self.rows.remove(r)
        return ${takes ? 'True' : 'False'}
class Node:
    def __init__(self, role, up=None, i=0): self.role, self.up, self.i = role, up, i
    def get_role_name(self): return self.role
    def get_parent(self): return self.up
    def get_index_in_parent(self): return self.i
    def get_selection_iface(self): return None
    def get_table_iface(self): return t if self.role == 'table' else None
h.from_chromium = lambda e: False
t = Table()
ok = h.row_ready(Node('table cell', Node('table'), ${at}))
print(json.dumps({'ok': ok, 'rows': t.rows, 'button': h.row_ready(Node('push button'))}))
`) as { ok: boolean; rows: number[]; button: boolean };

describe.skipIf(!python)('press on a cell of a table', () => {
  it('opens the row that is pressed: it alone is selected first', () => {
    expect(press(8)).toEqual({ ok: true, rows: [1], button: true });
    expect(press(4)).toEqual({ ok: true, rows: [0], button: true });
  });
  it('is not done where another row stays selected, which would be opened instead', () => expect(press(8, false)).toMatchObject({ ok: false, rows: [0] }));
});

describe.skipIf(!python)('select on a cell of a table', () => {
  it('selects its row and no other, and opens nothing', () => {
    expect(select(8)).toMatchObject({ ok: true, rows: [1] });
    expect(select(14)).toMatchObject({ ok: true, rows: [2] });
    expect(select(8, { nested: true })).toMatchObject({ ok: true, rows: [1] });
    expect(select(4)).toMatchObject({ ok: true, rows: [0] });
  });
  it('says no where it cannot be selected, for the helper to say so and do nothing', () => {
    expect(select(8, { takes: false }).ok).toBe(false);
    expect(select(8, { table: false }).ok).toBe(false);
  });
  it('is the list\'s own answer where it gives one', () => expect(select(8, { answers: true })).toMatchObject({ ok: true, rows: [0] }));
  it('the cells of a selected row far down are read for the card', () => expect(select(12).far).toEqual([12, 13, 14, 15]));
});
