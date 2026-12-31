import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The owner's rule: the chat uses the whole width, and so does what All tasks and Agents show beside each other; only a
// list of rows keeps a reading width (the approved mock-up: 960).
describe('full width', () => {
  const css = readFileSync('media/webview.css', 'utf8');
  it('does not cap the chat transcript to a fixed column', () => {
    expect(css).not.toMatch(/\.transcript > \* \{\s*max-width: \d+px/);
  });
  it('does not cap the pages: their scroll area, the running agents and the images fill it', () => {
    for (const part of ['page', 'page-body', 'tiles', 'gallery-grid']) {
      const rule = css.match(new RegExp(`\\n\\.${part} \\{([^}]*)\\}`));
      expect(rule, part).toBeTruthy();
      expect(rule![1]).not.toMatch(/max-width/);
    }
  });
});
