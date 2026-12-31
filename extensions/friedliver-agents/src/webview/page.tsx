// What the whole-window pages share (All tasks, Agents, Images, Needs you): a quiet header with its name, and its search.
import { useRef, useState, type ReactNode } from 'react';
import { IconButton, Search } from './ui';

/** The page's header: back when it was opened from another, its name, then the page's few actions. `more`: what is wanted now and then, shown under the pointer or the focus. */
export function PageHead({ title, note, onBack, more, children }: { title: string; note?: ReactNode; onBack?(): void; more?: ReactNode; children?: ReactNode }) {
  return (
    <header className="page-head">
      {onBack && <IconButton icon="back" size="lg" label="Back" title="Back (Esc)" onClick={onBack} />}
      <h1>{title}</h1>
      {note && <span className="page-note">{note}</span>}
      <span className="spacer" />
      {more && <span className="head-more">{more}</span>}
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
