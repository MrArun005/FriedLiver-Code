import { describe, expect, it } from 'vitest';
import { liveHtml } from '../src/host/liveHtml';

const play = (text: string) => ({ name: 'nature.html', agent: 'Claude', text, src: 'https://file+.vscode-resource.vscode-cdn.net/w/nature.html', pace: { perStep: 1, stepMs: 25 } });

describe('the Live panel page', () => {
  it('carries the file as data: its </script> or markup can never end the panel\'s script', () => {
    const html = liveHtml('https://*.vscode-cdn.net', play('<script>alert(1)</script></script><img src=x onerror=alert(2)>'));
    expect(html.match(/<\/script>/g)).toHaveLength(1);
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('\\u003cscript>alert(1)');
  });

  it('runs only its own nonce script; the preview while writing has no scripts, the finished page a sandbox of its own', () => {
    const html = liveHtml('https://*.vscode-cdn.net', play('<svg></svg>'));
    const csp = /content="([^"]+)"/.exec(html)![1];
    expect(csp).toContain("default-src 'none'");
    expect(csp).toMatch(/script-src 'nonce-[^']+'(;|$)/);
    expect(csp).toContain('frame-src https://*.vscode-cdn.net');
    expect(html).toContain('<iframe id="view" title="What it looks like" sandbox=""></iframe>');
    expect(html).toContain("real.setAttribute('sandbox', 'allow-scripts')");
    expect(html).not.toContain('allow-same-origin');
  });

  it('names the file and agent as text', () => {
    const html = liveHtml('x', { ...play(''), name: '<b>x</b>.svg', agent: 'A&B' });
    expect(html).toContain('&#60;b&#62;x&#60;/b&#62;.svg');
    expect(html).toContain('A&#38;B');
  });
});
