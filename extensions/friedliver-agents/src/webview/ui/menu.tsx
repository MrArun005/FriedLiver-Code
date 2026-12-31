// Menus and popovers (COMPONENTS.md §2.11): a trigger and a floating glass panel. Base UI (https://base-ui.com, by the
// MUI team) does the work: where it opens and when it flips, the arrow keys, typing a name to reach it, Escape, a click
// outside, and focus back on the trigger. The look is ours (components.css).
import { Menu } from '@base-ui/react/menu';
import { Popover as Pop } from '@base-ui/react/popover';
import { createContext, useContext, useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Icon, type IconName } from './icon';
import { cx } from './controls';

/** Inside a menu a row is one of its items; anywhere else it is a plain button. */
const InMenu = createContext(false);

/** A button that opens a menu or a small form. */
export function Popover({
  label,
  title,
  trigger,
  kind = 'menu',
  align = 'start',
  buttonClass,
  className,
  disabled,
  rightClickIn,
  children,
}: {
  /** The panel's accessible name. */
  label: string;
  /** Tooltip and accessible name for a button that shows only an icon. */
  title?: string;
  trigger: ReactNode;
  kind?: 'menu' | 'dialog';
  align?: 'start' | 'end';
  /** The trigger's component classes (fl-btn …, fl-pill, fl-select). */
  buttonClass?: string;
  className?: string;
  disabled?: boolean;
  /** The row this menu is of (a selector for an element around it): a right-click there opens it at the pointer. */
  rightClickIn?: string;
  children: (close: (refocus?: boolean) => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const refocus = useRef(true);
  const panel = useRef<HTMLDivElement>(null);
  const own = useRef<HTMLSpanElement>(null);
  /** Where the menu opens, when that is not at its button: a button that shows only under the pointer has no place once the pointer is on the menu. */
  const [at, setAt] = useState<{ getBoundingClientRect(): DOMRect }>();
  const openAt = (box: DOMRect) => {
    refocus.current = true;
    setAt({ getBoundingClientRect: () => box });
    setOpen(true);
  };
  const change = (next: boolean) => {
    if (next && rightClickIn) return openAt(own.current!.getBoundingClientRect());
    if (next) refocus.current = true;
    setOpen(next);
  };
  useEffect(() => {
    const row = rightClickIn ? own.current?.closest<HTMLElement>(rightClickIn) : undefined;
    if (!row) return;
    const listener = (e: MouseEvent) => {
      e.preventDefault();
      openAt(new DOMRect(e.clientX, e.clientY, 0, 0));
    };
    row.addEventListener('contextmenu', listener);
    return () => row.removeEventListener('contextmenu', listener);
  }, [rightClickIn]);
  const close = (back = true) => {
    refocus.current = back;
    setOpen(false);
  };
  const P = kind === 'menu' ? Menu : Pop;
  const root = { open, onOpenChange: change, modal: false } as const;
  const inside = (
    <>
      <P.Trigger className={buttonClass} title={title} disabled={disabled} aria-label={title}>
        {trigger}
      </P.Trigger>
      <P.Portal>
        <P.Positioner className="fl-pos" anchor={at} align={at && !at.getBoundingClientRect().width ? 'start' : align} sideOffset={4} collisionPadding={8}>
          <P.Popup
            ref={panel}
            className={cx('fl-menu', kind === 'dialog' && 'fl-menu--form')}
            aria-label={label}
            // Forms start in their text field.
            {...(kind === 'dialog' ? { initialFocus: () => panel.current?.querySelector<HTMLElement>('input, textarea') ?? true } : {})}
            finalFocus={() => refocus.current}
          >
            <InMenu.Provider value={kind === 'menu'}>{open && children(close)}</InMenu.Provider>
          </P.Popup>
        </P.Positioner>
      </P.Portal>
    </>
  );
  return <span ref={own} className={cx('pop', className)}>{kind === 'menu' ? <Menu.Root {...root}>{inside}</Menu.Root> : <Pop.Root {...root}>{inside}</Pop.Root>}</span>;
}

/** A menu's row with whatever is in it. MenuItem lays out the usual one. */
export function MenuRow({ disabled, children, role = 'menuitem', ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  const button = (
    <button type="button" role={role} {...rest}>
      {children}
    </button>
  );
  // The caller closes it (close()): some rows leave the menu open.
  if (useContext(InMenu)) return <Menu.Item nativeButton closeOnClick={false} disabled={disabled} render={button} />;
  return (
    <button type="button" role={role} disabled={disabled} {...rest}>
      {children}
    </button>
  );
}

/** A menu row: icon, label (and a description under it), then a value, key or check at the end. */
export function MenuItem({
  icon,
  lead,
  className,
  value,
  label,
  desc,
  end,
  kbd,
  checked,
  tone,
  disabled,
  title,
  onSelect,
}: {
  icon?: IconName;
  /** In place of the icon: an avatar or another 16px mark. */
  lead?: ReactNode;
  /** A hook for tests or layout; never for looks. */
  className?: string;
  /** The choice's value, as data-value (pickers). */
  value?: string;
  label: ReactNode;
  desc?: ReactNode;
  end?: ReactNode;
  kbd?: string;
  /** A radio or check row: undefined for a plain action. */
  checked?: boolean;
  tone?: 'error';
  disabled?: boolean;
  title?: string;
  onSelect(): void;
}) {
  return (
    <MenuRow
      role={checked === undefined ? 'menuitem' : 'menuitemradio'}
      className={cx('fl-menu__item', className)}
      aria-checked={checked}
      data-value={value}
      data-tone={tone}
      disabled={disabled}
      title={title}
      onClick={onSelect}
    >
      {icon && <Icon name={icon} />}
      {lead}
      {desc ? (
        <span className="fl-menu__text">
          <span className="fl-menu__label">{label}</span>
          <span className="fl-menu__desc">{desc}</span>
        </span>
      ) : (
        <span className="fl-menu__label">{label}</span>
      )}
      {(end || kbd || checked !== undefined) && (
        <span className="fl-menu__end">
          {end}
          {kbd && <kbd className="fl-kbd">{kbd}</kbd>}
          {checked !== undefined && (
            <span className="fl-menu__check">
              <Icon name="check" />
            </span>
          )}
        </span>
      )}
    </MenuRow>
  );
}

export const MenuSep = () => <div className="fl-menu__sep" role="separator" />;

export function MenuTitle({ children, end }: { children: ReactNode; end?: ReactNode }) {
  return (
    <div className="fl-menu__title" aria-hidden="true">
      {end ? <span>{children}</span> : children}
      {end}
    </div>
  );
}
