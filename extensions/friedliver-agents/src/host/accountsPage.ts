import * as vscode from 'vscode';
import {
  CLI_ACCOUNTS,
  KEY_SETUPS,
  activeMethod,
  isVendor,
  modelChoices,
  parseAccountsMessage,
  shownAgents,
  unavailableOn,
  signInMethodsFor,
  type AccountCard,
  type AccountsMessage,
  type AccountsView,
  type KeyView,
  type VendorKey,
} from '../shared/accounts';
import { draftToEntry, entryToDraft, splitArgs, validateDraft, type AgentDraft, type AgentTestResult, type DraftErrors } from '../shared/agentForm';
import { agentFace, customAgent, customAgents, type AgentKey } from '../shared/model';
import { testAgentConnection, withEntry, withoutEntry, type CustomAgentConfig, type CustomSecrets } from './customAgents';
import type { UiMode, WorkMode } from '../shared/appControlMode';
import type { SecondCheck } from '../shared/secondCheck';
import { SYSTEM_WORDS, unsupportedOn, type SystemSettingsView, type SystemTool } from '../shared/system';
import type { Accounts } from './accounts';
import { messageOf, type AgentCore } from './core';
import { plainText } from './notify';
import { installCommandFor } from './signin';
import { controlPlatform, systemSettings } from './system';
import { cleanSites, siteHost } from '../shared/doitSites';
import { webviewHtml, webviewOptions } from './webviews';
import { userSetting } from './settings';
import { DEFAULT_SEARCH_URL, researchSettingsOf, searchUrlProblem, type ResearchChange, type ResearchView } from '../shared/research';

export const ACCOUNTS_PANEL = 'friedliver.accountsPanel';

type HostToPage =
  | { type: 'accounts'; view: AccountsView }
  | { type: 'agentSaved'; ok: true; id: string }
  | { type: 'agentSaved'; ok: false; errors: DraftErrors }
  | { type: 'agentTest'; result: AgentTestResult };

/** What the page needs for custom agents: the host's list (with commands), their secrets, and the client's version. */
export interface CustomAgentsHost {
  configs(): CustomAgentConfig[];
  secrets: CustomSecrets;
  clientVersion: string;
}

/**
 * Agents & Accounts: one card per agent with its sign-in, its keys, its CLI's
 * own login and the model and effort its new chats start with. Shows what is
 * already known (accounts.ts); only the user's Check, Refresh, sign-in or
 * sign-out starts an agent. Messages from the page are checked
 * (parseAccountsMessage) and never carry a secret either way.
 */
export class AccountsPage implements vscode.Disposable {
  private panel?: vscode.WebviewPanel;
  private ready = false;
  private focus?: { agent: AgentKey; n: number };
  private form = 0;
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly accounts: Accounts,
    private readonly core: () => AgentCore,
    private readonly showDemo: () => boolean,
    private readonly log: (line: string) => void,
    private readonly custom?: CustomAgentsHost,
  ) {
    this.disposables.push(
      accounts.onDidUpdate(() => this.refresh()),
      vscode.workspace.onDidChangeConfiguration((e) => e.affectsConfiguration('friedliver.links.openIn') && this.refresh()),
      vscode.workspace.onDidChangeConfiguration((e) => e.affectsConfiguration('friedliver.system') && this.refresh()),
      vscode.workspace.onDidChangeConfiguration((e) => e.affectsConfiguration('friedliver.research') && this.refresh()),
    );
  }

  /** Opens the page, or brings it forward, on the agent's card when given. */
  show(agent?: AgentKey): void {
    this.focus = agent ? { agent, n: (this.focus?.n ?? 0) + 1 } : this.focus;
    if (this.panel) {
      this.panel.reveal();
      this.refresh();
      return;
    }
    this.adopt(vscode.window.createWebviewPanel(ACCOUNTS_PANEL, 'Agents & Accounts', vscode.ViewColumn.Active, { retainContextWhenHidden: false }));
  }

  /** Opens the page on the "Add an agent" form (FriedLiver: Add Agent…, "Add an agent…" in the pickers). */
  showForm(): void {
    this.form++;
    this.show();
    this.refresh();
  }

  /** A panel the editor restored after a reload, or one just made. */
  adopt(panel: vscode.WebviewPanel): void {
    this.panel = panel;
    this.ready = false;
    panel.iconPath = vscode.Uri.joinPath(this.extensionUri, 'media', 'agents.svg');
    panel.webview.options = webviewOptions(this.extensionUri);
    panel.webview.html = webviewHtml(panel.webview, this.extensionUri, 'accounts', 'Agents & Accounts');
    const sub = panel.webview.onDidReceiveMessage((raw: unknown) => {
      const m = parseAccountsMessage(raw, shownAgents(this.showDemo()));
      if (!m) {
        this.log('Ignored a malformed message from the Agents & Accounts page.');
        return;
      }
      void this.handle(m).catch((err: unknown) => void vscode.window.showErrorMessage(plainText(messageOf(err))));
    });
    panel.onDidDispose(() => {
      sub.dispose();
      if (this.panel === panel) this.panel = undefined;
    });
  }

  /** Draws the page again: a record, a key, a default or a setting changed. */
  refresh(): void {
    if (this.panel && this.ready) this.post({ type: 'accounts', view: this.view() });
  }

  view(): AccountsView {
    const defaults = this.core().agentDefaults();
    // Every agent, the ones this platform can't run too: their card says so instead of vanishing.
    const cards = shownAgents(this.showDemo(), 'darwin').map((agent): AccountCard => {
      if (unavailableOn(agent, process.platform)) return { agent, name: agentFace(agent).name, signIn: [], keys: [], chosen: {}, unavailable: 'macOS only for now' };
      const record = this.accounts.record(agent);
      const keys = isVendor(agent) ? this.keyViews(agent) : [];
      const envKey = isVendor(agent) && !keys.some((k) => k.active) ? KEY_SETUPS[agent].flatMap((s) => s.fields).find((f) => f.secret && process.env[f.env])?.env : undefined;
      const card: AccountCard = {
        agent,
        name: agentFace(agent).name,
        ...(record ? { record } : {}),
        ...(this.accounts.isChecking(agent) ? { checking: true } : {}),
        ...(this.accounts.busyText(agent) ? { busy: this.accounts.busyText(agent) } : {}),
        ...(installCommandFor(agent) ? { installCommand: installCommandFor(agent)! } : {}),
        signIn: signInMethodsFor(record?.methods),
        keys,
        ...(envKey ? { envKey } : {}),
        ...(isVendor(agent) ? { cli: CLI_ACCOUNTS[agent] } : {}),
        ...(customAgent(agent)?.signIn ? { hint: customAgent(agent)!.signIn } : {}),
        ...this.customDraft(agent),
        ...modelChoices(defaults[agent]),
      };
      const active = activeMethod(card);
      return active ? { ...card, active } : card;
    });
    const links = vscode.workspace.getConfiguration('friedliver.links').get('openIn') === 'external' ? 'external' : 'builtin';
    const custom = customAgents();
    return { cards, links, system: this.systemView(), research: this.researchView(), ...(this.focus ? { focus: this.focus } : {}), ...(custom.length ? { custom: [...custom] } : {}), ...(this.form ? { form: this.form } : {}) };
  }

  /** A custom agent's settings for the form's Edit; its secret variables by name only. */
  private customDraft(agent: AgentKey): { custom?: AgentDraft } {
    const c = this.custom?.configs().find((x) => x.key === agent);
    return c ? { custom: entryToDraft(c, this.custom!.secrets.names(c.id)) } : {};
  }

  private systemView(): SystemSettingsView {
    const platform = controlPlatform() ?? 'other';
    const settings = systemSettings((key) => vscode.workspace.getConfiguration('friedliver.system').inspect<unknown>(key));
    const off = new Set(unsupportedOn(platform));
    const tools = Object.fromEntries(Object.entries(settings.tools).map(([t, on]) => [t, on && !off.has(t as SystemTool)])) as Record<SystemTool, boolean>;
    return { supported: platform !== 'other', platform, enabled: settings.enabled, fullAutoAllowed: settings.fullAutoAllowed, handsFree: settings.handsFree, appControl: settings.appControl, whileIWork: settings.whileIWork, secondCheck: settings.secondCheck, tools, doitOnlyListedSites: settings.doitOnlyListedSites, doitSites: settings.doitSites };
  }

  /** "Research": friedliver.research from the user's own settings (a workspace's are not read), and whether app control is on. */
  private researchView(): ResearchView {
    const config = vscode.workspace.getConfiguration('friedliver.research');
    const s = researchSettingsOf((key) => userSetting(config.inspect<unknown>(key)).value);
    const platform = controlPlatform();
    const appControl = platform !== null && systemSettings((key) => vscode.workspace.getConfiguration('friedliver.system').inspect<unknown>(key)).enabled;
    return { ...s, appControl };
  }

  /** One research setting in the user's own settings. */
  private async setResearch(change: ResearchChange): Promise<void> {
    await vscode.workspace.getConfiguration('friedliver.research').update(change.key, change.value, vscode.ConfigurationTarget.Global);
    this.log(`Research: ${change.key} set to ${String(change.value)}.`);
  }

  /** friedliver.research.searchUrl: asked for here, checked before it is kept (searchUrlProblem). Empty puts the default back. */
  private async editSearchUrl(): Promise<void> {
    const config = vscode.workspace.getConfiguration('friedliver.research');
    const now = this.researchView().searchUrl;
    const url = await vscode.window.showInputBox({
      title: 'Search page for research',
      prompt: `An https address with %s where the search words go. Leave it empty for the default, ${DEFAULT_SEARCH_URL}.`,
      value: now,
      validateInput: (v) => (v.trim() ? searchUrlProblem(v) : undefined),
    });
    if (url === undefined) return;
    await config.update('searchUrl', url.trim() ? url.trim() : undefined, vscode.ConfigurationTarget.Global);
    this.log(`Research: search page set to ${url.trim() || DEFAULT_SEARCH_URL}.`);
  }

  /** friedliver.system.doitOnlyListedSites in the user's own settings; turning it off (Do it on every site again) asks first. */
  private async setDoitOnlyListed(value: boolean): Promise<void> {
    const config = vscode.workspace.getConfiguration('friedliver.system');
    if (!value && config.inspect<unknown>('doitOnlyListedSites')?.globalValue === true) {
      const ok = await vscode.window.showWarningMessage(
        'Let Do it press vaguely named buttons on every website again?',
        { modal: true, detail: 'A button like “Continue” goes ahead on any site, unless the page around it is about money or deleting. Money, deleting and passwords still stop everywhere.' },
        'Every site',
      );
      if (ok !== 'Every site') return this.refresh();
    }
    await config.update('doitOnlyListedSites', value, vscode.ConfigurationTarget.Global);
    this.log(`Mac & Windows control: Do it on web pages ${value ? 'only on the sites you allow' : 'on every site'}.`);
  }

  /** Adds a site to friedliver.system.doitSites (asked for here, checked), or takes one off. */
  private async editDoitSites(remove?: string): Promise<void> {
    const config = vscode.workspace.getConfiguration('friedliver.system');
    const now = cleanSites(config.inspect<unknown>('doitSites')?.globalValue);
    let next: string[];
    if (remove !== undefined) next = now.filter((s) => s !== remove);
    else {
      const typed = await vscode.window.showInputBox({
        title: 'A site Do it may press buttons on',
        prompt: 'Its address, like mail.google.com or example.com (subdomains count too)',
        validateInput: (v) => (siteHost(v) ? undefined : 'An address like example.com'),
      });
      const host = typed && siteHost(typed);
      if (!host) return;
      next = cleanSites([...now, host]);
    }
    await config.update('doitSites', next, vscode.ConfigurationTarget.Global);
    this.log(`Mac & Windows control: Do it's sites are now ${next.join(', ') || 'none'}.`);
  }

  /** Writes the user's own settings (never the workspace's); letting Full auto cover these asks first. */
  private async setSystem(key: 'enabled' | 'fullAutoAllowed' | 'handsFree' | SystemTool, value: boolean): Promise<void> {
    const config = vscode.workspace.getConfiguration('friedliver.system');
    // Hands-free: its own commands, so turning it on is the same one Allow (HANDS_FREE_CONFIRM) wherever it is asked.
    if (key === 'handsFree') {
      await vscode.commands.executeCommand(value ? 'friedliver.system.handsFreeOn' : 'friedliver.system.handsFreeOff');
      return this.refresh();
    }
    if (key === 'fullAutoAllowed' && value) {
      const ok = await vscode.window.showWarningMessage(
        'Let Full auto chats act on your computer without asking?',
        {
          modal: true,
          detail:
            'Agents in chats on Full auto will open apps, files and links, bring apps to the front, copy to the clipboard, show notifications, change the volume and run Shortcuts without asking. Reading the clipboard, window screenshots and terminal-like apps still ask every time. Every action is logged in "FriedLiver: System Actions".',
        },
        'Allow on Full auto',
      );
      if (ok !== 'Allow on Full auto') return this.refresh();
    }
    if (key === 'enabled' || key === 'fullAutoAllowed') {
      await config.update(key, value, vscode.ConfigurationTarget.Global);
      return;
    }
    const tools = { ...(userSettingObject(config.inspect<unknown>('tools')?.globalValue)), [key]: value };
    await config.update('tools', tools, vscode.ConfigurationTarget.Global);
    this.log(`Mac & Windows control: ${SYSTEM_WORDS[key]} turned ${value ? 'on' : 'off'}.`);
  }

  /** friedliver.system.appControl in the user's own settings; "Do it" asks first, as Full auto does. */
  async setAppControl(mode: UiMode): Promise<void> {
    if (mode === 'doit') {
      const ok = await vscode.window.showWarningMessage(
        'Let agents finish tasks in your apps without asking at each step?',
        {
          modal: true,
          detail:
            'With "Do it", agents use the apps you turned on without asking per app, and send messages, posts and forms you asked for without asking first. They still stop and ask before anything that spends money, anything that deletes, overwrites, signs out, installs or grants access, and in apps that hold secrets or run commands. They never type passwords. Every action is logged in "FriedLiver: System Actions".',
        },
        'Turn on Do it',
      );
      if (ok !== 'Turn on Do it') return this.refresh();
    }
    await vscode.workspace.getConfiguration('friedliver.system').update('appControl', mode, vscode.ConfigurationTarget.Global);
    this.log(`Mac & Windows control: app control set to ${mode === 'doit' ? 'Do it' : 'Careful'}.`);
  }

  /** friedliver.system.whileIWork in the user's own settings; going back to the background from "pause" asks first. */
  async setWhileIWork(mode: WorkMode): Promise<void> {
    const config = vscode.workspace.getConfiguration('friedliver.system');
    if (mode === 'background' && config.inspect<unknown>('whileIWork')?.globalValue === 'pause') {
      const ok = await vscode.window.showWarningMessage(
        'Let agents keep working in your apps while you use the computer?',
        {
          modal: true,
          detail:
            'In the background, your mouse and keys no longer pause agents, and Esc twice no longer stops them: use FriedLiver: Stop Controlling Apps instead. Agents act without taking the screen; a step that needs it still asks first.',
        },
        'Work in the background',
      );
      if (ok !== 'Work in the background') return this.refresh();
    }
    await config.update('whileIWork', mode, vscode.ConfigurationTarget.Global);
    this.log(`Mac & Windows control: while you work, ${mode === 'pause' ? 'your mouse and keys pause agents' : 'agents work in the background'}.`);
  }

  /** friedliver.system.secondCheck in the user's own settings; dropping the model check asks first. */
  private async setSecondCheck(mode: SecondCheck): Promise<void> {
    const config = vscode.workspace.getConfiguration('friedliver.system');
    if (mode === 'rules' && config.inspect<unknown>('secondCheck')?.globalValue === 'rules+model') {
      const ok = await vscode.window.showWarningMessage(
        'Check steps by the rules alone?',
        { modal: true, detail: 'A small model will no longer look at sends, payments, deletes and permission changes after the rules. The rules still ask before anything you did not ask for.' },
        'Rules only',
      );
      if (ok !== 'Rules only') return this.refresh();
    }
    await config.update('secondCheck', mode, vscode.ConfigurationTarget.Global);
    this.log(`Mac & Windows control: second check set to ${mode === 'rules+model' ? 'rules, then a model' : 'rules'}.`);
  }

  private keyViews(agent: VendorKey): KeyView[] {
    const saved = this.accounts.savedSetup(agent);
    return KEY_SETUPS[agent].map((setup) => {
      const mine = saved?.setup === setup.id ? saved : undefined;
      return {
        id: setup.id,
        name: setup.name,
        description: setup.description,
        fields: setup.fields.map((f) => ({
          env: f.env,
          label: f.label,
          secret: f.secret,
          set: !!mine?.set[f.env],
          ...(mine?.plain[f.env] ? { value: mine.plain[f.env] } : {}),
        })),
        active: !!mine,
      };
    });
  }

  private async handle(m: AccountsMessage): Promise<void> {
    switch (m.type) {
      case 'ready':
        this.ready = true;
        this.refresh();
        return;
      case 'setLinks':
        await vscode.workspace.getConfiguration('friedliver.links').update('openIn', m.mode, vscode.ConfigurationTarget.Global);
        return;
      case 'setSystem':
        await this.setSystem(m.key, m.value);
        return;
      case 'setDoitOnlyListed':
        await this.setDoitOnlyListed(m.value);
        return;
      case 'addDoitSite':
        await this.editDoitSites();
        return;
      case 'removeDoitSite':
        await this.editDoitSites(m.site);
        return;
      case 'setWhileIWork':
        await this.setWhileIWork(m.mode);
        return;
      case 'setResearch':
        await this.setResearch(m.change);
        return;
      case 'editSearchUrl':
        await this.editSearchUrl();
        return;
      case 'setSecondCheck':
        await this.setSecondCheck(m.mode);
        return;
      case 'setAppControl':
        await this.setAppControl(m.mode);
        return;
      case 'systemLog':
        await vscode.commands.executeCommand('friedliver.system.showLog');
        return;
      case 'systemSetup':
        await vscode.commands.executeCommand('friedliver.system.setup');
        return;
      case 'systemHistory':
        await vscode.commands.executeCommand('friedliver.system.history');
        return;
      case 'maya':
        await vscode.commands.executeCommand('friedliver.maya.menu');
        return;
      case 'check':
        await this.accounts.check(m.agent);
        return;
      case 'signIn':
        // Only a method the agent itself offered when it was last checked.
        if (!this.accounts.offers(m.agent, m.methodId)) {
          this.log(`Agents & Accounts: ${m.agent} didn't offer the sign-in method ${m.methodId}.`);
          return;
        }
        await this.accounts.signIn(m.agent, m.methodId);
        return;
      case 'setKey':
        await this.accounts.setKey(m.agent, m.setup);
        return;
      case 'clearKey': {
        const name = agentFace(m.agent).name;
        const ok = await vscode.window.showWarningMessage(`Remove the key FriedLiver keeps for ${name}?`, { modal: true, detail: `${name}'s own CLI login, if any, stays.` }, 'Remove');
        if (ok === 'Remove') await this.accounts.clearKey(m.agent);
        return;
      }
      case 'signOut':
        if (this.accounts.record(m.agent)?.logout) await this.accounts.signOut(m.agent);
        return;
      case 'terminal':
        this.accounts.runInTerminal(m.agent, m.what);
        return;
      case 'copy': {
        const line = this.accounts.cliLine(m.agent, m.what);
        if (line) await vscode.env.clipboard.writeText(line);
        return;
      }
      case 'saveAgent':
        await this.saveAgent(m.draft, m.editing);
        return;
      case 'removeAgent':
        await this.removeAgent(m.agent);
        return;
      case 'testAgent':
        this.post({ type: 'agentTest', result: await this.testAgent(m.draft, m.editing) });
        return;
      case 'setDefault':
        if (!this.core().setDefaultChoice(m.agent, m.key, m.value)) this.log(`Agents & Accounts: ${m.agent} didn't offer ${m.key} ${m.value}.`);
        this.refresh();
        return;
    }
  }

  /**
   * Writes the agent into the user's friedliver.agents.custom (never a workspace's): secrets first, so the
   * agent never starts without them. An agent keeps its id: chats find it by that.
   */
  private async saveAgent(draft: AgentDraft, editing?: string): Promise<void> {
    if (!this.custom) return;
    if (editing && editing !== draft.id) return this.post({ type: 'agentSaved', ok: false, errors: { id: 'An agent keeps its id. Remove it and add a new one to change it.' } });
    const taken = this.custom.configs().map((c) => c.id).filter((id) => id !== editing);
    const errors = validateDraft(draft, taken);
    if (Object.keys(errors).length) return this.post({ type: 'agentSaved', ok: false, errors });
    const { entry, secrets, keep } = draftToEntry(draft);
    const old = editing ? this.custom.secrets.env(editing) : {};
    await this.custom.secrets.set(draft.id, { ...Object.fromEntries(keep.filter((k) => k in old).map((k) => [k, old[k]])), ...secrets });
    const config = vscode.workspace.getConfiguration('friedliver.agents');
    await config.update('custom', withEntry(config.inspect<unknown>('custom')?.globalValue, entry, editing), vscode.ConfigurationTarget.Global);
    this.log(`Agents & Accounts: ${editing ? 'updated' : 'added'} the agent "${draft.id}" in your user settings.`);
    this.post({ type: 'agentSaved', ok: true, id: draft.id });
  }

  private async removeAgent(agent: AgentKey): Promise<void> {
    const c = this.custom?.configs().find((x) => x.key === agent);
    if (!c || !this.custom) return;
    const ok = await vscode.window.showWarningMessage(
      `Remove ${c.name}?`,
      { modal: true, detail: `It goes from your friedliver.agents.custom setting, with any variables FriedLiver keeps for it. Its chats stay; they can't start until you add it again.` },
      'Remove',
    );
    if (ok !== 'Remove') return;
    const config = vscode.workspace.getConfiguration('friedliver.agents');
    await config.update('custom', withoutEntry(config.inspect<unknown>('custom')?.globalValue, c.id), vscode.ConfigurationTarget.Global);
    await this.custom.secrets.remove(c.id);
  }

  /** Test connection: the draft as it would run (with the secrets it keeps), in an empty folder. */
  private async testAgent(draft: AgentDraft, editing?: string): Promise<AgentTestResult> {
    if (!this.custom) return { ok: false, error: 'Not available here.' };
    const { command, args, env } = validateDraft({ ...draft, id: draft.id || 'test' }, []);
    const problem = command ?? args ?? env;
    if (problem) return { ok: false, error: problem };
    const { entry, secrets, keep } = draftToEntry(draft);
    const old = editing ? this.custom.secrets.env(editing) : {};
    const kept = Object.fromEntries(keep.filter((k) => k in old).map((k) => [k, old[k]]));
    const label = draft.name.trim() || draft.command.trim();
    return testAgentConnection(
      { id: `custom:${draft.id || 'test'}`, label, command: draft.command.trim(), args: splitArgs(draft.args) ?? [], env: { ...(entry.env as Record<string, string> | undefined), ...kept, ...secrets }, installCommand: draft.install.trim(), loginHint: '' },
      this.custom.clientVersion,
    );
  }

  private post(message: HostToPage): void {
    void this.panel?.webview.postMessage(message).then(undefined, () => {});
  }

  dispose(): void {
    this.panel?.dispose();
    for (const d of this.disposables) d.dispose();
  }
}

/** A stored object setting, or {} for anything else. */
export function userSettingObject(v: unknown): Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}
