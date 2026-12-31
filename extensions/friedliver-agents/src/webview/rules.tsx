// Settings, Rules (accounts.tsx): what every agent is told before it starts, the project's files they read, and every
// "Always allow" remembered, each with what it covers and who asked for it, to take back.
import { useEffect, useRef, useState } from 'react';
import { PERSONAL_RULES_MAX, type RuleFile, type RulesView } from '../shared/accounts';
import { describeGrant, type Remembered } from '../shared/permissions';
import { COMPUTER, SetRow } from './settings';
import { send } from './common';
import { Button, Textarea } from './ui';

const GROUPS: { title: string; hint: string; kinds: Remembered['grant']['kind'][] }[] = [
  { title: 'Commands', hint: 'Run without asking in this project. Chained or redirected lines still ask.', kinds: ['exact', 'prefix'] },
  { title: 'Websites', hint: 'Opened, clicked and typed on without asking, on exactly this address.', kinds: ['site'] },
  { title: 'Folders', hint: 'Read or changed without asking, here and below, in this project.', kinds: ['folder'] },
  { title: 'Agent tools', hint: 'Other agents, chats and the project’s memory, without asking.', kinds: ['tool'] },
  { title: `On your ${COMPUTER}`, hint: 'Done without asking for exactly this app, site or file. The clipboard, screenshots and terminals always ask.', kinds: ['system'] },
];

const READ_BY: Partial<Record<RuleFile, string>> = { 'CLAUDE.md': 'Read by Claude', 'AGENTS.md': 'Read by Codex', 'GEMINI.md': 'Read by Gemini' };

const since = (at?: number): string => (at ? `since ${new Date(at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}` : '');

function Personal({ text }: { text: string }) {
  const [value, setValue] = useState(text);
  const saved = useRef(text);
  // The file changed elsewhere (it can be edited as a file too): shown, unless something here is not saved yet.
  useEffect(() => {
    if (value === saved.current) setValue(text);
    saved.current = text;
  }, [text]);
  const save = () => {
    if (value === saved.current) return;
    saved.current = value;
    send({ type: 'savePersonalRules', text: value });
  };
  return <Textarea className="set-rules" aria-label="Your rules, in every project" rows={5} maxLength={PERSONAL_RULES_MAX} value={value} placeholder="Use British spelling." onInput={(e) => setValue(e.currentTarget.value)} onBlur={save} />;
}

export function RulesSection({ rules, grants }: { rules?: RulesView; grants?: Remembered[] }) {
  if (!rules || !grants) return <h1>Rules</h1>;
  const file = (name: RuleFile, label: string, desc: string, button = 'Open') => (
    <SetRow key={name} label={label} desc={desc}>
      <Button variant="quiet" aria-label={`${button} ${label}`} onClick={() => send({ type: 'openRules', file: name })}>
        {button}
      </Button>
    </SetRow>
  );
  return (
    <>
      <h1>Rules</h1>
      <p className="set-lead">What every agent should know before it starts.</p>
      <h2 className="set-first">Everywhere</h2>
      <Personal text={rules.personal} />
      {rules.folder && (
        <>
          <h2>{rules.folder}</h2>
          {file('project', 'Project rules', 'Read by every agent')}
          {file('memory', 'Project memory', 'What agents learned here')}
          {rules.files.map((f) => file(f, f, READ_BY[f] ?? ''))}
          {rules.files.length > 0 && file('import', 'One set for every agent', `Copies ${rules.files.join(', ')} into the project rules`, 'Import')}
        </>
      )}
      {GROUPS.map((g) => {
        const list = grants.filter((r) => g.kinds.includes(r.grant.kind));
        if (!list.length) return null;
        return (
          <section key={g.title} aria-label={g.title} data-grants={g.kinds[0]}>
            <h2 title={g.hint}>{g.title}</h2>
            {list.map((r) => {
              const d = describeGrant(r.grant);
              return (
                <SetRow key={r.id} data-grant={r.id} label={<span className="set-path">{d.scope}</span>} desc={<span title={[r.agent && `Asked by ${r.agent}`, since(r.at)].filter(Boolean).join(', ')}>{d.what}</span>}>
                  <Button variant="quiet" aria-label={`Remove ${d.scope}`} onClick={() => send({ type: 'revokePermission', id: r.id })}>
                    Remove
                  </Button>
                </SetRow>
              );
            })}
          </section>
        );
      })}
      {grants.length ? (
        <div className="set-end">
          <Button variant="quiet" onClick={() => send({ type: 'revokeAllPermissions' })}>
            Remove everything always allowed
          </Button>
        </div>
      ) : (
        <>
          <h2>Always allowed</h2>
          <p className="set-note">Nothing. Choose “Always allow” when an agent asks, and it is listed here.</p>
        </>
      )}
    </>
  );
}
