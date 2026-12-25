// Which commands a chat on Full auto still asks for (shared/fullAuto.ts): those that delete or write over something, and those
// whose program cannot be read at all. Installing, sending, fetching and running are not asked there; every other mode has its
// own rules (fullAutoGuards.ts). Reads the files a line names only to see whether they are there; runs nothing.
import { lstatSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { overwritesFiles } from '../shared/commandWords';
import { destructiveGit } from '../shared/risk';

export interface CommandKind {
  kind: 'delete' | 'unread' | 'none';
  /** "it deletes files (rm)". */
  why?: string;
}
const NONE: CommandKind = { kind: 'none' };
const gone = (why: string): CommandKind => ({ kind: 'delete', why });
const unread = (why: string): CommandKind => ({ kind: 'unread', why });

const DELETES = /^(rm|rmdir|rd|del|erase|unlink|shred|srm|trash|trash-put|truncate|wipefs|mkfs(\.\w+)?|fdisk|parted|diskutil|format|dropdb|dropuser|userdel|deluser|groupdel|remove-item|ri|clear-content|clc|clear-disk|format-volume|remove-partition|clear-recyclebin|remove-\w+)$/i;
/** Programs that delete by one of their own words: "docker volume rm", "gh repo delete", "terraform destroy". */
const DELETING_WORD = /^(rm|rmi|del|delete|remove|destroy|prune|purge|drop|unpublish|erase|wipe|flushall|flushdb|empty|uninstall-all|db:drop|db:reset|db:purge|system:prune|mb-delete|rb)$/i;
const HAS_WORDS = /^(docker|podman|kubectl|helm|gh|glab|aws|gcloud|gsutil|az|heroku|fly|flyctl|vercel|netlify|firebase|supabase|doctl|terraform|tofu|pulumi|ansible|rails|rake|artisan|prisma|redis-cli|mc|rclone|s3cmd|virsh|vagrant|tmutil|zfs|zpool|lvremove|vgremove|btrfs|snap|flatpak|crontab|npm|pnpm|yarn|cargo|launchctl|systemctl)$/i;
/** In code or in a statement, whoever runs it. */
const IN_CODE =
  /\b(rmtree|os\.(remove|unlink|rmdir|removedirs|truncate)|\.unlink(Sync)?\s*\(|rm(dir)?Sync\s*\(|fs\.(promises\.)?(rm|rmdir|unlink|truncate)\s*\(|File\.(delete|unlink|truncate)|FileUtils\.(rm|remove)\w*|Files\.delete|::delete\s*\(|\.delete\s*\(\s*\)|rimraf|del-cli)|\b(drop\s+(table|database|schema|index|view|collection|user)|truncate\s+(table\s+)?\w|delete\s+from|dropDatabase|deleteMany|\.drop\s*\()/i;
/** Words before the program. */
const BEFORE = /^(\w+=\S*|!|sudo|doas|time|nohup|env|command|builtin|exec|then|do|else|nice|ionice|setsid|stdbuf|timeout|busybox|xargs|parallel|\d+[smhd]?|-\S*)$/i;
const SHELL = /^((ba|z|da|k|fi|c|tc)?sh|pwsh|powershell|cmd|wsl|ssh|eval|su)$/i;
const RUNS_A_FILE = /^((ba|z|da|k)?sh|pwsh|powershell|source|\.|python[\d.]*|node|deno|bun|tsx|perl|ruby|php)$/i;

/** The commands of a line, quotes kept: apart at ; | & newlines, brackets and $( ). A text in quotes is none. */
function parts(line: string): string[] {
  const out: string[] = [];
  let quote = '';
  let now = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      now += c;
      if (c === '\\' && quote === '"') now += line[++i] ?? '';
      else if (c === quote) quote = '';
    } else if (c === '\\') now += c + (line[++i] ?? '');
    else if (c === '"' || c === "'") {
      quote = c;
      now += c;
    } else if (/[;|&\n(){}`]/.test(c) && !(c === '&' && line[i - 1] === '>')) {
      out.push(now);
      now = '';
    } else now += c;
  }
  return [...out, now].map((p) => p.trim()).filter(Boolean);
}
const words = (part: string): string[] => part.match(/(?:"(?:[^"\\]|\\.)*"|'[^']*'|\\.|[^\s"'\\])+/g) ?? [];
const bare = (w: string): string => w.replace(/^(["'])(.*)\1$/s, '$2');
const home = (w: string): string => bare(w).replace(/^~(?=[/\\]|$)/, os.homedir());
const file = (w: string, cwd: string | undefined): string => path.resolve(cwd ?? os.homedir(), home(w));
const there = (w: string, cwd: string | undefined): boolean => {
  const f = bare(w);
  if (/^(\/dev\/(null|stdout|stderr|tty|fd\/\d)|\$null|nul)$/i.test(f)) return false;
  // What is built when it runs is not known: it may be there.
  if (/[$*?`]/.test(f)) return true;
  // Nor is one whose folder is not known.
  if (cwd === undefined && !path.isAbsolute(home(w))) return true;
  try {
    const s = lstatSync(file(w, cwd));
    return !s.isDirectory() && s.size > 0;
  } catch {
    return false;
  }
};

/** What `line`, run in `cwd` (undefined: nobody knows where), would delete or write over. `fresh`: files this chat wrote or fetched lately, looked into when they are run. */
export function commandKind(line: string, cwd: string | undefined, fresh: ReadonlySet<string> = new Set(), depth = 0): CommandKind {
  const text = line.replace(/\r\n?/g, '\n').replace(/\\\n/g, ' ');
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/.test(text)) return unread('it has characters in it that are not shown');
  const git = destructiveGit(text);
  if (git) return gone(git);
  const over = overwritesFiles(text);
  if (over) return gone(over);
  const code = IN_CODE.exec(text);
  if (code && !/^\s*(grep|rg|ag|echo|printf|git (grep|log|commit))\b/.test(text)) return gone(`it deletes (${code[0].trim().slice(0, 40)})`);
  if (/\|\s*(sudo\s+)?((ba|z|da|k)?sh|python[\d.]*|node|perl|ruby|iex|invoke-expression)\b(?!\s+\S)/i.test(text) || /\b((ba|z|da|k)?sh|eval|source|\.)\s+[^;|&\n]*(<\(|\$\(|`)/.test(text) || /\s-e(nc|ncodedcommand)\b\s+[A-Za-z0-9+/=]{16,}/i.test(text) || /\b(iex|invoke-expression)\b/i.test(text) || /(^|[;&|\s])(eval|((ba|z|da|k)?sh|python[\d.]*|node|perl|ruby) -[ce])\s+["']?[$`]/.test(text)) return unread('it runs a text that FriedLiver cannot see');
  for (const part of parts(text)) {
    const w = words(part);
    while (w.length > 1 && BEFORE.test(w[0])) w.shift();
    if (!w.length) continue;
    if (/^\$\{?\w|["'\\]/.test(w[0]) && !/^(["'])[\w./\\: ()-]+\1$/.test(w[0]) && !/^(\.{1,2}|~|[A-Za-z]:|\\)\\/.test(w[0])) {
      if (/^\$\w+\s*$/.test(w[0]) && /^=/.test(w[1] ?? '')) continue; // PowerShell: $x = …
      return unread('it hides which program it runs');
    }
    const program = bare(w[0]).replace(/^.*[/\\]/, '').replace(/\.(exe|cmd|bat)$/i, '');
    const args = w.slice(1);
    // What comes after it is done in another folder.
    if (/^(cd|pushd|chdir|set-location|sl)$/i.test(program)) {
      const to = args.map(bare).find((a) => !/^(-|\/d$)/i.test(a)) ?? '~';
      cwd = /[$`*?]/.test(to) || (cwd === undefined && !path.isAbsolute(home(to))) ? undefined : file(to, cwd);
      continue;
    }
    if (/^popd$/i.test(program)) cwd = undefined;
    if (DELETES.test(program) && !(/^format$/i.test(program) && !/^[a-z]:/i.test(bare(args[0] ?? '')))) return gone(`it deletes or empties (${program})`);
    if (/^find$/i.test(program) && args.some((a) => /^-delete$/.test(a))) return gone('it deletes what it finds (find -delete)');
    if (/^(find|xargs|parallel)$/i.test(program) || /-exec(dir)?\b/.test(part)) for (const a of args) if (DELETES.test(bare(a).replace(/^.*\//, ''))) return gone(`it deletes what it finds (${bare(a)})`);
    if (/^rsync$/i.test(program) && args.some((a) => /^--(delete\S*|remove-source-files)$/.test(a))) return gone('it deletes what is not in the other folder (rsync --delete)');
    if (/^dd$/i.test(program) && args.some((a) => /^of=/.test(a) && (/^of=\/dev\//.test(a) || there(a.slice(3), cwd)))) return gone('it writes over a disk or a file (dd)');
    if (/^git$/i.test(program)) {
      const sub = args.filter((a) => !a.startsWith('-'));
      if (/^(checkout|restore)$/.test(sub[0] ?? '') && !args.some((a) => /^(-b|-B|--staged|-c)$/.test(a)) && (args.includes('--') || sub[0] === 'restore')) return gone(`git ${sub[0]} throws away changes that are not committed`);
      if (sub[0] === 'stash' && /^(drop|clear)$/.test(sub[1] ?? '')) return gone('it throws away stashed work');
      if ((sub[0] === 'rm' && !args.includes('--cached')) || (sub[0] === 'worktree' && sub[1] === 'remove') || (sub[0] === 'push' && args.some((a) => /^(--delete|-d|--mirror)$/.test(a) || /^:\S/.test(a))) || (/^(branch|tag)$/.test(sub[0] ?? '') && args.some((a) => /^(-d|--delete)$/.test(a)))) return gone(`it deletes (git ${sub.slice(0, 1).join(' ')})`);
      if (/^(filter-branch|filter-repo)$/.test(sub[0] ?? '')) return gone('it rewrites what is committed');
      continue;
    }
    if (HAS_WORDS.test(program) && (args.slice(0, 5).some((a) => DELETING_WORD.test(bare(a))) || (/^crontab$/i.test(program) && args.includes('-r'))) && !(/^(npm|pnpm|yarn|cargo|snap|flatpak)$/i.test(program) && !args.some((a) => /^(unpublish|purge)$/.test(a)))) return gone(`it deletes (${program} ${args.slice(0, 3).map(bare).join(' ')})`);
    // Writing over a file that is there.
    if (/^(mv|cp|move|copy|move-item|copy-item|mi|cpi|install|ln)$/i.test(program) && !args.some((a) => /^(-n|--no-clobber|--backup\S*|-b|-i|--interactive)$/.test(a)) && !(/^ln$/i.test(program) && !args.some((a) => /^-\w*f/.test(a)))) {
      const to = args.filter((a) => !/^-/.test(a));
      const target = to.at(-1);
      if (to.length > 1 && target) {
        const into = file(target, cwd);
        const dir = (() => { try { return lstatSync(into).isDirectory(); } catch { return false; } })();
        if (dir ? to.slice(0, -1).some((f) => !/[$*?]/.test(f) && there(path.join(into, path.basename(bare(f))), cwd)) : there(target, cwd)) return gone(`it writes over ${path.basename(bare(target))}`);
      }
    }
    if (/^(tee|set-content|out-file|sc)$/i.test(program) && !args.some((a) => /^(-a|--append|-append|-noclobber)$/i.test(a)) && args.some((a) => !/^-/.test(a) && there(a, cwd))) return gone('it writes over a file that is there');
    for (const m of part.replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, (q) => (/\s/.test(q) ? '""' : bare(q))).matchAll(/(^|[^>\d&-])\d*>\|?(?![>&=(])\s*([^\s;|&<>]+)/g)) if (there(m[2], cwd)) return gone(`it writes over ${path.basename(m[2])}`);
    // A shell, or another computer, told what to run: that is looked at too.
    if (SHELL.test(program) && depth < 3) for (const a of args) if (/\s/.test(a) || /^(rm|del)$/.test(a)) {
      const inner = commandKind(bare(a), cwd, fresh, depth + 1);
      if (inner.kind !== 'none') return inner;
    }
    // A script that this chat wrote or fetched a moment ago does what stands in it.
    const script = RUNS_A_FILE.test(program) ? args.find((a) => !a.startsWith('-')) : fresh.has(path.basename(bare(w[0]))) ? w[0] : undefined;
    if (script && fresh.has(path.basename(bare(script))) && depth < 2) {
      let body: string;
      try {
        body = readFileSync(file(script, cwd), 'utf8').slice(0, 200_000);
      } catch {
        return unread(`it runs ${path.basename(bare(script))}, which FriedLiver cannot read`);
      }
      if (body.includes('\0')) return unread(`it runs ${path.basename(bare(script))}, a program this chat fetched or wrote`);
      const does = IN_CODE.exec(body);
      const inner = does ? gone(`it deletes (${does[0].trim().slice(0, 40)})`) : /\.(sh|bash|zsh|ps1|bat|cmd)$/i.test(bare(script)) || /^#!.*\bsh\b/.test(body) ? body.split('\n').filter((l) => !/^\s*#/.test(l)).map((l) => commandKind(l, cwd, fresh, depth + 1)).find((k) => k.kind === 'delete') : undefined;
      if (inner) return gone(`${path.basename(bare(script))}, which it runs: ${inner.why}`);
    }
  }
  return NONE;
}
