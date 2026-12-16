// Temporary (claude/live-desktop): FriedLiver's real app-control engine on a real desktop, one command at a time.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'vitest';
import { parseCall } from '../src/bridge/protocol';
import { SystemControl } from '../src/host/system';
import { DEFAULT_POINTER, PointerOverlay } from '../src/host/pointerOverlay';
import { EDITOR_SETTINGS, Recorder, onPath, setWallpaper } from './scenarioKit';

const env = (k: string) => { const v = process.env[k]; if (!v) throw new Error(`${k} is not set`); return v; };
const MAC = process.platform === 'darwin';
const sh = (cmd: string, args: string[], cwd?: string) => execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

describe.runIf(process.env.LIVE)('live desktop', () => {
  it('runs commands from git until told to stop', async () => {
    const minutes = Number(env('LIVE_MINUTES')), poll = Number(env('LIVE_POLL_MS'));
    const cmdBranch = env('LIVE_CMD_BRANCH'), outBranch = env('LIVE_OUT_BRANCH');
    const repo = sh('git', ['rev-parse', '--show-toplevel']).trim();
    const out = path.join(os.tmpdir(), 'live-out');
    sh('git', ['worktree', 'add', '--detach', out], repo);
    sh('git', ['checkout', '--orphan', outBranch], out);
    sh('git', ['rm', '-rf', '--quiet', '.'], out);
    const push = (msg: string) => { sh('git', ['add', '-A'], out); sh('git', ['commit', '--quiet', '--allow-empty', '-m', msg], out); sh('git', ['push', '--quiet', '--force', 'origin', `HEAD:${outBranch}`], out); };

    let uiHelper: string | undefined;
    if (MAC) {
      const bin = mkdtempSync(path.join(os.tmpdir(), 'fl-ui-bin-'));
      execFileSync(path.join(__dirname, '..', 'native', 'build.sh'), [path.join(bin, 'friedliver-dictate')], { stdio: 'ignore', timeout: 600_000 });
      uiHelper = path.join(bin, 'friedliver-ui');
    }
    const dir = mkdtempSync(path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), 'fl-live-'));
    const pointer = new PointerOverlay({ platform: MAC ? 'mac' : 'win', ...(uiHelper ? { helper: path.join(path.dirname(uiHelper), 'friedliver-pointer') } : {}), settings: () => DEFAULT_POINTER } as never);
    const sys = new SystemControl({ home: os.homedir(), shotsBase: dir, ...(uiHelper ? { uiHelper } : {}), pointer });

    const rec = new Recorder(path.join(dir, 'rec'));
    const maxMb = Number(env('LIVE_VIDEO_MAX_MB'));
    const finishVideo = async (): Promise<string> => {
      await rec.stop();
      const ff = onPath('ffmpeg');
      if (!rec.file || !existsSync(rec.file) || !ff) return 'no video';
      const full = path.join(out, 'video-full.mp4'), cut = path.join(out, 'video-cut.mp4');
      execFileSync(ff, ['-y', '-loglevel', 'error', '-i', rec.file, '-an', '-vf', "scale='min(1280,iw)':-2", '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '30', '-pix_fmt', 'yuv420p', full], { timeout: 1_800_000 });
      execFileSync(ff, ['-y', '-loglevel', 'error', '-i', full, '-an', '-vf', 'mpdecimate=hi=768:lo=320:frac=0.5,setpts=N/10/TB', '-r', '10', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28', '-pix_fmt', 'yuv420p', cut], { timeout: 1_800_000 });
      const sizes = [full, cut].map((f) => `${path.basename(f)} ${Math.round(statSync(f).size / 1048576)} MB`).join(', ');
      if (statSync(full).size > maxMb * 1048576) { writeFileSync(path.join(out, 'video-full.too-big.txt'), sizes); execFileSync('git', ['rm', '--cached', '--quiet', '--ignore-unmatch', 'video-full.mp4'], { cwd: out }); execFileSync(MAC ? 'rm' : 'cmd', MAC ? [full] : ['/c', 'del', full]); }
      return sizes;
    };
    const prepDesktop = (): string => {
      const notes: string[] = [];
      notes.push(`wallpaper: ${setWallpaper()}`);
      try {
        const userDir = MAC ? path.join(os.homedir(), 'Library', 'Application Support', 'Code', 'User') : path.join(process.env.APPDATA ?? os.homedir(), 'Code', 'User');
        mkdirSync(userDir, { recursive: true });
        writeFileSync(path.join(userDir, 'settings.json'), JSON.stringify({ ...EDITOR_SETTINGS, 'window.restoreWindows': 'none' }, null, 1));
        notes.push(`editor settings: ${userDir}`);
      } catch (e) { notes.push(`editor settings failed: ${String(e).slice(0, 120)}`); }
      if (!MAC) try { sh('powershell', ['-NoProfile', '-Command', '(New-Object -ComObject Shell.Application).MinimizeAll()']); notes.push('minimized all'); } catch (e) { notes.push(`minimize failed: ${String(e).slice(0, 80)}`); }
      const work = path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), 'demo');
      mkdirSync(work, { recursive: true });
      notes.push(`work folder: ${work}`);
      return notes.join('\n');
    };
    const shot = (file: string) => {
      try {
        if (MAC) { sh('screencapture', ['-x', file]); sh('sips', ['-Z', '1280', file]); }
        else sh('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $i.Save('${file}')`]);
      } catch (e) { writeFileSync(`${file}.err.txt`, String(e)); }
    };
    writeFileSync(path.join(out, 'ready.json'), JSON.stringify({ os: process.platform, at: new Date().toISOString(), uiHelper: !!uiHelper }));
    shot(path.join(out, 'ready.png'));
    push('ready');

    const end = Date.now() + minutes * 60_000;
    let done = 0;
    while (Date.now() < end) {
      let lines: string[] = [];
      try {
        sh('git', ['fetch', '--quiet', 'origin', `+refs/heads/${cmdBranch}:refs/remotes/origin/${cmdBranch}`], repo);
        lines = sh('git', ['show', `origin/${cmdBranch}:cmds.jsonl`], repo).split('\n').filter((l) => l.trim());
      } catch { /* the branch is not there yet */ }
      for (; done < lines.length; done++) {
        const c = JSON.parse(lines[done]);
        const n = String(done + 1).padStart(3, '0');
        const res: Record<string, unknown> = { n: done + 1, cmd: c, at: new Date().toISOString() };
        if (c.stop) { res.stopped = true; res.video = await finishVideo(); writeFileSync(path.join(out, `${n}.json`), JSON.stringify(res, null, 1)); push(`${n} stop`); return; }
        try {
          if (c.wait) await new Promise((r) => setTimeout(r, c.wait));
          if (c.prep) res.prep = prepDesktop();
          if (c.sh) {
            try { res.sh = execFileSync('bash', ['-c', c.sh], { encoding: 'utf8', timeout: c.timeout ?? 600_000, env: { ...process.env, LIVE_OUT_DIR: out, LIVE_TEST_DIR: __dirname }, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20 }).slice(-20000); }
            catch (e) { const x = e as { stdout?: string; stderr?: string }; res.sh = String(x.stdout ?? '').slice(-10000); res.shErr = String(x.stderr ?? e).slice(-10000); }
          }
          if (c.relay) {
            const rt = process.env.RELAY_DIR || path.join(os.tmpdir(), 'fl-relay-rt');
            for (const d of ['cmd', 'out']) mkdirSync(path.join(rt, d), { recursive: true });
            const name = `${Date.now()}-${done + 1}.json`;
            writeFileSync(path.join(rt, 'cmd', name), JSON.stringify(c.relay));
            const until = Date.now() + (c.relayWaitMs ?? 30_000);
            const t1 = Date.now();
            while (Date.now() < until && !existsSync(path.join(rt, 'out', name))) await new Promise((r) => setTimeout(r, 150));
            if (existsSync(path.join(rt, 'out', name))) {
              const o = JSON.parse(readFileSync(path.join(rt, 'out', name), 'utf8')) as { ok?: boolean; ms?: number; error?: string; content?: { type: string; text?: string }[] };
              res.relay = { ok: o.ok, ms: o.ms, error: o.error, text: (o.content ?? []).filter((x) => x.type === 'text').map((x) => x.text).join('\n').slice(0, 30000) };
            } else res.relay = { pending: true, waitedMs: Date.now() - t1, note: 'no answer yet: an approval card may be open' };
          }
          if (c.record === 'start') { await rec.start(); res.record = rec.kind; }
          if (c.record === 'stop') res.record = await finishVideo();
          if (c.tool) {
            const call = parseCall(c.tool, c.args ?? {});
            if (!call) throw new Error(`bad call ${c.tool}`);
            const t0 = Date.now();
            const p = await sys.prepare(call as never);
            res.prepared = { risk: (p as never as { risk?: string }).risk, once: p.once, target: p.target, text: p.text, summary: p.summary, ms: Date.now() - t0 };
            if (c.run) {
              const t1 = Date.now();
              res.result = await p.run(new AbortController().signal);
              res.runMs = Date.now() - t1;
            }
          }
        } catch (e) { res.error = String(e); }
        if (c.shot !== false) shot(path.join(out, `${n}.png`));
        writeFileSync(path.join(out, `${n}.json`), JSON.stringify(res, null, 1));
        push(`${n} ${c.tool ?? 'cmd'}`);
      }
      await new Promise((r) => setTimeout(r, poll));
    }
  });
});
