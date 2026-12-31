import * as vscode from 'vscode';
import {
  CLI_ACCOUNTS,
  KEY_SETUPS,
  activeMethod,
  isVendor,
  modelChoices,
  PLAIN_SETTINGS,
  parseAccountsMessage,
  shownAgents,
  unavailableOn,
  signInMethodsFor,
  type AccountCard,
  type AccountsMessage,
  type AccountsView,
  type KeyView,
  type PageAction,
  type PlainSetting,
  type PlainSettings,
  type RuleFile,
  type RulesView,
  type SettingsPlace,
  type SettingsSection,
  type VendorKey,
} from '../shared/accounts';
import type { HistoryView } from '../shared/actionHistory';
import { talkShortcut, type MayaState } from '../shared/maya';
import type { Remembered } from '../shared/permissions';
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
import { spendLimitOf } from '../shared/spendLimit';
import { DEFAULT_SEARCH_URL, researchSettingsOf, searchUrlProblem, type ResearchChange, type ResearchView } from '../shared/research';

export const ACCOUNTS_PANEL = 'friedliver.accountsPanel';
/** The tab's name: not just "Settings", which is the editor's own. */
const TITLE = 'FriedLiver Settings';

type HostToPage =
  | { type: 'accounts'; view: AccountsView }
  /** The side bar shows the sections: the page keeps to its column. */
  | { type: 'nav'; beside: boolean }
  | { type: 'agentSaved'; ok: true; id: string }
  | { type: 'agentSaved'; ok: false; errors: DraftErrors }
  | { type: 'agentTest'; result: AgentTestResult }
  | { type: 'rules'; view: RulesView }
  | { type: 'permissions'; rules: Remembered[] }
  | { type: 'history'; view: HistoryView };

/** What the page needs for custom agents: the host's list (with commands), their secrets, and the client's version. */
export interface CustomAgentsHost {
  configs(): CustomAgentConfig[];
  secrets: CustomSecrets;
  clientVersion: string;
}

/** What the sections beside Agents show and do (extension.ts). */
export interface SettingsHost {
  maya(): MayaState;
  permissions: { list(): Remembered[]; revoke(id: string): void; revokeAll(): void };
  history: { history: { view(): Promise<HistoryView> }; undo(): Promise<void>; clear(): Promise<void> };
  rules(): Promise<RulesView>;
  openRules(file: RuleFile): Promise<void>;
  savePersonalRules(text: string): Promise<void>;
}

/** The page's buttons: the commands they run, fixed here. */
const ACTIONS: Record<PageAction, string> = {
  tasks: 'friedliver.openTasks',
  theme: 'workbench.action.selectTheme',
  phone: 'friedliver.remote.open',
  updates: 'friedliver.checkForUpdates',
  feedback: 'friedliver.sendFeedback',
  openMaya: 'friedliver.maya.open',
  spendLimit: 'friedliver.system.handsFreeSpendLimit',
};
/** While History shows: pictures leave the temp store by themselves, so it is read again and "picture deleted" shows. */
const HISTORY_MS = 30_000;

/**
 * Settings (FriedLiver: Agents & Accounts): one section at a time; Agents has a row per agent, and its own page with its sign-in, its keys, its CLI's
 * own login and the model and effort its new chats start with. Shows what is
 * already known (accounts.ts); only the user's Check, Refresh, sign-in or
 * sign-out starts an agent. Messages from the page are checked
 * (parseAccountsMessage) and never carry a secret either way.
 */
export class AccountsPage implements vscode.Disposable {
  private panel?: vscode.WebviewPanel;
  private ready = false;
  private place?: SettingsPlace & { n: number };
  /** The section on screen, as the page said. */
  private shown?: SettingsSection;
  /** The side bar's list, which shows this page's sections while the page is on screen (extension.ts). */
  navigator?: { visible(): boolean; show(at?: SettingsSection): void };
  private timer?: ReturnType<typeof setInterval>;
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly accounts: Accounts,
    private readonly core: () => AgentCore,
    private readonly showDemo: () => boolean,
    private readonly log: (line: string) => void,
    private readonly custom?: CustomAgentsHost,
    private readonly settings?: SettingsHost,
  ) {
    this.disposables.push(
      accounts.onDidUpdate(() => this.refresh()),
      vscode.workspace.onDidChangeConfiguration((e) => ['friedliver', 'workbench.colorTheme'].some((k) => e.affectsConfiguration(k)) && this.refresh()),
    );
  }

  /** Opens the page, or brings it forward, on a section, or on the agent's own page. */
  show(at?: SettingsSection | { agent: AgentKey } | { form: true }): void {
    // Date.now(): a page the editor restored may remember a place from before the window was reloaded.
    if (at) this.place = { ...(typeof at === 'string' ? { section: at } : { section: 'agents', ...at }), n: Math.max(Date.now(), (this.place?.n ?? 0) + 1) };
    if (this.panel) {
      this.panel.reveal();
      this.refresh();
      return;
    }
    this.adopt(vscode.window.createWebviewPanel(ACCOUNTS_PANEL, TITLE, vscode.ViewColumn.Active, { retainContextWhenHidden: false }));
  }

  /** A panel the editor restored after a reload, or one just made. */
  adopt(panel: vscode.WebviewPanel): void {
    this.panel = panel;
    this.ready = false;
    panel.iconPath = vscode.Uri.joinPath(this.extensionUri, 'media', 'agents.svg');
    panel.webview.options = webviewOptions(this.extensionUri);
    panel.webview.html = webviewHtml(panel.webview, this.extensionUri, 'accounts', TITLE);
    const sub = panel.webview.onDidReceiveMessage((raw: unknown) => {
      const m = parseAccountsMessage(raw, shownAgents(this.showDemo()));
      if (!m) {
        this.log('Ignored a malformed message from the settings page.');
        return;
      }
      void this.handle(m).catch((err: unknown) => void vscode.window.showErrorMessage(plainText(messageOf(err))));
    });
    panel.onDidChangeViewState(() => this.syncNav());
    panel.onDidDispose(() => {
      sub.dispose();
      if (this.panel !== panel) return;
      this.panel = undefined;
      this.syncNav();
      clearInterval(this.timer);
      this.timer = undefined;
    });
    this.timer ??= setInterval(() => this.shown === 'history' && this.panel?.visible && void this.refreshShown(), HISTORY_MS);
  }

  /** The sections in the side bar while this page and that list both show; in the page itself otherwise. */
  syncNav(): void {
    const on = !!this.panel?.visible && !!this.navigator?.visible();
    if (this.panel && this.ready) this.post({ type: 'nav', beside: on });
    this.navigator?.show(on ? (this.shown ?? this.place?.section ?? 'agents') : undefined);
  }

  close(): void {
    this.panel?.dispose();
  }

  /** Draws the page again: a record, a key, a default or a setting changed. */
  refresh(): void {
    if (this.panel && this.ready) this.post({ type: 'accounts', view: this.view() });
  }

  /** What Rules and History read (files, pictures): sent only while that section shows. */
  async refreshShown(): Promise<void> {
    if (!this.panel || !this.ready || !this.settings) return;
    if (this.shown === 'history') this.post({ type: 'history', view: await this.settings.history.history.view() });
    if (this.shown === 'rules') {
      this.post({ type: 'permissions', rules: this.settings.permissions.list() });
      this.post({ type: 'rules', view: await this.settings.rules() });
    }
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
    return {
      cards,
      links,
      system: this.systemView(),
      research: this.researchView(),
      plain: this.plainView(),
      theme: vscode.workspace.getConfiguration('workbench').get<string>('colorTheme', ''),
      ...(this.settings ? { maya: this.mayaView(this.settings.maya()) } : {}),
      ...(this.custom ? { version: this.custom.clientVersion } : {}),
      ...(this.place ? { place: this.place } : {}),
      ...(custom.length ? { custom: [...custom] } : {}),
    };
  }

  /** The user's own values, or the defaults: never a workspace's. */
  private plainView(): PlainSettings {
    const config = vscode.workspace.getConfiguration('friedliver');
    const of = (key: PlainSetting) => {
      const i = config.inspect<unknown>(key);
      const value = userSetting(i).value;
      return [key, PLAIN_SETTINGS[key](value) ? value : i?.defaultValue];
    };
    return Object.fromEntries((Object.keys(PLAIN_SETTINGS) as PlainSetting[]).map(of)) as unknown as PlainSettings;
  }

  private mayaView(state: MayaState): AccountsView['maya'] {
    const spend = spendLimitOf(vscode.workspace.getConfiguration('friedliver.system').inspect<unknown>('handsFreeSpend')?.globalValue);
    return { state, shortcut: talkShortcut(process.platform), ...(spend ? { spend: `${spend.currency} ${spend.perPurchase} a purchase, ${spend.currency} ${spend.perDay} a day` } : {}) };
  }

  /** One plain setting in the user's own settings; new chats on Full auto need its one yes, as everywhere else. */
  private async setPlain(key: PlainSetting, value: unknown): Promise<void> {
    if (key === 'approvals.default' && value === 'full' && (await vscode.commands.executeCommand('friedliver.system.confirmFullAuto')) !== true) return this.refresh();
    await vscode.workspace.getConfiguration('friedliver').update(key, value, vscode.ConfigurationTarget.Global);
  }

  private async revokeAll(): Promise<void> {
    const n = this.settings?.permissions.list().length;
    if (!n) return;
    const ok = await vscode.window.showWarningMessage(
      `Revoke all ${n} remembered permission${n === 1 ? '' : 's'}?`,
      { modal: true, detail: 'Agents ask again before using these websites, folders, commands and tools.' },
      'Revoke all',
    );
    if (ok === 'Revoke all') this.settings!.permissions.revokeAll();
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
      // The same words and the same one yes as everywhere else (extension.ts confirmFullAutoWords).
      if ((await vscode.commands.executeCommand('friedliver.system.confirmFullAuto')) !== true) return this.refresh();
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
  private async setAppControl(mode: UiMode): Promise<void> {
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
  private async setWhileIWork(mode: WorkMode): Promise<void> {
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

  /**
   * What the person asked of a setting by voice or in Maya's box (shared/ownSettings.ts), done as the page's own
   * control does it, its question included. False where the page would refuse it, or it did not come to stand.
   */
  async apply(asked: AccountsMessage): Promise<boolean> {
    const m = parseAccountsMessage(asked, shownAgents(this.showDemo()));
    if (!m) return false;
    await this.handle(m);
    const v = this.view();
    if (m.type === 'setPlain') return v.plain?.[m.key] === m.value;
    if (m.type === 'setLinks') return v.links === m.mode;
    if (m.type === 'setDoitOnlyListed') return !!v.system?.doitOnlyListedSites === m.value;
    if (m.type === 'setSystem') {
      const s = v.system;
      return !!s && (m.key === 'enabled' || m.key === 'fullAutoAllowed' || m.key === 'handsFree' ? !!s[m.key] : s.tools[m.key]) === m.value;
    }
    return true;
  }

  private async handle(m: AccountsMessage): Promise<void> {
    switch (m.type) {
      case 'ready':
        this.ready = true;
        this.shown = undefined;
        this.syncNav();
        this.refresh();
        return;
      case 'section':
        this.shown = m.section;
        this.syncNav();
        return this.refreshShown();
      case 'setPlain':
        return this.setPlain(m.key, m.value);
      case 'run':
        await vscode.commands.executeCommand(ACTIONS[m.what]);
        return;
      case 'openRules':
        await this.settings?.openRules(m.file);
        return this.refreshShown();
      case 'savePersonalRules':
        await this.settings?.savePersonalRules(m.text);
        return;
      case 'revokePermission':
        this.settings?.permissions.revoke(m.id);
        return;
      case 'revokeAllPermissions':
        return this.revokeAll();
      case 'undoAction':
        await this.settings?.history.undo();
        return this.refreshShown();
      case 'clearHistory':
        await this.settings?.history.clear();
        return this.refreshShown();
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
    clearInterval(this.timer);
    this.panel?.dispose();
    for (const d of this.disposables) d.dispose();
  }
}

/** A stored object setting, or {} for anything else. */
export function userSettingObject(v: unknown): Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}
