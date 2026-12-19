// The look of the on-screen answer cards (system_ui_say) and the notes' text bubbles (system_ui_annotate), restyled
// when the person asks: background colour, text colour and size (docs/SYSTEM-CONTROL.md, "Replies on screen"). The
// agent passes `background`, `text_color` and `text_size` with either tool; the result is remembered in
// friedliver.system.cardStyle. Text always reads at 4.5:1 or better on its background: the host replaces a text colour
// that would not (pointerOverlay.ts, resolveCardStyle). Pure, so the bridge (parseCall), the host and the tests agree.

/** Text sizes, in points (the cards' and notes' default is "normal", 13). */
export const CARD_SIZES = { small: 12, normal: 13, large: 16, 'x-large': 20 } as const;
export type CardSize = keyof typeof CARD_SIZES;
export const CARD_SIZE_NAMES = Object.keys(CARD_SIZES) as CardSize[];

/** friedliver.system.cardStyle: what the person chose; anything left out is the default look. */
export interface CardStyle {
  /** `#rrggbb` */
  background?: string;
  /** `#rrggbb` */
  text?: string;
  size?: CardSize;
}

/** A change asked for with a tool call: a colour, a size, or "default" to go back to the default for that part. */
export interface StyleChange {
  background?: string | 'default';
  text?: string | 'default';
  size?: CardSize | 'default';
}

/** `#rrggbb` (or `#rgb`, expanded), lower case; undefined for anything else. */
export function styleColor(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  if (/^#[0-9a-f]{3}$/.test(s)) return `#${[...s.slice(1)].map((c) => c + c).join('')}`;
  return undefined;
}

const isSize = (v: unknown): v is CardSize => typeof v === 'string' && (CARD_SIZE_NAMES as string[]).includes(v);

/** The setting as stored; anything malformed is left out (the default look). */
export function cleanCardStyle(v: unknown): CardStyle {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return {};
  const o = v as Record<string, unknown>;
  const background = styleColor(o.background);
  const text = styleColor(o.text);
  return { ...(background ? { background } : {}), ...(text ? { text } : {}), ...(isSize(o.size) ? { size: o.size } : {}) };
}

/** The style arguments of system_ui_say / system_ui_annotate: undefined when none is given, null when one is malformed. */
export function parseStyleArgs(a: Record<string, unknown>): StyleChange | undefined | null {
  const given = (k: string) => a[k] !== undefined;
  if (!given('background') && !given('text_color') && !given('text_size')) return undefined;
  const color = (v: unknown) => (v === 'default' ? 'default' : styleColor(v));
  const out: StyleChange = {};
  if (given('background')) {
    const c = color(a.background);
    if (!c) return null;
    out.background = c;
  }
  if (given('text_color')) {
    const c = color(a.text_color);
    if (!c) return null;
    out.text = c;
  }
  if (given('text_size')) {
    if (a.text_size !== 'default' && !isSize(a.text_size)) return null;
    out.size = a.text_size as CardSize | 'default';
  }
  return out;
}

/** The stored style with a change applied ("default" removes that part). */
export function applyStyle(stored: CardStyle, change: StyleChange): CardStyle {
  const next: CardStyle = { ...stored };
  if (change.background !== undefined) {
    if (change.background === 'default') delete next.background;
    else next.background = change.background;
  }
  if (change.text !== undefined) {
    if (change.text === 'default') delete next.text;
    else next.text = change.text;
  }
  if (change.size !== undefined) {
    if (change.size === 'default') delete next.size;
    else next.size = change.size;
  }
  return next;
}

/** "background #ffd60a, text #000000, size large", or "the default look". */
export function describeStyle(s: CardStyle): string {
  const parts = [s.background ? `background ${s.background}` : '', s.text ? `text ${s.text}` : '', s.size ? `size ${s.size}` : ''].filter(Boolean);
  return parts.length ? parts.join(', ') : 'the default look';
}
