// Floating surfaces (COMPONENTS.md §2.12, §2.13, §2.15): tooltip, toast, dialog, sheet. Base UI handles focus, Escape
// and placing; glass and elevation come from components.css.
import { Dialog as Base } from '@base-ui/react/dialog';
import { Tooltip as Tip } from '@base-ui/react/tooltip';
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Icon, type IconName } from './icon';
import { keyText } from './keys';
import { Button, IconButton, cx } from './controls';
import { Countdown, type Tone } from './display';
import { dismissTimer } from '../../shared/toasts';

/**
 * A tooltip for a control whose label isn't on screen: after half a second of hover, or at once on focus (Base UI places
 * it, keeps it in the window and shows the next one at once while you move along a bar). `children` is the control.
 */
export function Tooltip({ text, kbd, delay = 500, side = 'top', children }: { text?: string; kbd?: string; delay?: number; side?: 'top' | 'bottom'; children: ReactElement }) {
  if (!text) return children;
  return (
    <Tip.Root>
      <Tip.Trigger delay={delay} render={children} />
      <Tip.Portal>
        <Tip.Positioner className="fl-pos" side={side} sideOffset={8} collisionPadding={8}>
          <Tip.Popup className="fl-tip" role="tooltip">
            {text}
            {kbd && <kbd className="fl-kbd">{keyText(kbd)}</kbd>}
          </Tip.Popup>
        </Tip.Positioner>
      </Tip.Portal>
    </Tip.Root>
  );
}

const TOAST_ICON: Partial<Record<Tone, IconName>> = { info: 'info', success: 'check', done: 'check', warn: 'warn', error: 'alert', failed: 'alert' };

/** A toast: what happened, optional actions, a ×; with `seconds` it counts down (paused while hovered or focused). */
export function Toast({
  tone,
  title,
  text,
  action,
  actions,
  seconds,
  onClose,
}: {
  tone?: Tone;
  title: ReactNode;
  text?: ReactNode;
  action?: { label: string; run(): void };
  actions?: { label: string; run(): void }[];
  seconds?: number;
  onClose(): void;
}) {
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const paused = hover || focus;
  const close = useRef(onClose);
  close.current = onClose;
  const timer = useRef<ReturnType<typeof dismissTimer>>(undefined);
  useEffect(() => {
    if (!seconds) return;
    timer.current = dismissTimer(seconds, () => close.current());
    return () => timer.current?.clear();
  }, [seconds]);
  useEffect(() => (paused ? timer.current?.pause() : timer.current?.resume()), [paused]);
  const icon = tone && TOAST_ICON[tone];
  const buttons = [...(action ? [action] : []), ...(actions ?? [])];
  return (
    <div
      className="fl-toast"
      data-tone={tone}
      role={tone === 'error' || tone === 'failed' ? 'alert' : 'status'}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      onFocus={() => setFocus(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setFocus(false)}
    >
      {icon && <Icon name={icon} />}
      <div className="fl-toast__body">
        <div className="fl-toast__title">{title}</div>
        {text && <div className="fl-toast__text">{text}</div>}
        {buttons.length > 0 && (
          <div className="fl-toast__actions">
            {buttons.map((a) => (
              <Button key={a.label} size="sm" onClick={() => (a.run(), onClose())}>
                {a.label}
              </Button>
            ))}
          </div>
        )}
      </div>
      <IconButton icon="close" label="Dismiss" size="sm" muted onClick={onClose} />
      {seconds ? <Countdown seconds={seconds} paused={paused} label="Closes automatically" /> : null}
    </div>
  );
}

/** Where toasts stack: bottom right, newest last. */
export const ToastRegion = ({ children }: { children: ReactNode }) => (
  <div className="fl-toasts" aria-live="polite">
    {children}
  </div>
);

/** The page behind a dialog, the dialog, and its way out: focus kept inside, Escape, and focus back where it was (Base UI). */
function Modal({ className, overlay, label, dismissable = true, onClose, children }: { className: string; overlay?: string; label?: string; dismissable?: boolean; onClose(): void; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  return (
    <Base.Root open onOpenChange={(open) => !open && onClose()} disablePointerDismissal={!dismissable}>
      <Base.Portal>
        <Base.Backdrop className={cx('fl-overlay', overlay)} />
        <Base.Popup ref={panel} className={className} aria-label={label} initialFocus={() => panel.current?.querySelector<HTMLElement>('[data-autofocus]') ?? true}>
          {children}
        </Base.Popup>
      </Base.Portal>
    </Base.Root>
  );
}

/** A dialog. Focus starts on the element marked data-autofocus (put it on Cancel for anything destructive); a click outside closes only when `dismissable`. */
export function Dialog({ title, sub, children, foot, wide, dismissable, onClose }: { title: ReactNode; sub?: ReactNode; children?: ReactNode; foot?: ReactNode; wide?: boolean; dismissable?: boolean; onClose(): void }) {
  return (
    <Modal className={cx('fl-dialog', wide && 'fl-dialog--wide')} dismissable={dismissable} onClose={onClose}>
      <div className="fl-dialog__head">
        <div>
          <Base.Title className="fl-dialog__title">{title}</Base.Title>
          {sub && <Base.Description className="fl-dialog__sub">{sub}</Base.Description>}
        </div>
        <IconButton icon="close" label="Close" size="sm" muted onClick={onClose} />
      </div>
      {children}
      {foot && <div className="fl-dialog__foot">{foot}</div>}
    </Modal>
  );
}

/** A bottom sheet: rises from the edge, 60% high at most; the handle, Escape or a click outside closes it. */
export const Sheet = ({ label, children, onClose }: { label: string; children: ReactNode; onClose(): void }) => (
  <Modal className="fl-sheet" overlay="fl-overlay--sheet" label={label} onClose={onClose}>
    <button type="button" className="fl-sheet__handle" aria-label="Close" onClick={onClose} />
    {children}
  </Modal>
);
