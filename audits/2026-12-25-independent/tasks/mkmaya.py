# From the audit's runner: the same, but every request is sound. The real Companion hears it, and its words come over the real voice link.
S='/tmp/claude-0/s/765838129018/scratchpad/'; D=S+'wt-audit/extensions/friedliver-agents/test/'
s=open(D+'qa.test.ts').read()
def rep(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a[:80]); s=s.replace(a,b)
rep("import { VoiceRun } from '../src/host/voiceRun';","import { VoiceRun } from '../src/host/voiceRun';\nimport { VoiceLink } from '../src/host/voiceLink';\nimport { spawn, type ChildProcess } from 'node:child_process';\nimport { openSync } from 'node:fs';")
rep("  let turnNow = 0;","  let turnNow = 0;\n  let runNow: VoiceRun | undefined;\n  let link: VoiceLink | undefined;\n  let maya: ChildProcess | undefined;\n  let linked = 0;\n  const heard: { at: number; type: string; text?: string }[] = [];")
rep("    const answering = setInterval(() => {","""    const CC = path.join(__dirname, '..', '..', '..', 'companion-cross');
    const conf = path.join(os.homedir(), '.config', 'FriedLiver Companion');
    mkdirSync(path.join(conf, 'whisper'), { recursive: true });
    const model = 'ggml-base.en-q8_0.bin';
    if (!existsSync(path.join(conf, 'whisper', model))) copyFileSync(`SCR/relay/home/.config/FriedLiver Companion/whisper/${model}`, path.join(conf, 'whisper', model));
    writeFileSync(path.join(conf, 'settings.json'), JSON.stringify({ setupDone: true, wakeWord: true, wakeMuted: false, wakeSensitivity: 'normal', accurateSpeech: true, hearing: 'fast', speakReplies: false }));
    spawn('pulseaudio', ['-n', '--daemonize=no', '--exit-idle-time=-1', '-L', 'module-native-protocol-unix', '-L', 'module-null-sink sink_name=qa', '-L', 'module-always-sink'], { stdio: 'ignore' });
    await sleep(2500);
    execFileSync('pactl', ['load-module', 'module-remap-source', 'master=qa.monitor', 'source_name=qamic', 'source_properties=device.description=qamic']); execFileSync('pactl', ['set-default-source', 'qamic']); execFileSync('pactl', ['set-default-sink', 'qa']);
    link = new VoiceLink({ message: (m) => { heard.push({ at: Date.now(), type: m.type, ...('text' in m ? { text: String(m.text) } : {}) }); void runNow?.take(m as never); }, workspace: () => 'audit', linked: (n) => void (linked = n) });
    await link.start(false);
    const out = openSync(path.join(OUT, 'companion.log'), 'w');
    maya = spawn(path.join(CC, 'node_modules/electron/dist/electron'), ['.', '--no-sandbox'], { cwd: CC, stdio: ['ignore', out, out], env: { ...process.env, COMPANION_DEBUG: '1', COMPANION_WHISPER_BIN: '/opt/FriedLiver Companion/resources/whisper/whisper-cli' } });
    for (let i = 0; i < 80 && !linked; i++) await sleep(500);
    await sleep(8000);
    say(`Maya is ${linked ? 'linked' : 'NOT linked'}`);
    const answering = setInterval(() => {""".replace('SCR',S.rstrip('/')))
rep("        run?.onStop({","        runNow = run; heard.length = 0;\n        run?.onStop({")
rep("          reply: (m: VoiceOut) => void row","          reply: (m: VoiceOut) => { link?.reply(m); void row")
rep("'message' in m ? String(m.message) : undefined }),","'message' in m ? String(m.message) : undefined }); },")
a=s.index("          if (run) sending = run.take("); b=s.index("\n",a)
s=s[:a]+"""          if (run) {
            const words = turn.stop ? 'Maya, stop.' : turn.say!;
            const clip = path.join('SCR/audit/clips', `${words.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 80)}.wav`);
            let said = 0; let tries = 0;
            // Said again once when nothing came of it, as a person would.
            while (tries < 2 && !heard.some((h) => said && h.at > said - 1500 && /^(final|stop|typed)$/.test(h.type))) {
              tries++;
              await new Promise<void>((r) => execFileP('paplay', ['--device=qa', clip], () => r()));
              said = Date.now();
              while (Date.now() - said < 8000 && !heard.some((h) => h.at > said - 1500 && /^(final|stop|typed)$/.test(h.type))) await sleep(20);
            }
            Object.assign(row.turns.at(-1)!, { at: said - t0, clip: words, tries, heard: heard.filter((h) => h.at > said - 6000).map((h) => ({ ...h, at: h.at - said })) });
            sending = run.idle();
          }""".replace('SCR',S.rstrip('/'))+s[b:]
rep("import { type Chore, type ChoreOs","import { execFile as execFileP } from 'node:child_process';\nimport { type Chore, type ChoreOs")
rep("    current = undefined;\n    await rec?.stop();","    current = undefined;\n    maya?.kill();\n    await link?.dispose();\n    await rec?.stop();")
rep("audit on a real","Maya audit on a real")
open(D+'qamaya.test.ts','w').write(s)
