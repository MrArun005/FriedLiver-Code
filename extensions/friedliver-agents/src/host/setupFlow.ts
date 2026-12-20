// The first-run setup's state on the host (shared/firstRun.ts has the rules): which step it is on, what was chosen,
// what the OS says, how the try-it went. No vscode here, so the whole flow is tested with the real logic and fake OS
// answers (test/firstRun.test.ts); host/setupPage.ts puts it in a webview and wires it to the editor.
import { canContinue, DEFAULT_CHARACTER, dragHints, firstStep, stepsFor, suggestAgent, type AgentTile, type FlowMessage, type FlowStep, type FlowView, type SetupAgent, type SetupChoices, type TryState } from '../shared/firstRun';
import type { MayaState } from '../shared/maya';
import type { SetupView } from '../shared/setup';

export interface FlowDeps {
  /** What the OS says now (host/permissionCheck.ts). */
  check(): Promise<SetupView>;
  /** The agents' tiles, from Agents & Accounts' last check. */
  agents(): AgentTile[];
  checkAgent(agent: SetupAgent): Promise<void>;
  /** Opens Agents & Accounts on the agent's card: the person signs in there themselves. */
  signIn(agent: SetupAgent): void;
  /** The choices already saved (the user's own settings and the shared character), and whether setup was finished. */
  load(): Promise<{ choices: SetupChoices; finished: boolean }>;
  /** Saves choices; returns what is saved now (the person may say no to Do it's confirmation). */
  apply(choices: SetupChoices): Promise<SetupChoices>;
  /** Setup done: never opened by itself again. */
  finish(): Promise<void>;
  tryIt(progress: (s: TryState) => void): Promise<TryState>;
  /** Opens the System Settings pane for a row (the URL is the host's, from a fixed table). */
  openPane(key: string): void;
  /** Shows the app in Finder, to drag into a permission list. */
  reveal(): void;
  /** FriedLiver: Open Maya: starts the installed Companion, or offers its downloads (it ships in its own releases). */
  openMaya(): void | PromiseLike<unknown>;
  /** Whether Maya runs (linked to this window), is installed, or is not found; unset where the host can't tell. */
  maya?(): MayaState;
  /** Runs FriedLiver: Turn On Hands-Free, whose modal asks; never turns it on by itself. */
  handsFreeOn(): void | PromiseLike<unknown>;
  /** Whether hands-free is on (the user's own setting). */
  handsFree?(): boolean;
  post(view: FlowView): void;
  close(): void;
  now(): number;
}

/** Choices recommended before the person picks: Careful first, and in the background. */
const RECOMMENDED: SetupChoices = { mode: 'careful', work: 'background' };

export class SetupFlow {
  private steps: FlowStep[] | null = null;
  private step: FlowStep = 'agent';
  private choices: SetupChoices = {};
  /** Choices shown as picked but not saved yet (the recommendations): saved when the person moves on. */
  private pending: SetupChoices = {};
  private view: SetupView = { platform: 'other', rows: [], at: 0 };
  private tried: TryState = { status: 'idle', steps: [] };
  private readonly opened: Record<string, number> = {};
  private finished = false;
  private trying?: Promise<TryState>;

  constructor(private readonly deps: FlowDeps) {}

  /** The page as it should look now. */
  current(): FlowView {
    const steps = this.steps ?? stepsFor(this.view.platform, this.view.rows);
    return {
      platform: this.view.platform,
      ...(this.view.linuxControl ? { linuxControl: true } : {}),
      steps,
      step: this.step,
      choices: { ...this.pending, ...this.choices },
      agents: this.deps.agents(),
      rows: this.view.rows,
      at: this.view.at,
      try: this.tried,
      dragHint: dragHints(this.view.platform, this.view.rows, this.opened, this.deps.now()),
      finished: this.finished,
      ...(this.deps.maya ? { maya: this.deps.maya() } : {}),
      ...(this.deps.handsFree?.() ? { handsFree: true } : {}),
    };
  }

  /** Asks the OS again and redraws (every two seconds while the page shows, and when the editor gets the focus). */
  async refresh(): Promise<void> {
    this.view = await this.deps.check();
    this.deps.post(this.current());
  }

  /** A voice request reached the editor while the page was open: the try-it step says so. */
  voiceHeard(text: string): void {
    this.tried = { ...this.tried, voiceHeard: text.slice(0, 200) };
    this.deps.post(this.current());
  }

  async handle(m: FlowMessage): Promise<void> {
    switch (m.type) {
      case 'ready':
        return this.start();
      case 'recheck':
        return this.refresh();
      case 'choose': {
        this.choices = { ...this.choices, ...(await this.deps.apply(m.choices)) };
        for (const k of Object.keys(m.choices) as (keyof SetupChoices)[]) delete this.pending[k];
        this.deps.post(this.current());
        return;
      }
      case 'go':
        return this.go(m.step);
      case 'open':
        this.opened[m.key] = this.deps.now();
        this.deps.openPane(m.key);
        this.deps.post(this.current());
        return;
      case 'reveal':
        this.deps.reveal();
        return;
      case 'companion':
        await this.deps.openMaya();
        this.deps.post(this.current());
        return;
      case 'handsFree':
        await this.deps.handsFreeOn();
        this.deps.post(this.current());
        return;
      case 'checkAgent':
        await this.deps.checkAgent(m.agent);
        this.deps.post(this.current());
        return;
      case 'signIn':
        this.deps.signIn(m.agent);
        return;
      case 'try':
        await this.tryIt();
        return;
      case 'finish':
        await this.savePending();
        await this.deps.finish();
        this.finished = true;
        this.deps.close();
        return;
      case 'close':
        this.deps.close();
        return;
    }
  }

  private async start(): Promise<void> {
    const [{ choices, finished }, view] = await Promise.all([this.deps.load(), this.deps.check()]);
    this.view = view;
    this.finished = finished;
    // The steps are fixed once, when the page opens: a permission granted on the way does not take its step away.
    this.steps ??= stepsFor(view.platform, view.rows);
    this.choices = choices;
    this.pending = {};
    if (!choices.agent) this.pending.agent = suggestAgent(this.deps.agents());
    if (!choices.mode) this.pending.mode = RECOMMENDED.mode;
    if (!choices.work) this.pending.work = RECOMMENDED.work;
    // Nobody chose yet: Maya, under the default look. Someone who chose a character before keeps it and its name.
    if (!choices.character) {
      this.pending.character = DEFAULT_CHARACTER;
      if (choices.maya === undefined) this.pending.maya = true;
    }
    this.step = firstStep(this.steps, choices, finished);
    this.deps.post(this.current());
    void this.checkAgents();
  }

  /**
   * The agents nobody has checked yet are checked as the page opens, so a new person sees "Signed in" or "Not installed
   * yet" without pressing Check; the suggestion follows what the checks find until the person picks one.
   */
  private async checkAgents(): Promise<void> {
    const unchecked = this.deps.agents().filter((a) => a.available && a.state === 'unknown');
    if (!unchecked.length) return;
    await Promise.all(unchecked.map((a) => this.deps.checkAgent(a.key).catch(() => undefined)));
    if (!this.choices.agent) this.pending.agent = suggestAgent(this.deps.agents());
    this.deps.post(this.current());
  }

  /** To another step: back always; forward only past steps that are done (permissions may be skipped). */
  private async go(to: FlowStep): Promise<void> {
    const steps = this.steps ?? stepsFor(this.view.platform, this.view.rows);
    const from = steps.indexOf(this.step);
    const target = steps.indexOf(to);
    if (target < 0) return;
    // The first step that still needs a choice, between here and there (permissions may be skipped).
    const blocked = (choices: SetupChoices): FlowStep | undefined =>
      steps.slice(from, target).find((s) => s !== 'permissions' && !canContinue(s, choices, this.view.rows).ok);
    if (target > from) {
      // As the page shows it: the recommendations count as picked.
      const stop = blocked({ ...this.pending, ...this.choices });
      if (stop) {
        this.step = stop;
        this.deps.post(this.current());
        return;
      }
      // The page moves at once; saving the recommendations (a few settings writes) follows. Should the save not keep
      // a choice, the page goes back to the step that needs it.
      this.step = to;
      this.deps.post(this.current());
      await this.savePending();
      const lost = blocked(this.choices);
      if (lost) {
        this.step = lost;
        this.deps.post(this.current());
      }
      return;
    }
    this.step = to;
    this.deps.post(this.current());
  }

  /** The recommendations the person moved on with are their choices: saved like a click. */
  private async savePending(): Promise<void> {
    if (!Object.keys(this.pending).length) return;
    const p = this.pending;
    this.pending = {};
    this.choices = { ...this.choices, ...(await this.deps.apply(p)) };
  }

  private async tryIt(): Promise<TryState> {
    if (this.trying) return this.trying;
    this.tried = { status: 'running', steps: [], ...(this.tried.voiceHeard ? { voiceHeard: this.tried.voiceHeard } : {}) };
    this.deps.post(this.current());
    this.trying = this.deps
      .tryIt((s) => {
        this.tried = { ...s, ...(this.tried.voiceHeard ? { voiceHeard: this.tried.voiceHeard } : {}) };
        this.deps.post(this.current());
      })
      .catch((err: unknown): TryState => ({ status: 'failed', steps: [], error: String(err instanceof Error ? err.message : err) }))
      .then((s) => {
        this.tried = { ...s, ...(this.tried.voiceHeard ? { voiceHeard: this.tried.voiceHeard } : {}) };
        this.trying = undefined;
        this.deps.post(this.current());
        return s;
      });
    return this.trying;
  }
}
