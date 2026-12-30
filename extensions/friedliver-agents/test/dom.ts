// A page for the webview's components: a real DOM (happy-dom), so React runs here as it does in a webview.
import { Window } from 'happy-dom';
import { act, type ReactNode } from 'react';
import type { Root } from 'react-dom/client';

export const posted: unknown[] = [];

/** Sets the page up as VS Code does. Call it before importing a webview module (React reads `window` when it loads). */
export function openPage(): void {
  const window = new Window({ url: 'http://localhost/' });
  const set = (k: string, value: unknown) => Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  set('window', window);
  for (const k of ['document', 'navigator', 'Node', 'Element', 'HTMLElement', 'HTMLInputElement', 'HTMLTextAreaElement', 'HTMLIFrameElement', 'SVGElement', 'Event', 'KeyboardEvent', 'MouseEvent', 'PointerEvent', 'MutationObserver', 'ResizeObserver', 'IntersectionObserver', 'getComputedStyle'] as const)
    set(k, (window as unknown as Record<string, unknown>)[k]);
  set('requestAnimationFrame', (f: () => void) => setTimeout(f, 0));
  set('cancelAnimationFrame', (t: ReturnType<typeof setTimeout>) => clearTimeout(t));
  set('acquireVsCodeApi', () => ({ postMessage: (m: unknown) => posted.push(m), getState: () => undefined, setState() {} }));
  set('IS_REACT_ACT_ENVIRONMENT', true);
}

/** Draws something on the page. */
export async function mount(node: ReactNode) {
  const { createRoot } = await import('react-dom/client');
  const root = document.createElement('div');
  document.body.append(root);
  let r: Root;
  act(() => {
    r = createRoot(root);
    r.render(node);
  });
  return {
    root,
    all: (cls: string) => [...root.getElementsByClassName(cls)] as HTMLElement[],
    text: () => root.textContent ?? '',
    close: () => (act(() => r.unmount()), root.remove()),
  };
}

const KIND: Record<string, string> = { pointerleave: 'pointerout', pointerenter: 'pointerover' };

/** What a person does to a control, bubbling as in a browser (leaving and entering reach React as out and over). */
export function fire(el: Element, type: string, more: Record<string, unknown> = {}): void {
  const E = type.startsWith('key') ? KeyboardEvent : type.startsWith('pointer') ? PointerEvent : MouseEvent;
  act(() => void el.dispatchEvent(new E(KIND[type] ?? type, { bubbles: true, cancelable: true, button: 0, ...more })));
}
