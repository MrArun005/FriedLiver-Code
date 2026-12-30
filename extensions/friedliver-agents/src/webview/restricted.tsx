// The Agents, Chats and Images views in Restricted Mode (src/restricted.ts): why nothing starts, and a Trust button.
import { createRoot } from 'react-dom/client';
import { RESTRICTED, type RestrictedMessage } from '../shared/restricted';
import { BrandMark, Button } from './ui';

declare function acquireVsCodeApi(): { postMessage(m: unknown): void };
const vscode = acquireVsCodeApi();
const post = (m: RestrictedMessage) => vscode.postMessage(m);

export function RestrictedPage() {
  return (
    <main className="restricted" data-restricted="">
      <BrandMark size={40} className="empty-mark" />
      <h2>{RESTRICTED.title}</h2>
      <p className="hint">{RESTRICTED.why}</p>
      <p className="hint">{RESTRICTED.careful}</p>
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

const root = document.getElementById('root');
if (root && document.body.dataset.surface === 'restricted') {
  createRoot(root).render(<RestrictedPage />);
  post({ type: 'ready' });
}
