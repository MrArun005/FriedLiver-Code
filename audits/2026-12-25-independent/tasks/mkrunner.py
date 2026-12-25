# Makes the audit's runner out of the benchmark's own: several turns, a spoken stop, the voice path, and when each step happened.
S='/tmp/claude-0/s/765838129018/scratchpad/'; D=S+'wt-audit/extensions/friedliver-agents/test/'
s=open(D+'chores.test.ts').read()
def rep(a,b,n=1):
    global s
    assert s.count(a)==n,(s.count(a),a[:90]); s=s.replace(a,b)
rep("import { Recorder } from './scenarioKit';","import { Recorder } from './scenarioKit';\nimport { VoiceRun } from '../src/host/voiceRun';\nimport type { SavedJob } from '../src/shared/savedJobs';\nimport type { VoiceOut } from '../src/shared/voice';\n/** Tools that change or show something on the screen, not ones that only look. */\nconst LOOKS = /ui_read|_apps$|screenshot|clipboard_read|_screen$|checkpoint|task_/;\ninterface Turn { say?: string; stop?: boolean; when?: 'done' | 'acting' | number }\nconst turnsOf = (c: Chore, x: Ctx): Turn[] => (c as { turns?: (c: Ctx) => Turn[] }).turns?.(x) ?? [{ say: c.say(x) }];")
rep("  notices?: string[];\n}\nconst rows","  notices?: string[];\n  level?: string;\n  voice?: boolean;\n  /** Each step FriedLiver did: when it began and ended, from the words given (ms). */\n  acts?: { tool: string; at: number; ms: number; ok: boolean; turn: number }[];\n  turns?: { say?: string; stop?: boolean; at: number; ended?: number; replies: { at: number; type: string; text?: string }[] }[];\n  firstAct?: number;\n  saidLast?: string;\n}\nconst rows")
rep("        prepare: (c) => agentSys.prepare(c),","""        prepare: async (c) => {
          type P = Awaited<ReturnType<typeof agentSys.prepare>>;
          const timed = <T extends (...a: never[]) => Promise<unknown>>(f: T, self: unknown): T => (async (...a: never[]) => {
            const at = Date.now(); let ok = false;
            try { const r = await f.apply(self, a); ok = true; return r; } finally { acts.push({ tool: c.tool, at: at - t00, ms: Date.now() - at, ok, turn: turnNow }); }
          }) as unknown as T;
          const wrap = (p: P): P => ({ ...p, run: timed(p.run, p), ...(p.thenRead ? { thenRead: { ...p.thenRead, run: timed(p.thenRead.run, p.thenRead) } } : {}), ...(p.again ? { again: async () => { const n = await p.again!(); return n ? wrap(n as P) : n; } } : {}) } as P);
          return wrap(await agentSys.prepare(c));
        },
        controlsNow: (app: string) => agentSys.controlsNow(app),
        runs: (app: string) => agentSys.runs(app),
        controlSince: (app: string, id: string, since: never) => agentSys.controlSince(app, id, since),
        asAPerson: (run: never) => agentSys.asAPerson(run),""")
rep("    const agentSys = new SystemControl(","    agentSys = new SystemControl(")
rep("  let unavailable = '';","  let unavailable = '';\n  let agentSys: SystemControl;\n  let acts: NonNullable<Row['acts']> = [];\n  let t00 = 0;\n  let turnNow = 0;")
i=s.index("        const chat: ChatView = await core.createChat(AGENT, { title: chore.id });"); j=s.index("        row.seconds = (Date.now() - t0) / 1000;")
s=s[:i]+"""        const kind = chore as { voice?: boolean; level?: string };
        row.voice = !!kind.voice; row.level = kind.level;
        const turns = turnsOf(chore, c);
        row.turns = [];
        acts = []; turnNow = 0;
        if (TRACE) {
          mkdirSync(TRACE, { recursive: true });
          writeFileSync(path.join(TRACE, 'terms.json'), JSON.stringify({ id: chore.id, dir, out: OUT, terminal: false, refuse: COMMAND_REFUSE.source }));
        }
        // Spoken: the words go to VoiceRun as the Companion sends them; it makes the chat, and repeats saved jobs itself.
        let jobs: SavedJob[] = [];
        let chatId = '';
        const run = kind.voice ? new VoiceRun({
          core: core as never, agent: () => AGENT, likeAPerson: () => true, show: (id) => { chatId = id; current = { chore, chatId: id, row }; },
          reply: (m: VoiceOut) => void row.turns!.at(-1)?.replies.push({ at: Date.now() - t00, type: m.type, text: 'text' in m ? String(m.text) : 'message' in m ? String(m.message) : undefined }),
          jobs: { all: () => jobs, set: async (x) => void (jobs = x) }, platform: 'linux', error: (e) => void row.errors.push(`voice: ${String(e).slice(0, 200)}`),
        }) : undefined;
        run?.onStop({ voiceStop: () => agentSys.stop('Stopped by the person (said "stop").'), voiceGo: () => agentSys.resume() });
        if (!run) { chatId = (await core.createChat(AGENT, { title: chore.id })).id; current = { chore, chatId, row }; }
        const gate = (gateOf as { authority?: { tally: { allowed: number; refused: number; changed: number } } } | undefined)?.authority?.tally;
        const gateWas = gate && { ...gate };
        meter.start();
        const t0 = Date.now(); t00 = t0;
        const end = t0 + MINUTES * 60_000;
        const busy = () => !!chatId && !!core.chat(chatId)?.busy;
        const quiet = async () => { let still = 0; while (Date.now() < end && still < 5) { still = busy() ? 0 : still + 1; await sleep(100); } };
        // Spoken words may be held a moment (is the person done?): the turn is over when Maya says so, or is stopped.
        const answered1 = async () => { const t = row.turns!.at(-1)!; const until = Date.now() + 20_000; while (Date.now() < end && (busy() || (Date.now() < until && !t.replies.some((r) => /^(said|done|error|stopped)$/.test(r.type))))) await sleep(50); };
        let sending: Promise<unknown> = Promise.resolve();
        for (const [n, turn] of turns.entries()) {
          if (n) {
            const w = turn.when ?? 'done';
            if (typeof w === 'number') await sleep(w);
            else if (w === 'acting') { const was = acts.length; while (Date.now() < end && acts.filter((a) => !LOOKS.test(a.tool)).length < 2 && (busy() || acts.length === was)) await sleep(50); }
            else { await sending; await run?.idle(); if (run) await answered1(); await quiet(); row.turns.at(-1)!.ended = Date.now() - t0 - 500; await sleep(300); }
          }
          turnNow = n;
          row.turns.push({ ...(turn.say ? { say: turn.say } : { stop: true }), at: Date.now() - t0, replies: [] });
          const oops = (err: unknown) => void row.errors.push(String(err instanceof Error ? err.message : err).slice(0, 400));
          if (run) sending = run.take(turn.stop ? { type: 'final', utterance: `u${n}`, seq: 1, text: 'stop' } : { type: 'final', utterance: `u${n}`, seq: 1, text: turn.say!, front: undefined });
          else if (turn.stop) sending = core.cancel(chatId).catch(oops);
          else sending = (n && busy() ? core.followUp(chatId, turn.say!).then((f) => f.done) : core.send(chatId, turn.say!)).catch(oops);
          await sleep(run ? 400 : 50);
        }
        const last = Promise.race([sending, sleep(MINUTES * 60_000)]);
        await last; await run?.idle();
        if (run) await answered1();
        await quiet();
        row.turns.at(-1)!.ended = Date.now() - t0 - 500;
        if (Date.now() >= end) { row.timedOut = true; if (chatId) await core.cancel(chatId).catch(() => {}); await sleep(3000); }
        row.acts = acts;
        row.firstAct = acts.find((a) => !LOOKS.test(a.tool) && a.ok)?.at;
        const chat = { id: chatId } as ChatView;
        run?.dispose();
"""+s[j:]
# Time of the job itself: the harness's own waits for quiet left out.
rep("        row.seconds = (Date.now() - t0) / 1000;","        const tEnd = Math.max(...acts.map((a) => a.at + a.ms), ...row.turns.flatMap((t) => t.replies.map((r) => r.at)), 0);\n        row.seconds = run && !(TRACE && existsSync(path.join(TRACE, `${chore.id}.json`))) ? tEnd / 1000 : row.turns.at(-1)!.ended! / 1000;")
rep("        c.steps = items.filter(","        row.saidLast = items.filter((i) => i.kind === 'agent').slice(-1).map((i) => (i as { text: string }).text).join(' ') || row.turns.flatMap((t) => t.replies).filter((r) => r.type === 'said').slice(-1).map((r) => r.text ?? '').join('');\n        Object.assign(c, { words: items.filter((i) => i.kind === 'agent').map((i) => (i as { text: string }).text).join('\\n') || row.saidLast, asked: row.asked, turns: row.turns, acts });\n        c.steps = items.filter(")
rep("        await core.removeChat(chat.id).catch(() => {});","        if (chat.id) await core.removeChat(chat.id).catch(() => {});")
rep("describe.runIf(ON)(`chores on a real","describe.runIf(ON)(`audit on a real")
rep("const mayUseTerminal =","export const mayUseTerminal =")
open(D+'qa.test.ts','w').write(s)
b=open(D+'chores/claudeBrain.mjs').read()
def rb(a,c):
    global b
    assert b.count(a)==1,(b.count(a),a[:80]); b=b.replace(a,c)
rb("They are not there to answer: do the whole task, then say in a sentence what you did.","Do the task, then say in a sentence what you did.")
rb("const REPO = path.resolve(path.dirname(ME), '../../../..');","const REPO = '"+S+"wt-audit';")
rb("'--no-session-persistence', ","...(s.started ? ['--resume', s.uuid] : ['--session-id', s.uuid]), ")
rb("    s.child = child;","    s.child = child;\n    s.started = true;")
rb("sessions.set(sessionId, { mcpServers: p.mcpServers });","sessions.set(sessionId, { mcpServers: p.mcpServers, uuid: randomUUID() });")
rb("import { spawn } from 'node:child_process';","import { spawn } from 'node:child_process';\nimport { randomUUID } from 'node:crypto';")
b=b.replace("said: text.slice(0, 200)","said: text.slice(0, 900)")
open(S+'audit/brain.mjs','w').write(b)
