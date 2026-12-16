// The setup's "try it" step (shared/firstRun.ts): a harmless task that proves app control works on this machine, in
// the same calls an agent makes (SystemControl.prepare, then run), with the FriedLiver pointer showing where it acts.
// It opens TextEdit (Mac) or Notepad (Windows), makes a new empty document, brings it to the front and fills in one
// line, then reads the window back to see the line there. It never types into a document that already has text,
// saves nothing and closes nothing: the person closes the window (Don't Save).
import type { SystemCall } from '../bridge/protocol';
import { TRY_APP, TRY_LINE, type TryState } from '../shared/firstRun';
import { parseOutline, type OutlineNode } from '../shared/outline';

/** The part of SystemControl the task uses (tests pass the real one; the unit tests a stand-in). */
export interface TryControl {
  prepare(call: SystemCall): Promise<{ text: string; summary: string; run(signal: AbortSignal): Promise<string>; thenRead?: { run(signal: AbortSignal): Promise<string> } }>;
}

export interface TryOptions {
  control: TryControl;
  platform: 'mac' | 'win';
  signal?: AbortSignal;
  /** Each step as it happens, for the page. */
  progress?: (s: TryState) => void;
  /** Reads before giving up on a window still opening (one a second). */
  tries?: number;
  sleep?: (ms: number) => Promise<void>;
  line?: string;
}

/** The document's text box: TextEdit's text area; Notepad's (a Win32 Edit, or Windows 11's RichEdit "Text editor"). */
export const isTextBox = (platform: 'mac' | 'win', n: OutlineNode): boolean =>
  platform === 'mac' ? n.role === 'text area' : n.role === 'text area' || (n.role === 'text field' && /text editor/i.test(n.name));

/** An empty one: nothing the person wrote is ever replaced. */
export const isEmptyBox = (platform: 'mac' | 'win', n: OutlineNode): boolean => isTextBox(platform, n) && !n.disabled && (n.value === undefined || n.value === '');

export async function runTryIt(opts: TryOptions): Promise<TryState> {
  const { control, platform } = opts;
  const signal = opts.signal ?? new AbortController().signal;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const tries = opts.tries ?? 15;
  const line = opts.line ?? TRY_LINE;
  const app = TRY_APP[platform];
  const state: TryState = { status: 'running', app, steps: [] };
  const step = (what: string, ok = true) => {
    state.steps.push({ what, ok });
    opts.progress?.({ ...state, steps: [...state.steps] });
  };
  const call = async (c: SystemCall): Promise<string> => {
    const p = await control.prepare(c);
    return p.run(signal);
  };
  // The name to read and act on: TextEdit on the Mac; Notepad's process on Windows.
  const target = platform === 'mac' ? 'TextEdit' : 'notepad';
  const read = async () => parseOutline(await call({ tool: 'system_ui_read', app: target }));
  /** Reads until the window shows an empty text box (null if it never does). */
  const emptyBox = async (n: number): Promise<OutlineNode | null> => {
    for (let i = 0; i < n; i++) {
      if (signal.aborted) throw new Error('Stopped.');
      try {
        const { nodes } = await read();
        const empty = nodes.filter((x) => isEmptyBox(platform, x));
        const hit = empty.find((x) => x.focused) ?? empty[0];
        if (hit) return hit;
      } catch {
        // The window is still opening.
      }
      await sleep(1000);
    }
    return null;
  };

  opts.progress?.({ ...state });
  try {
    // 1. Open the app, as system_open does for an agent.
    if (platform === 'mac') await call({ tool: 'system_open', app: 'TextEdit' });
    else {
      const apps = JSON.parse(await call({ tool: 'system_apps' })) as { installed?: string[] };
      const name = apps.installed?.find((n) => /^notepad$/i.test(n)) ?? 'Notepad';
      await call({ tool: 'system_open', app: name });
    }
    step(`Opened ${app}`);
    // 2. An empty document: the one it opened with, else a new one (⌘N / Ctrl+N), never one with text in it.
    let box = await emptyBox(Math.min(tries, platform === 'mac' ? 4 : 6));
    if (!box) {
      await call({ tool: 'system_ui_keys', app: target, keys: platform === 'mac' ? 'cmd+n' : 'ctrl+n' });
      box = await emptyBox(tries);
      if (!box) throw new Error(`${app} showed no empty document, so nothing was typed.`);
      step('Made a new document');
    }
    // 3. In front, so the person sees the pointer and the line arrive.
    await call({ tool: 'system_focus', app: target }).catch(() => undefined);
    // 4. The line, by the same set_value an agent uses (the pointer shows the text box as it fills).
    box = (await emptyBox(tries)) ?? box;
    await call({ tool: 'system_ui_act', app: target, id: box.id, action: 'set_value', value: line });
    step(`Filled in “${line}”`);
    // 5. Read back: the line must be in the window.
    let seen = '';
    for (let i = 0; i < 5 && !seen; i++) {
      const { nodes } = await read();
      if (nodes.some((x) => isTextBox(platform, x) && (x.value ?? '').replace(/\r?\n$/, '') === line)) seen = line;
      else await sleep(500);
    }
    if (!seen) throw new Error(`The line was not found in ${app}'s window afterwards.`);
    step(`Read it back from ${app}`);
    state.status = 'passed';
  } catch (err) {
    state.status = 'failed';
    state.error = (err instanceof Error ? err.message : String(err)).split('\n')[0].slice(0, 300);
    step(state.error, false);
  }
  opts.progress?.({ ...state, steps: [...state.steps] });
  return state;
}
