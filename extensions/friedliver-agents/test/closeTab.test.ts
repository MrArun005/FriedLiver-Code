// Cmd+W in a browser closes the tab in front with no question (Cmd+Shift+T brings it back): on a real Mac it was refused
// as "not approved" (2027-01-02). In any other app it is not sent at all.
import { expect, it } from 'vitest';
import type { SystemCall } from '../src/bridge/protocol';
import { appWith } from './helpers/appWindow';

const win = (title: string) => ({ title, nodes: [{ id: '0', role: 'window', name: title }, { id: '0.0', role: 'text area', name: '', value: 'milk' }] });
const press = async (app: string, keys: string) => {
  const a = appWith(win('Birds'), (_w, s) => { s.win = win('Herons'); }, app);
  await a.read();
  const said = await a.sys.prepare({ tool: 'system_ui_keys', app, keys } as SystemCall).then((p) => p.run(new AbortController().signal));
  return { said, did: a.state.did };
};

it('a browser tab closes at once, and nothing asks', async () => {
  for (const keys of ['cmd+w', 'ctrl+w']) {
    const r = await press('Google Chrome', keys);
    expect(r.did, keys).toHaveLength(1);
    expect(r.did[0]).toMatch(/^keys .*w$/);
    expect(r.said).toContain('Google Chrome');
  }
});

it('in any other app it is refused, and no key is sent', async () => {
  for (const app of ['Notes', 'LibreOffice']) await expect(press(app, 'cmd+w'), app).rejects.toThrow(/isn't a key combination/);
});
