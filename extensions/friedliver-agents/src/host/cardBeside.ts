// A card that needs the person while FriedLiver works behind Maya with no window: the chat it is in opens in a small window
// under her, with the card as FriedLiver always draws it, and closes when it is answered (docs/VOICE.md, "Only Maya").
// It is FriedLiver's own window: the click is made there and goes nowhere else. Nothing on Maya's link can answer a card,
// so no program that can read the link's token can either. No vscode here: test/cardBeside.test.ts.
import type { Decision } from '../shared/model';

export interface BesideDeps {
  /** FriedLiver works behind Maya and nobody has its window open. */
  behind(): boolean;
  /** Opens the chat's window (or shows the card in the one that is open). */
  open(chatId: string, id: string): Promise<void>;
  close(chatId: string): void;
  /** Maya says that a card waits, once for each. */
  say(title: string, chatId: string): void;
  error?(err: unknown): void;
}

/** Answered, the window stays this long, so that the person sees what became of it. */
const AFTER_MS = 900;

export class CardBeside {
  private shown: { chatId: string; id: string } | undefined;
  private readonly said = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  constructor(
    private readonly deps: BesideDeps,
    private readonly afterMs = AFTER_MS,
  ) {}

  /** Whether its window is open: a click into it is not the person opening FriedLiver. */
  get isOpen(): boolean {
    return !!this.shown;
  }

  /** What waits for the person now. */
  update(waiting: readonly Decision[]): void {
    if (!this.shown && !this.deps.behind()) return;
    const { shown } = this;
    if (shown && waiting.some((d) => d.id === shown.id)) return;
    clearTimeout(this.timer);
    this.timer = undefined;
    const next = waiting.find((d) => d.chatId === shown?.chatId) ?? waiting[0];
    if (next) {
      if (shown && shown.chatId !== next.chatId) this.deps.close(shown.chatId);
      this.shown = { chatId: next.chatId, id: next.id };
      void this.deps.open(next.chatId, next.id).catch((err: unknown) => {
        // Not shown after all: the next change tries again.
        if (this.shown?.id === next.id) this.shown = undefined;
        this.deps.error?.(err);
      });
      if (!this.said.has(next.id)) {
        this.said.add(next.id);
        this.deps.say(next.title, next.chatId);
      }
      return;
    }
    if (!shown) return;
    this.timer = setTimeout(() => {
      this.shown = undefined;
      this.deps.close(shown.chatId);
    }, this.afterMs);
  }

  /** Its window was closed by the person: nothing is decided by that, and the card is still in the chat. */
  closed(chatId: string): void {
    if (this.shown?.chatId !== chatId) return;
    clearTimeout(this.timer);
    this.shown = undefined;
  }

  dispose(): void {
    clearTimeout(this.timer);
  }
}
