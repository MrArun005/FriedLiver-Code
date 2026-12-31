// The Agents, Chats and Images views in Restricted Mode (src/restricted.ts): why nothing starts, and a Trust button.
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { RESTRICTED, whyIn, type RestrictedMessage } from '../shared/restricted';
import { Button } from './ui';

declare function acquireVsCodeApi(): { postMessage(m: unknown): void };
const vscode = acquireVsCodeApi();
const post = (m: RestrictedMessage) => vscode.postMessage(m);

export function RestrictedPage() {
  const [folder, setFolder] = useState<string>();
  useEffect(() => {
    const listener = (e: MessageEvent) => {
      const m = e.data as { type?: string; name?: unknown };
      if (m?.type === 'folder' && typeof m.name === 'string') setFolder(m.name);
    };
    window.addEventListener('message', listener);
    post({ type: 'ready' });
    return () => window.removeEventListener('message', listener);
  }, []);
  return (
    <main className="restricted" data-restricted="">
      <h2>{RESTRICTED.title}</h2>
      <p>{whyIn(folder)}</p>
      <p>{RESTRICTED.careful}</p>
      <div className="restricted-actions">
        <Button variant="primary" onClick={() => post({ type: 'trust' })}>
          {RESTRICTED.trust}
        </Button>
        <Button variant="quiet" onClick={() => post({ type: 'openFolder' })}>
          {RESTRICTED.other}
        </Button>
      </div>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<RestrictedPage />);
