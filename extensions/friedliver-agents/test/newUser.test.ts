// New-user basics (a tester's -22 run): a task typed with no folder open is kept and started once a folder is open;
// an agent that isn't installed says so; the banners over the composer never cover a card's own Allow button.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isAgentKey } from '../src/shared/model';
import { parseWebviewMessage } from '../src/shared/messages';
import { agentWords, pendingTask } from '../src/shared/welcome';

const src = (f: string) => readFileSync(path.join(__dirname, '..', f), 'utf8');

describe('a task typed with no folder open', () => {
  it('Open folder carries the task, checked; it starts in the folder\'s window within ten minutes, once', () => {
    expect(parseWebviewMessage({ type: 'openFolder', task: { agent: 'claude', prompt: 'make a todo app' } })).toEqual({ type: 'openFolder', task: { agent: 'claude', prompt: 'make a todo app' } });
    expect(parseWebviewMessage({ type: 'openFolder' })).toEqual({ type: 'openFolder' });
    expect(parseWebviewMessage({ type: 'openFolder', task: { agent: 'nobody', prompt: 'x' } })).toBeNull();
    const at = 1_000_000;
    expect(pendingTask({ agent: 'claude', prompt: 'make a todo app', at }, at + 60_000, isAgentKey)).toEqual({ agent: 'claude', prompt: 'make a todo app' });
    expect(pendingTask({ agent: 'claude', prompt: 'make a todo app', at }, at + 11 * 60_000, isAgentKey)).toBeUndefined();
    expect(pendingTask(undefined, at, isAgentKey)).toBeUndefined();
  });

  it('the page keeps the words and shows "Open a folder first" with an Open folder button', () => {
    const page = src('src/webview/welcome.tsx');
    expect(page).toMatch(/if \(m\.type === 'needFolder'\) \{\s+setText\(sent\.current\);\s+setNeedFolder\(true\);/);
    expect(page).toMatch(/<b>Open a folder first<\/b>/);
    expect(page).toMatch(/send\(\{ type: 'openFolder', \.\.\.\(text\.trim\(\) \? \{ task: \{ agent, prompt: text\.trim\(\) \} \} : \{\}\) \}\)/);
    expect(src('src/extension.ts')).toMatch(/if \(!this\.core\.roots\(\)\.length\) \{\s+post\(surface, \{ type: 'needFolder' \}\);/);
  });
});

describe('an agent that is not installed', () => {
  it('says "Not installed", never idle', () => {
    expect(agentWords('not-installed', 0, 0)).toBe('Not installed');
    expect(agentWords('signed-in', 0, 0)).toBe('idle');
    expect(agentWords('signed-in', 2, 1)).toBe('2 working, 1 needs you');
  });
});

describe('the banners over the composer', () => {
  it('leave room at the transcript\'s foot for their own height', () => {
    expect(src('media/webview.css')).toMatch(/\.transcript \{[^}]*padding: var\(--sp-5\) var\(--gutter\) calc\(40px \+ var\(--banners-h, 0px\)\);/);
    expect(src('src/webview/chat.tsx')).toMatch(/root\.style\.setProperty\('--banners-h'/);
  });
});
