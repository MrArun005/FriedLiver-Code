// The sections of Settings: in the side bar in place of the chats while Settings is open, or in the page when there is no list.
import { SETTINGS_SECTIONS, type SettingsSection } from '../shared/accounts';
import { computerWord } from '../shared/setup';
import { Button } from './ui';

const COMPUTER = computerWord(document.body.dataset.platform);
const SECTION_NAMES: Record<SettingsSection, string> = { agents: 'Agents', computer: `Your ${COMPUTER}`, maya: 'Maya', rules: 'Rules', history: 'History', general: 'General' };

export function SettingsNav({ at, onBack, onGo }: { at: SettingsSection; onBack(): void; onGo(section: SettingsSection): void }) {
  return (
    <nav className="set-nav fl-nav" aria-label="Settings">
      <Button variant="quiet" size="lg" icon="back" onClick={onBack}>
        Back to tasks
      </Button>
      {SETTINGS_SECTIONS.map((id) => (
        <Button key={id} variant="quiet" size="lg" data-section={id} aria-current={id === at ? 'page' : undefined} onClick={() => onGo(id)}>
          {SECTION_NAMES[id]}
        </Button>
      ))}
    </nav>
  );
}
