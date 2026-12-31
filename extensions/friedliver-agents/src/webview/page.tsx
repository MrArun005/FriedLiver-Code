// What the whole-window pages share (All tasks, Agents, Images, Needs you): a quiet header with the way between them, and its search.
import { useRef, useState, type ReactNode } from 'react';
import { Button, IconButton, Search } from './ui';
import { send } from './common';

export type PageId = 'tasks' | 'agents' | 'images';
const PAGES: { id: PageId; title: string; open(): void }[] = [
  { id: 'tasks', title: 'All tasks', open: () => send({ type: 'openTasks' }) },
  { id: 'agents', title: 'Agents', open: () => send({ type: 'openAgents' }) },
  { id: 'images', title: 'Images', open: () => send({ type: 'openImages' }) },
];

/** The three pages, the open one in the strong text. `onPage`: for a page this window turns to itself (true when it did). */
export function PageTabs({ at, onPage }: { at: PageId; onPage?(id: PageId): boolean }) {
  return (
    <nav className="page-nav" aria-label="Pages">
      {PAGES.map((p) =>
        p.id === at ? (
          <h1 key={p.id} aria-current="page">
            {p.title}
          </h1>
        ) : (
          <Button key={p.id} variant="quiet" onClick={() => onPage?.(p.id) || p.open()}>
            {p.title}
          </Button>
        ),
      )}
    </nav>
  );
}

/** The page's header: the pages, or back and a name for one that is opened from them; then the page's few actions. */
export function PageHead({ tabs, title, note, onBack, children }: { tabs?: ReactNode; title?: string; note?: ReactNode; onBack?(): void; children?: ReactNode }) {
  return (
    <header className="page-head">
      {onBack && <IconButton icon="back" size="lg" label="Back" title="Back (Esc)" onClick={onBack} />}
      {tabs ?? <h1>{title}</h1>}
      {note && <span className="page-note">{note}</span>}
      <span className="spacer" />
      {children}
    </header>
  );
}

/** Search as one icon until it is wanted: the field opens in its place, and closes again when left empty. `/` presses it. */
export function HeadSearch({ value, onInput, label }: { value: string; onInput(v: string): void; label: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  if (!open && !value) return <IconButton icon="search" size="lg" label={label} title={`${label} (/)`} data-search="" onClick={() => setOpen(true)} />;
  return (
    <div
      ref={box}
      className="page-find"
      onBlur={(e) => !box.current?.contains(e.relatedTarget as Node | null) && setOpen(false)}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        onInput('');
        setOpen(false);
      }}
    >
      <Search autoFocus data-search="" value={value} onInput={onInput} label={label} placeholder={label} />
    </div>
  );
}

/** `/` anywhere on the page: into its search. */
export const focusSearch = () => {
  const el = document.querySelector<HTMLElement>('[data-search]');
  if (el instanceof HTMLButtonElement) el.click();
  else el?.focus();
};
