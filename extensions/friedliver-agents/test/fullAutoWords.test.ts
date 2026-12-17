// The chat mode is "Full auto" wherever it is named (a tester's run, 2026-12-17: the warning still said "Run in Auto"
// and "Use Auto"): the confirmation, the status bar, tabs, the map, the phone panel, the tools' descriptions, the docs.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { statusTexts } from '../src/shared/names';
import { APPROVAL_NAMES, FULL_AUTO_CONFIRM } from '../src/shared/session';
import { tabTip } from '../src/shared/view';
import type { ChatView } from '../src/shared/model';

const root = path.resolve(__dirname, '..');
const repo = path.resolve(root, '../..');
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx|md|json)$/.test(n) ? [p] : [];
  });

describe('"Full auto" everywhere the chat mode is named', () => {
  it('the confirmation asks to run it in Full auto, with a "Use Full auto" button', () => {
    expect(APPROVAL_NAMES.full).toBe('Full auto');
    expect(FULL_AUTO_CONFIRM.title('“Shopping list”')).toBe('Run “Shopping list” in Full auto?');
    expect(FULL_AUTO_CONFIRM.button).toBe('Use Full auto');
  });

  it('the status bar and a tab\'s tooltip say Full auto', () => {
    const chat = { id: 'c', agent: 'claude', label: 'Claude', title: 'Errands', approval: 'full', busy: false, items: [], cwd: '/w' } as unknown as ChatView;
    expect(statusTexts([], [chat]).auto?.text).toMatch(/^\$\(zap\) Full auto: /);
    expect(tabTip(chat)).toMatch(/ · Full auto$/);
  });

  it('no UI string, warning or doc calls the chat mode "Auto" on its own', () => {
    const sources = [...files(path.join(root, 'src')), path.join(root, 'package.json'), ...files(path.join(repo, 'docs')), path.join(repo, 'README.md')];
    const bad: string[] = [];
    for (const f of sources) {
      const text = readFileSync(f, 'utf8');
      for (const m of text.matchAll(/Run [^\n`'"]{0,60} in Auto\?|['"`]Use Auto['"`]|in Auto mode|\$\(zap\) Auto:|' · Auto'|"Auto">|>Auto: |\*\*Auto\*\* (is|should|to)|\bEdit automatically and Auto\b|keeps allowing \(Auto\b|\bAuto, Edits\b/g)) bad.push(`${path.relative(repo, f)}: ${m[0]}`);
    }
    expect(bad).toEqual([]);
  });
});
