// What Full auto never covers (SECURITY.md "Full auto's hard limits"): a page from the internet
// steering the browser onto this computer or its network, a download, running a file this chat
// just downloaded or wrote, installing packages, and piping a download into a shell. Enforced
// here and where requests are answered (core.ts, bridgeRequests.ts), never by prompting.
// Pure apart from DNS, which callers may replace, so all of it is tested.
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import ipaddr from 'ipaddr.js';
import path from 'node:path';

export const STILL_ASKS = 'Full auto still asks';
/** Said where something asks in every mode, whatever the level or a rule: destructive git. */
export const ASKS_EVERY_TIME = 'Asks every time';
/** A file this chat downloaded or wrote counts as fresh for this many turns, the running one included. */
export const GUARD_TURNS = 3;

export type Lookup = (host: string) => Promise<string[]>;
const systemLookup: Lookup = async (host) => (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);

const NAT64_LOCAL = ipaddr.parseCIDR('64:ff9b:1::/48');
/** IPv4-compatible IPv6 (::a.b.c.d), deprecated and never global. */
const V4_COMPATIBLE = ipaddr.parseCIDR('::/96');

/**
 * Anything but plain global unicast, by ipaddr.js's range table: loopback, unspecified, private,
 * link-local, CGNAT (100.64/10), benchmarking (198.18/15), multicast, broadcast, reserved, and IPv6
 * that carries IPv4 (NAT64, 6to4…). IPv4-mapped IPv6 is judged by the IPv4 inside. Not an IP: local.
 */
export function isPrivateIp(raw: string): boolean {
  const text = raw.replace(/^\[|\]$/g, '').replace(/%.*$/, '');
  if (!isIP(text)) return true;
  let addr = ipaddr.parse(text);
  if (addr instanceof ipaddr.IPv6 && addr.isIPv4MappedAddress()) addr = addr.toIPv4Address();
  if (addr instanceof ipaddr.IPv6 && (addr.match(NAT64_LOCAL) || addr.match(V4_COMPATIBLE))) return true;
  return addr.range() !== 'unicast';
}

/** Whether `url`'s host is local by its name or address alone; undefined for a name only DNS can tell. Unparsable: local. */
export function isLocalName(url: string): boolean | undefined {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return true;
  }
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
  const bare = host.replace(/^\[|\]$/g, '');
  return isIP(bare) ? isPrivateIp(bare) : undefined;
}

/**
 * Whether `url` reaches this computer or its network: its host is such an address, a local name
 * (localhost, *.localhost, *.local), or a name that resolves to one, checked on every address
 * DNS gives (a rebinding name is caught by what it resolves to, not what it is called). A URL that
 * doesn't parse or resolve counts as local: fail closed.
 */
export async function isLocalTarget(url: string, resolve: Lookup = systemLookup): Promise<boolean> {
  const local = isLocalName(url);
  if (local !== undefined) return local;
  const host = new URL(url).hostname.replace(/\.$/, '');
  try {
    const ips = await resolve(host);
    return !ips.length || ips.some(isPrivateIp);
  } catch {
    return true;
  }
}

/**
 * The files each chat downloaded or wrote, by turn, for the last GUARD_TURNS turns. Matched by
 * name, not location: a same-named file elsewhere also asks, which errs the safe way.
 */
export class FileTrail {
  private readonly chats = new Map<string, Set<string>[]>();

  add(chatId: string, file: string): void {
    if (!file) return;
    const turns = this.chats.get(chatId) ?? [new Set<string>()];
    turns.at(-1)!.add(path.basename(file));
    this.chats.set(chatId, turns);
  }

  endTurn(chatId: string): void {
    const turns = this.chats.get(chatId);
    if (!turns) return;
    turns.push(new Set());
    if (turns.length > GUARD_TURNS) turns.shift();
  }

  forget(chatId: string): void {
    this.chats.delete(chatId);
  }

  names(chatId: string): Set<string> {
    return new Set(this.chats.get(chatId)?.flatMap((t) => [...t]));
  }
}

/** Whether `line` fetches something, pipes a download into a shell, or names a file this chat fetched or wrote. */
export function runsDownload(line: string, fresh: ReadonlySet<string> = new Set()): boolean {
  return PIPE_TO_SHELL.test(line) || PS_FETCHES.test(line) || downloadTargets(line).length > 0 || simpleCommands(line).some((words) => words.some((w) => fresh.has(path.basename(w))));
}
const PS_FETCHES = /(?:^|[^\w-])(?:iwr|irm|invoke-webrequest|invoke-restmethod|start-bitstransfer)(?![\w-])/i;

/** Programs that run (or make runnable) the file they are given. */
const RUNNERS = new Set(
  'cp mv ln rsync sh bash zsh dash ksh fish csh tcsh source . exec eval python python2 python3 node deno bun tsx ts-node ruby perl php pwsh powershell osascript open java chmod xattr install ii invoke-item'.split(' '),
);
/** Words before the program: `sudo env FOO=1 nohup ./x`. */
const PREFIX = new Set('sudo doas env nohup time nice command builtin xargs'.split(' '));

/** Simple commands in a line, each as words: split at ; & | newlines, $( and backticks, quotes dropped. */
function simpleCommands(line: string): string[][] {
  return line
    .split(/[;&|\n`]|\$\(|<\(/)
    .map((part) => part.split(/[\s'"()<>]+/).filter(Boolean))
    .filter((w) => w.length);
}

const isUrl = (w: string) => /^https?:\/\//i.test(w);

/** Files a curl or wget in `line` saves to: -o/-O/--output/--output-document, a > redirect, else the URL's own name. */
export function downloadTargets(line: string): string[] {
  const out: string[] = [];
  for (const part of line.split(/[;&|\n]/)) {
    const words = part.trim().split(/\s+/);
    const prog = path.basename(words.find((w) => !PREFIX.has(w) && !w.includes('=')) ?? '');
    if (prog !== 'curl' && prog !== 'wget') continue;
    for (let i = 0; i < words.length; i++) {
      const w = words[i].replace(/^['"]|['"]$/g, '');
      const m = /^--?(?:o|O|output|output-document)(?:=(.+))?$/.exec(w);
      if (m?.[1]) out.push(m[1]);
      else if (m && words[i + 1] && !words[i + 1].startsWith('-') && !isUrl(words[i + 1])) out.push(words[i + 1]);
      else if (w.startsWith('>')) out.push(w.slice(1).replace(/^>/, '') || (words[i + 1] ?? ''));
      else if (isUrl(w)) out.push(new URL(w).pathname.split('/').pop() ?? '');
    }
  }
  return out.map((f) => f.replace(/^['"]|['"]$/g, '')).filter((f) => f && f !== '-');
}

const INSTALL =
  /\b(?:(?:npm|pnpm|yarn|bun)\s+(?:i|install|add|ci)|(?:pip3?|pipx|poetry|uv(?:\s+pip)?|-m\s+pip)\s+(?:install|add)|(?:gem|cargo|go|brew|port|apt|apt-get|yum|dnf|apk|zypper|choco|winget|scoop)\s+(?:install|reinstall)|uv\s+tool\s+install|pacman\s+-S|npx|bunx|uvx|(?:npm|bun)\s+x|npm\s+exec|(?:pnpm|yarn)\s+dlx|pipx\s+run|go\s+run\s+\S+@\S+)\b/i;
const FETCHER = String.raw`(?:curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)`;
const SHELLS = String.raw`(?:(?:\S*\/)?(?:ba|z|da|k|fi|c|tc)?sh|python[23]?|node|perl|ruby|php|iex|invoke-expression|pwsh|powershell|osascript|source)`;
const PIPE_FROM_FETCHER = new RegExp(String.raw`\b${FETCHER}\b[^;&|]*\|(?!\|)`, 'i');
const PIPE_TO_SHELL = new RegExp(
  String.raw`\b${FETCHER}\b[^|;&]*\|\s*(?:sudo\s+)?${SHELLS}\b|\b${SHELLS}\b[^;&|]*(?:\$\(|<\(|\x60)\s*${FETCHER}\b|\biex\b[^;&|]*\(\s*${FETCHER}\b`,
  'i',
);

/**
 * PowerShell programs that fetch or start other code. downloadTargets only reads curl/wget the POSIX
 * way, and PowerShell takes any unique parameter prefix (-OutF, -o), so under PowerShell a line
 * naming any of these simply asks. `start` counts only as a command, not `npm start`.
 */
const PS_FETCH_OR_RUN = /(?:^|[^\w-])(?:iwr|irm|invoke-webrequest|invoke-restmethod|start-bitstransfer|curl|wget|certutil|bitsadmin|start-process|saps|msiexec|rundll32|mshta|regsvr32|cscript|wscript|iex|invoke-expression|ii|invoke-item|icm|invoke-command|sajb|start-job|start-threadjob|installutil|msbuild)(?:\.exe)?(?![\w-])|(?:^|[;&|\n({]\s*)start(?:\.exe)?(?![\w-])/i;
/** PS_FETCH_OR_RUN without the programs that only start an app or open a file (PS_STARTS): what hands-free still asks for. */
const PS_FETCH_OR_CODE = /(?:^|[^\w-])(?:iwr|irm|invoke-webrequest|invoke-restmethod|start-bitstransfer|curl|wget|certutil|bitsadmin|msiexec|rundll32|mshta|regsvr32|cscript|wscript|iex|invoke-expression|icm|invoke-command|sajb|start-job|start-threadjob|installutil|msbuild)(?:\.exe)?(?![\w-])/i;
const PS_STARTS = /(?:^|[^\w-])(?:start-process|saps|ii|invoke-item)(?:\.exe)?(?![\w-])|(?:^|[;&|\n({]\s*)start(?:\.exe)?(?![\w-])/i;
/** Programs that run whatever they are handed: started by hands-free, they ask (PowerShell's own list, a POSIX shell's, interpreters). */
const STARTS_CODE = new Set('powershell pwsh cmd wt conhost explorer bash sh wsl node python python3 py pyw perl ruby java javaw deno bun wscript cscript mshta rundll32 regsvr32 msiexec certutil bitsadmin installutil msbuild reg schtasks sc runas'.split(' '));
/** Files that are programs or scripts, or point at one: opened outside Program Files or Windows, they ask. */
const RUNNABLE_EXT = /\.(?:exe|com|scr|bat|cmd|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|hta|msi|msp|cpl|lnk|url|jar|py|pyw|reg|appref-ms|application|sh)$/i;
const APP_DIRS = /^(?:[a-z]:\\program files(?: \(x86\))?\\|[a-z]:\\windows\\|\$env:(?:programfiles(?:\(x86\))?|programw6432|windir|systemroot)\\|\$\{env:programfiles(?:\(x86\))?\}\\|\$env:localappdata\\programs\\)/i;

/**
 * Whether `target` (a token from a PowerShell line, quotes and all) is an app or a document to open, for hands-free: a
 * plain name that is not a shell or interpreter (chrome, code, notepad), a web address, a program under Program Files
 * or Windows, or a file that is not a program or script. Anything built at run time ($x, $(...), a backtick) is not.
 */
function opensApp(target: string, fresh: ReadonlySet<string>): boolean {
  const t = target.replace(/^(["'])(.*)\1$/, '$2');
  if (/^https?:\/\/[^\s"']+$/i.test(t)) return true;
  if (!t || /[$\x60(){};|&<>*?]/.test(t.replace(/\(x86\)/gi, '').replace(/^\$env:\w+|^\$\{env:\w+\}/i, ''))) return false;
  const name = t.split(/[\\/]/).pop()!.toLowerCase();
  if (STARTS_CODE.has(name.replace(/\.(?:exe|cmd|bat|com)$/, ''))) return false;
  // A plain name: an app on the PATH (chrome, chrome.exe); a program this chat just downloaded or wrote is not one.
  if (/^[\w.-]+$/.test(t)) return !fresh.has(t) && (!RUNNABLE_EXT.test(t) || /\.exe$/i.test(t));
  if (t.includes('..')) return false;
  return APP_DIRS.test(t) || !RUNNABLE_EXT.test(t);
}

/** A PowerShell line's words: quoted strings (with their escapes) kept whole. */
const psWords = (seg: string) => seg.match(/"(?:[^"\x60]|\x60.)*"|'[^']*'|[^\s"']+/g) ?? [];
/** Start-Process switches that take no value. */
const START_SWITCHES = new Set(['-wait', '-passthru', '-nonewwindow', '-usenewenvironment']);

/**
 * Whether each Start-Process, start or Invoke-Item in `line`, and each call operator (& code $f), starts only an app or opens
 * a document (opensApp), not as administrator: for hands-free, "open it in Chrome" without a card. Fails closed.
 */
function startsOnlyApps(line: string, fresh: ReadonlySet<string>): boolean {
  if (/-verb\s+["']?runas\b/i.test(line)) return false;
  for (const seg of line.split(/;|&&|\|\||\n|\||[{}]/)) {
    const words = psWords(seg);
    if (words[0] === '&') {
      if (!words[1] || !opensApp(words[1], fresh)) return false;
      continue;
    }
    if (words[0]?.startsWith('&') && words[0].length > 1) { if (!opensApp(words[0].slice(1), fresh)) return false; continue; }
    if (!/^(?:start-process|saps|start|ii|invoke-item)(?:\.exe)?$/i.test(words[0] ?? '')) continue;
    let target: string | undefined;
    for (let i = 1; i < words.length; i++) {
      const w = words[i].toLowerCase();
      if (/^-(?:filepath|path|literalpath|fi|pa|lp)$/.test(w)) { target = words[i + 1]; break; }
      if (w.startsWith('-')) { if (!START_SWITCHES.has(w)) i++; continue; }
      target = words[i];
      break;
    }
    if (!target || !opensApp(target, fresh)) return false;
  }
  return true;
}

/** Variables that make a shell or runtime load code: named anywhere in a line, in any mode, it asks. */
// Any form counts: NAME=, export, read, -v, $env:, Env:. Bare ENV only in capitals, so `env` the program passes.
const STARTUP_NAME =
  /(?<!\w)(?:LD_\w+|DYLD_\w+|GIT_(?:CONFIG\w*|EXEC_PATH|EXTERNAL_DIFF|SSH\w*)|PYTHON(?:STARTUP|PATH|HOME)|PERL\w*(?:LIB|OPT)|RUBY(?:LIB|OPT)|(?:JDK_JAVA|_JAVA|JAVA_TOOL)_OPTIONS|NODE_(?:OPTIONS|PATH)|BASH_ENV|ZDOTDIR|PROMPT_COMMAND)(?!\w)/i;
const STARTUP_ENV = /(?<!\w)ENV(?![\w:])/;
/** `NAME=value` and `$env:NAME = 'value'` assignments: the whole value, quoted or not. */
const ASSIGNED = /(?:\$env:)?\b[A-Za-z_]\w*\s*=\s*('[^']*'|"[^"]*"|[^\s;&|]+)/g;
/** Every file an assigned value could name: split at path and list separators, option prefixes (--x=, -M) dropped. */
const valueFiles = (value: string) =>
  value
    .replace(/^['"]|['"]$/g, '')
    .split(/[\s,;]+/)
    .map((e) => e.replace(/^--?[\w-]*=/, '').replace(/^-[A-Za-z](?=.)/, ''))
    .flatMap((e) => e.split(/[\\/:]+/))
    .filter(Boolean);

/** Without quoted strings, for checks that only count what the shell itself reads. */
const unquoted = (line: string) => line.replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, "''");

/**
 * On Full auto, lines this doesn't parse reliably ask instead of being guessed at: command
 * substitution, a quoted program, any quote, backslash, $ or brace, an unquoted glob, a download
 * piped anywhere, or a download whose file can't be told (bundled or attached -o/-O, a redirect).
 */
function unclear(line: string, powershell: boolean): string | undefined {
  if (/\$\(|`|<\(|>\(/.test(line)) return 'it uses command substitution';
  // In PowerShell any parenthesis runs what is inside it first: `iex (iwr URL).Content`.
  if (powershell && /\(/.test(line)) return 'it uses command substitution';
  const bare = unquoted(line);
  if (/(?:^|[;&|\n]\s*)(?:\w+=\S*\s+)*(?:''|\\)/.test(bare)) return 'its program is quoted';
  if (/['"\\${}]/.test(line)) return 'it has quotes, backslashes, $ or braces';
  if (/[*?[]/.test(bare)) return 'it uses a glob';
  if (PIPE_FROM_FETCHER.test(line)) return 'it pipes a download into another program';
  for (const part of bare.split(/[;&|\n]/)) {
    const words = part.trim().split(/\s+/);
    if (!/^(?:curl|wget)$/.test(path.basename(words.find((w) => !PREFIX.has(w) && !w.includes('=')) ?? ''))) continue;
    if (/>/.test(part) || words.some((w) => /^-[a-zA-Z]*[oO][a-zA-Z]*$/.test(w) ? w.length > 2 : /^-[oO]./.test(w))) return "FriedLiver can't tell where the download goes";
  }
  return undefined;
}

/** Where a command starts: the line's start, after ; | && || a newline, an opening bracket, or inside $( ). */
const AT = String.raw`(?:^|[;|\n{(]|&&|\|\||\$\()\s*(?:sudo\s+)?`;
/** eval and friends, PowerShell's call operator and dot-sourcing, a nested shell, inline code for an interpreter. */
const HF_RUNS_CODE = new RegExp(
  AT + String.raw`(?:eval|exec|source|\.\s|(?:bash|sh|zsh|dash|fish|cmd|powershell|pwsh|wsl|osascript)(?:\.exe)?(?=[\s;|&)]|$)|(?:python[23]?|py|node|deno|bun|perl|ruby|php)(?:\.exe)?\s+(?:-\w*[ce]\b|--eval\b|-r\b))`,
  'i',
);
/** PowerShell's call operator, or a POSIX shell's |& (both ask unless startsOnlyApps reads the target as an app). */
const HF_CALL = new RegExp(AT + '&(?!&)');
/** A variable run as a program (POSIX shells; PowerShell needs & for that). */
const HF_VAR_RUN = new RegExp(AT + String.raw`\$\{?\w`);
/** A quoted or backslashed program, in POSIX shells: 'rm' -rf x, \rm x. (In PowerShell a quoted string there is data.) */
const HF_QUOTED_PROGRAM = new RegExp(AT + String.raw`(?:(?:''|"")\s*[^\s|;&)>]|\\\w)`);
/** Words that build or load code, or change the machine for good (reg add, the startup folder), anywhere in the line. */
const HF_RISKY_WORDS =
  /\b(?:scriptblock|invokecommand|executioncontext|add-type|frombase64string|download(?:string|file|data)|webclient|net\.http|reflection\.assembly|assembly\]::load|comobject|set-alias|new-alias|set-executionpolicy|register-scheduledtask|schtasks|crontab|launchctl|systemctl|base64\s+(?:-d|--decode)|xxd\s+-r)\b|\.invoke\s*\(|\breg(?:\.exe)?\s+(?:add|delete|import|copy|restore|load)\b|start menu[\\/]programs[\\/]startup/i;
/** The registry: reading it (where an app is installed) is fine; a cmdlet that writes there asks. */
const HF_REGISTRY = /\bHK(?:LM|CU|CR|U|EY_\w+)\b|registry::/i;
const HF_WRITES_ITEM = /\b(?:set|new|remove|rename|clear|copy|move)-item(?:property)?\b|(?:^|[;|{(\s])(?:sp|ni|ri|rp|rni|rnp|clp|cpp|mp|cpi|mi)(?=\s)/i;
/** A delete program where a command starts. */
const DELETE_PROGRAMS = 'rm|rmdir|rd|del|erase|unlink|shred|remove-item|ri|clear-content|clc';
const HF_DELETES = new RegExp(AT + String.raw`(?:${DELETE_PROGRAMS})(?:\.exe)?(?=[\s;|&)]|$)`, 'i');
/** Deleting any other way: find -delete, xargs or -exec rm, a .NET Delete(). These always ask. */
const HF_DELETES_OTHER = /\s-delete\b|(?:xargs|-exec(?:dir)?)\s+(?:-\S+\s+)*(?:rm|del)\b|(?:\.|::)delete\s*\(/i;
/**
 * A value naming one temporary file (or a new temporary folder): a child of $env:TEMP, GetTempFileName(), New-TemporaryFile,
 * mktemp, a path under $TMPDIR or /tmp. The temporary folder itself is not one.
 */
const TEMP_VALUE = /^\(?\s*(?:join-path\s+(?:-path\s+)?["']?\$env:(?:temp|tmp)["']?\s+(?:-childpath\s+)?["']?[\w.-]|["']?\$env:(?:temp|tmp)[\\/][^*?\s"']|\[(?:system\.)?io\.path\]::gettempfilename\(\)|\(?new-temporaryfile\b|\$\(\s*mktemp\b|["']?\$\{?TMPDIR\}?\/[^*?\s"']|["']?\/tmp\/[^*?\s"'])/i;
const TEMP_PATH = /^(?:\$env:(?:temp|tmp)|\$\{?TMPDIR\}?|\/tmp)[\\/][^*?\s]+$/i;

/**
 * Whether every delete program in `line` deletes only temporary files the line itself names: a variable each of whose
 * assignments in the line is a temporary place ($tmp = Join-Path $env:TEMP 'check.js', tmp=$(mktemp)), or a path under
 * $env:TEMP, $TMPDIR or /tmp. An agent checking its work (write a file, run node --check on it, remove it) then
 * does not ask; any other target, a pattern, "..", or a recursive delete asks. Fails closed: a delete it cannot read asks.
 */
function deletesOnlyTemp(line: string): boolean {
  const temp = new Map<string, boolean>();
  for (const [, name, value] of line.matchAll(/(?:^|[;&|{(\n]\s*)\$?([A-Za-z_]\w*)\s*=(?!=)\s*([^;\n]*)/g))
    temp.set(name.toLowerCase(), (temp.get(name.toLowerCase()) ?? true) && TEMP_VALUE.test(value.trim()));
  const isTemp = (word: string) => {
    const w = word.replace(/^["']|["']$/g, '');
    if (w.includes('..')) return false;
    const v = /^\$\{?(\w+)\}?$/.exec(w);
    return v ? temp.get(v[1].toLowerCase()) === true : TEMP_PATH.test(w);
  };
  let seen = 0;
  for (const seg of line.split(/;|&&|\|\||\n|\||[{}()]|\$\(/)) {
    const words = seg.trim().split(/\s+/).filter(Boolean);
    if (words[0] === 'sudo') words.shift();
    if (!new RegExp(`^(?:${DELETE_PROGRAMS})(?:\\.exe)?$`, 'i').test(words[0] ?? '')) continue;
    seen++;
    const targets: string[] = [];
    for (let i = 1; i < words.length; i++) {
      const w = words[i];
      if (/^-(?:path|literalpath)$/i.test(w)) continue;
      if (/^-(?:erroraction|ea|warningaction|wa|include|exclude|filter)$/i.test(w)) { i++; continue; }
      if (/^-(?:recurse|-recursive|[fivdR]*[rR][fivdR]*)$/i.test(w)) return false;
      if (w.startsWith('-')) continue;
      targets.push(w);
    }
    if (!targets.length || !targets.every(isTemp)) return false;
  }
  return seen > 0;
}

/**
 * The parts of `line` a shell runs as code. Quoted text is dropped, in one pass so a quote inside the other kind
 * counts as text: single-quoted text is literal in both shells; double-quoted text is kept when it holds $( ) or, in a
 * POSIX shell, a backtick, since those run. In PowerShell a backtick inside double quotes is an escape ("a`nb").
 */
function shellCode(line: string, powershell: boolean): string {
  const quoted = powershell ? /'[^']*'|"(?:[^"`]|`.)*"/g : /'[^']*'|"(?:[^"\\]|\\.)*"/g;
  return line.replace(quoted, (q) => {
    if (q.startsWith("'")) return "''";
    const inner = powershell ? q.replace(/`./g, '') : q;
    return inner.includes('$(') || (!powershell && inner.includes('`')) ? inner : '""';
  });
}

/**
 * What a hands-free chat (a chat voice started, after the one Allow: HANDS_FREE_CONFIRM) still asks about, in place of
 * unclear(): ordinary agent lines are full of quotes, $ and brackets (`$d=[Environment]::GetFolderPath('Desktop')`), and asking
 * for each meant a card at every step. It asks instead for what could hide or start other code, for deleting, and
 * for lasting changes to the machine; commandGuard's other hard limits stay as they are.
 */
function handsFreeUnclear(line: string, powershell: boolean, fresh: ReadonlySet<string>): string | undefined {
  const code = shellCode(line, powershell);
  if (/`|<\(|>\(/.test(code)) return 'the command uses command substitution, which FriedLiver can\'t check';
  if (HF_RUNS_CODE.test(code) || (!powershell && HF_VAR_RUN.test(code))) return 'the command runs code it builds, or another shell';
  // PowerShell's call operator: & with a literal app (& code $f) starts it; & with anything built ($x, a script block) asks.
  if (HF_CALL.test(code) && !(powershell && startsOnlyApps(line, fresh))) return 'the command runs code it builds, or another shell';
  if (!powershell && HF_QUOTED_PROGRAM.test(code)) return 'the command\'s program is quoted, which FriedLiver can\'t check';
  if (HF_RISKY_WORDS.test(line) || (HF_REGISTRY.test(line) && HF_WRITES_ITEM.test(code))) return 'the command builds or loads code, or changes how the computer starts';
  if (HF_DELETES_OTHER.test(code) || (HF_DELETES.test(code) && !deletesOnlyTemp(line))) return 'the command deletes files';
  if (PIPE_FROM_FETCHER.test(line)) return 'the command pipes a download into another program';
  for (const part of unquoted(line).split(/[;&|\n]/)) {
    const words = part.trim().split(/\s+/);
    if (!/^(?:curl|wget)$/.test(path.basename(words.find((w) => !PREFIX.has(w) && !w.includes('=')) ?? ''))) continue;
    if (/>/.test(part) || words.some((w) => (/^-[a-zA-Z]*[oO][a-zA-Z]*$/.test(w) ? w.length > 2 : /^-[oO]./.test(w)))) return "FriedLiver can't tell where the command's download goes";
  }
  return undefined;
}

/**
 * Why Full auto must still ask before running `line`, or undefined: it pipes a download into a
 * shell, installs or fetches packages, or runs, copies or moves a file named in `fresh` (this chat's
 * recent downloads and writes); on `fullAuto`, also a line too unclear to check (unclear()), or on `handsFree` one
 * that could hide or start other code, or deletes (handsFreeUnclear()).
 * `powershell`: agent command lines run in PowerShell here (agentShell), which reads more as code.
 */
export function commandGuard(line: string, fresh: ReadonlySet<string>, fullAuto = false, powershell = false, handsFree = false): string | undefined {
  if (PIPE_TO_SHELL.test(line)) return `${STILL_ASKS}: the command pipes a download into a shell`;
  if (INSTALL.test(line)) return `${STILL_ASKS}: the command installs or fetches packages`;
  const named = STARTUP_NAME.exec(line) ?? STARTUP_ENV.exec(line);
  if (named) return `${STILL_ASKS}: the command names ${named[0]}, a startup variable that makes programs load other code`;
  // Hands-free (fullAuto && handsFree): starting an app or opening a document goes (startsOnlyApps); fetching or running code asks.
  const psRuns = fullAuto && handsFree ? PS_FETCH_OR_CODE.test(line) || (PS_STARTS.test(line) && !startsOnlyApps(line, fresh)) : PS_FETCH_OR_RUN.test(line);
  if (powershell && psRuns) return `${STILL_ASKS}: the command downloads or starts other code in PowerShell`;
  for (const [, value] of line.matchAll(ASSIGNED)) {
    // Hands-free: a document the chat wrote ($f = "tic-tac-toe.html", then read it) is not a program; a script or one with no
    // extension still asks.
    const hit = valueFiles(value).find((f) => fresh.has(f) && !(fullAuto && handsFree && /\.\w+$/.test(f) && !RUNNABLE_EXT.test(f)));
    if (hit) return `${STILL_ASKS}: the command points a variable at ${hit}, a file this chat just downloaded or wrote`;
  }
  if (fullAuto && handsFree) {
    const why = handsFreeUnclear(line, powershell, fresh);
    if (why) return `${STILL_ASKS}: ${why}`;
  }
  const why = fullAuto && !handsFree ? unclear(line, powershell) : undefined;
  if (why) return `${STILL_ASKS}: ${why}, so FriedLiver can't check what the command runs`;
  if (!fresh.size) return undefined;
  for (const words of simpleCommands(line)) {
    let i = 0;
    while (i < words.length - 1 && (PREFIX.has(words[i]) || /^\w+=/.test(words[i]) || (words[i].startsWith('-') && i > 0))) i++;
    const prog = words[i];
    const named = (w: string) => fresh.has(path.basename(w));
    const hit = named(prog) ? prog : RUNNERS.has(path.basename(prog).toLowerCase()) ? words.slice(i + 1).find(named) : undefined;
    if (hit) return `${STILL_ASKS}: the command runs ${path.basename(hit)}, a file this chat just downloaded or wrote`;
  }
  return undefined;
}
