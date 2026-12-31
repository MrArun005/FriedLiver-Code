// The settings page's plain sections (accounts.tsx): your computer, Maya and General, and the parts every section is
// made of: a row with one control at its end, a quiet select, and "More" for what is rarely changed.
import { Fragment, type ReactNode } from 'react';
import type { AccountsView, PageAction, PlainSetting, PlainSettings } from '../shared/accounts';
import { RESEARCH_MODES, RESEARCH_WORDS, type ResearchView } from '../shared/research';
import { fullAutoMeans } from '../shared/session';
import { computerWord } from '../shared/setup';
import { NEVER_ALWAYS, SYSTEM_TOOLS, SYSTEM_WORDS, unsupportedOn, type SystemSettingsView, type SystemTool } from '../shared/system';
import { Popover, send } from './common';
import { Button, Icon, MenuItem, selectTrigger, Toggle } from './ui';

export const COMPUTER = computerWord(document.body.dataset.platform);
const run = (what: PageAction) => send({ type: 'run', what });
const setPlain = <K extends PlainSetting>(key: K, value: PlainSettings[K]) => send({ type: 'setPlain', key, value } as Parameters<typeof send>[0]);

export function SetRow({ label, desc, children, ...rest }: { label: ReactNode; desc?: ReactNode; children?: ReactNode; [data: `data-${string}`]: string | undefined }) {
  return (
    <div className="set-row" {...rest}>
      <div className="set-row__text">
        <div>{label}</div>
        {desc && <div className="set-row__desc">{desc}</div>}
      </div>
      {children}
    </div>
  );
}

function SwitchRow({ label, desc, on, disabled, onChange }: { label: string; desc?: ReactNode; on: boolean; disabled?: boolean; onChange(on: boolean): void }) {
  return (
    <SetRow label={label} desc={desc}>
      <Toggle checked={on} label={label} disabled={disabled} onChange={onChange} />
    </SetRow>
  );
}

/** One of several, as a quiet word with a chevron that opens our menu. */
export function Pick<T extends string>({ label, value, options, align = 'end', disabled, onPick }: { label: string; value: T; options: { value: T; label: string; desc?: string; group?: string }[]; align?: 'start' | 'end'; disabled?: boolean; onPick(v: T): void }) {
  const name = options.find((o) => o.value === value)?.label ?? value;
  return (
    <Popover label={label} title={`${label}: ${name}`} align={align} disabled={disabled} buttonClass="fl-select fl-select--quiet" trigger={selectTrigger(name)}>
      {(close) =>
        options.map((o, i) => (
          <Fragment key={o.value}>
            {o.group && o.group !== options[i - 1]?.group && (
              <div className="fl-menu__title" aria-hidden="true">
                {o.group}
              </div>
            )}
            <MenuItem
              label={o.label}
              title={o.desc}
              checked={o.value === value}
              value={o.value}
              onSelect={() => {
                close();
                if (o.value !== value) onPick(o.value);
              }}
            />
          </Fragment>
        ))
      }
    </Popover>
  );
}

/** What is rarely changed, folded away. */
export function More({ label = 'More', children }: { label?: string; children: ReactNode }) {
  return (
    <details className="set-more">
      <summary>
        <Icon name="chevron" size={14} /> {label}
      </summary>
      {children}
    </details>
  );
}

// ---- Your computer: what agents do outside the editor (friedliver.system.*, friedliver.research.*) ----

/** What people ask about, a switch each over the actions it stands for; every action alone is under More. */
const ALLOWED: { label: string; tools: SystemTool[] }[] = [
  { label: 'Open apps, files and links', tools: ['system_open'] },
  { label: 'Read and change the clipboard', tools: ['system_clipboard_read', 'system_clipboard_write'] },
  { label: 'Look at the screen', tools: ['system_ui_read', 'system_screenshot_window', 'system_screen'] },
  { label: 'Move, copy and rename files', tools: ['system_files'] },
];

export function ComputerSection({ s, r, spend }: { s: SystemSettingsView; r?: ResearchView; spend?: string }) {
  const on = s.supported && s.enabled;
  const missing = new Set(unsupportedOn(s.platform));
  const tool = (t: SystemTool) => (
    <SwitchRow
      key={t}
      label={SYSTEM_WORDS[t]}
      desc={missing.has(t) ? (s.platform === 'other' ? undefined : 'On the Mac only') : NEVER_ALWAYS.has(t) ? 'Asks every time' : undefined}
      on={on && s.tools[t]}
      disabled={!on || missing.has(t)}
      onChange={(value) => send({ type: 'setSystem', key: t, value })}
    />
  );
  return (
    <>
      <h1>Your {COMPUTER}</h1>
      <p className="set-lead">What agents can do outside the editor.</p>
      {!s.supported && (
        <p className="set-note" data-unsupported="">
          {document.body.dataset.platform === 'linux'
            ? 'Not on here yet. Agents use other apps on Linux once FriedLiver’s Linux helper is installed (native/linux/install.sh) and a desktop session is found. Clicks, keys and pictures need an X11 session; under Wayland only reading and pressing controls work.'
            : 'Not available here.'}
        </p>
      )}
      <SwitchRow label="Use my apps" desc="Click, type and read in other apps" on={on} disabled={!s.supported} onChange={(value) => send({ type: 'setSystem', key: 'enabled', value })} />
      <SwitchRow
        label="Work in the background"
        desc={s.whileIWork === 'pause' ? 'Off: it works in front of you. Your mouse or keyboard pauses it at once' : 'Your screen, pointer and focus stay yours'}
        on={on && s.whileIWork !== 'pause'}
        disabled={!on}
        onChange={(background) => send({ type: 'setWhileIWork', mode: background ? 'background' : 'pause' })}
      />
      <h2>Always asks</h2>
      <SetRow label="Paying" desc={spend && s.handsFree ? `Every payment over your spending limit, ${spend}` : 'Every payment, every time'}>
        <span className="set-value">Always</span>
      </SetRow>
      <h2>Allowed</h2>
      {ALLOWED.map(({ label, tools }) => {
        const here = tools.filter((t) => !missing.has(t));
        return <SwitchRow key={label} label={label} on={on && here.length > 0 && here.every((t) => s.tools[t])} disabled={!on || !here.length} onChange={(value) => here.forEach((key) => send({ type: 'setSystem', key, value }))} />;
      })}
      <More>
        <SetRow label="How much it does alone in your apps" desc={s.appControl === 'doit' ? 'Finishes the task. Stops for money, for anything that can’t be taken back, and for passwords' : 'Asks before each app, and before anything that sends, deletes or pays'}>
          <Pick
            label="App control"
            value={s.appControl}
            disabled={!on}
            onPick={(mode) => send({ type: 'setAppControl', mode })}
            options={[
              { value: 'doit', label: 'Do it' },
              { value: 'careful', label: 'Careful' },
            ]}
          />
        </SetRow>
        <SetRow label="Permissions" desc={`What this ${COMPUTER === 'computer' ? 'computer' : COMPUTER} lets FriedLiver do`}>
          <Button variant="quiet" onClick={() => send({ type: 'systemSetup' })}>
            Check
          </Button>
        </SetRow>
        <h2>Each action</h2>
        {SYSTEM_TOOLS.map(tool)}
        <h2>Checks</h2>
        <SetRow
          label="Second check"
          desc={
            s.secondCheck === 'rules+model'
              ? 'The rules, then a small model when one is set up: it can only add a stop. None is set up in this version, so the rules decide'
              : 'Before it sends, pays, deletes or changes a permission: anything you didn’t ask for, or someone you didn’t name, asks first'
          }
        >
          <Pick
            label="Second check"
            value={s.secondCheck}
            disabled={!on}
            onPick={(mode) => send({ type: 'setSecondCheck', mode })}
            options={[
              { value: 'rules', label: 'Rules' },
              { value: 'rules+model', label: 'Rules, then a model' },
            ]}
          />
        </SetRow>
        <SwitchRow
          label="Chats in Full auto may use your computer without asking"
          desc={<>Off: they still ask before they open, read or use anything outside the project. On, once you have confirmed it: {fullAutoMeans(true)}</>}
          on={on && s.fullAutoAllowed}
          disabled={!on}
          onChange={(value) => send({ type: 'setSystem', key: 'fullAutoAllowed', value })}
        />
        <SwitchRow
          label="Only on sites I allow"
          desc={
            s.doitOnlyListedSites
              ? 'In Do it, a vaguely named button on a web page (“Continue”) goes ahead only on these sites; elsewhere it asks'
              : 'Off: in Do it, a vaguely named button on any web page goes ahead, unless the page around it is about money or deleting'
          }
          on={on && !!s.doitOnlyListedSites}
          disabled={!on}
          onChange={(value) => send({ type: 'setDoitOnlyListed', value })}
        />
        {s.doitOnlyListedSites && (
          <div className="set-list" data-doit-sites="">
            {(s.doitSites ?? []).map((site) => (
              <SetRow key={site} label={site}>
                <Button variant="quiet" title={`Take ${site} off the list`} onClick={() => send({ type: 'removeDoitSite', site })}>
                  Remove
                </Button>
              </SetRow>
            ))}
            {!(s.doitSites ?? []).length && <p className="set-note">No sites yet: it asks on every site.</p>}
            <Button variant="quiet" icon="plus" onClick={() => send({ type: 'addDoitSite' })}>
              Add a site
            </Button>
          </div>
        )}
        {r && <Research r={r} />}
      </More>
    </>
  );
}

/** How chats look things up when asked how to do something, or when stuck (shared/research.ts). */
function Research({ r }: { r: ResearchView }) {
  const off = r.mode === 'off';
  let host = r.searchUrl;
  try {
    host = new URL(r.searchUrl.split('%s').join('x')).host;
  } catch {
    // Shown as it is.
  }
  return (
    <>
      <h2>Looking things up</h2>
      <SetRow label="When it needs to find out how" desc={RESEARCH_WORDS[r.mode].hint}>
        <Pick label="Research" value={r.mode} onPick={(value) => send({ type: 'setResearch', change: { key: 'mode', value } })} options={RESEARCH_MODES.map((m) => ({ value: m, label: RESEARCH_WORDS[m].label }))} />
      </SetRow>
      <SwitchRow
        label="Typed chats too"
        desc={`Off: only chats you start by voice; typed chats use the agent’s own tools.${r.typedChats && r.mode === 'onScreen' && !r.appControl ? ' “Use my apps” is off, so typed chats still use their own tools and say so.' : ''}`}
        on={r.typedChats}
        onChange={(value) => send({ type: 'setResearch', change: { key: 'typedChats', value } })}
      />
      <SwitchRow label="Official docs first" desc="The maker’s own pages before a web search" on={r.preferOfficialDocs} disabled={off} onChange={(value) => send({ type: 'setResearch', change: { key: 'preferOfficialDocs', value } })} />
      <SetRow label="Pages per question">
        <Pick
          label="Pages per question"
          value={String(r.maxPages)}
          disabled={off}
          onPick={(value) => send({ type: 'setResearch', change: { key: 'maxPages', value: Number(value) } })}
          options={[...new Set(['1', '2', '3', '5', String(r.maxPages)])].map((n) => ({ value: n, label: n }))}
        />
      </SetRow>
      <SetRow label="Search page" desc={r.searchUrlProblem ? `${host}. Yours was not used: ${r.searchUrlProblem}` : host}>
        <Button variant="quiet" onClick={() => send({ type: 'editSearchUrl' })}>
          Change
        </Button>
      </SetRow>
    </>
  );
}

// ---- Maya ----

const VOICE_AGENTS: { value: PlainSettings['voice.agent']; label: string }[] = [
  { value: 'auto', label: 'The last one I used' },
  { value: 'claude', label: 'Claude' },
  { value: 'codex', label: 'Codex' },
  { value: 'gemini', label: 'Gemini' },
  { value: 'antigravity', label: 'Antigravity' },
];

export function MayaSection({ view }: { view: AccountsView }) {
  const { maya, plain, system } = view;
  if (!maya || !plain) return null;
  const canAct = !!system?.supported && system.enabled;
  return (
    <>
      <h1>Maya</h1>
      {maya.state !== 'running' && (
        <SetRow label="Maya" desc={maya.state === 'installed' ? 'Not running' : 'Not installed'} data-maya={maya.state}>
          <Button onClick={() => run('openMaya')}>{maya.state === 'installed' ? 'Open' : 'Get Maya'}</Button>
        </SetRow>
      )}
      <SwitchRow label="Listen to Maya" desc={`What you say to her starts work here. Heard on this ${COMPUTER} only`} on={plain['voice.companion']} onChange={(v) => setPlain('voice.companion', v)} />
      <SetRow label="Who does what you say">
        <Pick label="Who does what you say" value={plain['voice.agent']} onPick={(v) => setPlain('voice.agent', v)} options={VOICE_AGENTS.filter((a) => a.value !== 'antigravity' || COMPUTER === 'Mac' || plain['voice.agent'] === 'antigravity')} />
      </SetRow>
      <SetRow label="Shortcut" desc="Hold to talk">
        <span className="set-value">{maya.shortcut}</span>
      </SetRow>
      <SetRow label="Voice and look" desc="Her voice, notes in calls and saved passwords are in her own menu">
        <Button variant="quiet" onClick={() => run('openMaya')}>
          Open
        </Button>
      </SetRow>
      <h2>Hands-free</h2>
      <SwitchRow
        label="Say it, it is done"
        desc="She does it without asking first. Paying, deleting and passwords still ask"
        on={canAct && !!system?.handsFree}
        disabled={!canAct}
        onChange={(value) => send({ type: 'setSystem', key: 'handsFree', value })}
      />
      <SetRow label="Spending limit" desc={maya.spend ? `${maya.spend}, for what you asked to buy` : 'None: every payment asks'}>
        <Button variant="quiet" onClick={() => run('spendLimit')}>
          {maya.spend ? 'Change' : 'Set'}
        </Button>
      </SetRow>
      <More>
        <SwitchRow label="Show Maya in the status bar" on={plain['maya.statusBar']} onChange={(v) => setPlain('maya.statusBar', v)} />
      </More>
    </>
  );
}

// ---- General ----

const SIZES = [11, 12, 13, 14, 15, 16, 18];

export function GeneralSection({ view }: { view: AccountsView }) {
  const { plain } = view;
  if (!plain) return null;
  const size = plain['chat.fontSize'];
  return (
    <>
      <h1>General</h1>
      <SetRow label="Look">
        <Button variant="quiet" iconEnd="chevronDown" title="Change" onClick={() => run('theme')}>
          {view.theme}
        </Button>
      </SetRow>
      <SetRow label="Text size">
        <Pick label="Text size" value={String(size)} onPick={(v) => setPlain('chat.fontSize', Number(v))} options={[...new Set([...SIZES, size])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: n === 13 ? 'Normal' : String(n) }))} />
      </SetRow>
      <SetRow label="Open links in">
        <Pick
          label="Open links in"
          value={view.links}
          onPick={(mode) => send({ type: 'setLinks', mode })}
          options={[
            { value: 'builtin', label: 'FriedLiver' },
            { value: 'external', label: 'My browser' },
          ]}
        />
      </SetRow>
      <SwitchRow label="Tell me when a task is done" on={plain['notify.finished']} onChange={(v) => setPlain('notify.finished', v)} />
      <SwitchRow label="Tell me when an agent needs me" on={plain['notify.decisions']} onChange={(v) => setPlain('notify.decisions', v)} />
      <SetRow label="Use from my phone" desc="Scan a code to follow your tasks">
        <Button variant="quiet" onClick={() => run('phone')}>
          Set up
        </Button>
      </SetRow>
      <h2>About</h2>
      <SetRow label="FriedLiver" desc={view.version}>
        <Button variant="quiet" onClick={() => run('updates')}>
          Check for updates
        </Button>
      </SetRow>
      <SetRow label="Something wrong?">
        <Button variant="quiet" onClick={() => run('feedback')}>
          Send feedback
        </Button>
      </SetRow>
    </>
  );
}
