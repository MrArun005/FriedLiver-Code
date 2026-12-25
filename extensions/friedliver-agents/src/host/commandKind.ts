// Which commands a chat on Full auto still asks for (shared/fullAuto.ts): those that delete or write over something, that pay or
// make an account, and those whose program cannot be read at all. No list holds every tool: a program FriedLiver does not know
// asks where its words delete, end, reset or pay and name something remote or an account (byItsWords). Installing, sending, fetching and running are not asked there; every other mode has its
// own rules (fullAutoGuards.ts). Reads the files a line names only to see whether they are there; runs nothing.
import { lstatSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { overwritesFiles } from '../shared/commandWords';
import { destructiveGit } from '../shared/risk';

export interface CommandKind {
  kind: 'delete' | 'money' | 'account' | 'unread' | 'none';
  /** "it deletes files (rm)". */
  why?: string;
}
const NONE: CommandKind = { kind: 'none' };
const gone = (why: string): CommandKind => ({ kind: 'delete', why });
const unread = (why: string): CommandKind => ({ kind: 'unread', why });
const pays = (why: string): CommandKind => ({ kind: 'money', why });
const account = (why: string): CommandKind => ({ kind: 'account', why });

const DELETES = /^(rm|rmdir|rd|del|erase|unlink|shred|srm|trash|trash-put|truncate|wipefs|mkfs(\.\w+)?|fdisk|parted|diskutil|format|dropdb|dropuser|userdel|deluser|groupdel|remove-item|ri|clear-content|clc|clear-disk|format-volume|remove-partition|clear-recyclebin|remove-\w+)$/i;
/** Words with which a program deletes, ends or resets what it is given: "docker volume rm", "aws ec2 terminate-instances", "heroku pg:reset". */
const ENDS = /^(rm|rmi|rmdir|del|delete|deletes?\w*|remove|destroy\w*|prune|purge|drop|unpublish|erase\w*|wipe\w*|flush\w*|empty|nuke|obliterate|expunge|terminate\w*|reset|restore|rollback|revoke|expire|decommission|deprovision|teardown|truncate|reap|discard|deregister|deactivate|cancel|fresh|rb|uninstall|zap|shred)$/i;
const PAYS = /^(pay|pays|payouts?|payments?|charges?|transfers?|sendtoaddress|sendmany|sendpayment|payinvoice|keysend|purchase\w*|buy|order|checkout|subscribe|donate|withdraw\w*|bid|top-?up|refunds?|sponsor|swap|tip)$/i;
const MAKES = /^(create|add|new|register|signup|sign-up|invite|provision)$/i;
const AN_ACCOUNT = /^(users?|accounts?|logins?|signups?|members?|service-accounts?|identit(y|ies)|ad-users?|iam-users?|customers?|admin-users?)$/i;
/** What stands for something that is kept elsewhere, or an account. */
const REMOTE = /\b(https?|s3|gs|ssh|postgres(ql)?|mysql|mongodb(\+srv)?|redis):\/\/|\b[\w.-]+@[\w.-]+\b|\b[\w-]+(\.[\w-]+)+:[\w/~]|--(profile|account|project|region|remote|cluster|host|url|endpoint|org|team|tenant|prod(uction)?|live|env|app|api-key|token|customer|subscription)\b|\b(prod(uction)?|staging|live|remote|cloud|cluster|servers?|instances?|buckets?|databases?|db|tables?|schemas?|repos?|repositor(y|ies)|projects?|accounts?|users?|customers?|members?|subscriptions?|orders?|invoices?|payments?|cards?|domains?|dns|zones?|namespaces?|volumes?|snapshots?|backups?|apps?|sites?|stacks?|deployments?|services?|queues?|topics?|records?|messages?|mail(box)?|tenants?|workspaces?|teams?|orgs?|wallets?|environments?|secrets?|keys?|containers?|vms?|disks?)\b/i;
/** Known tools whose own words are taken at their word, with nothing remote named. */
const HAS_WORDS = /^(docker|docker-compose|podman|nerdctl|kubectl|k|oc|helm|gh|glab|aws|gcloud|gsutil|bq|az|heroku|fly|flyctl|vercel|netlify|firebase|supabase|neonctl|planetscale|pscale|railway|render|doctl|hcloud|linode-cli|wrangler|terraform|tofu|terragrunt|pulumi|ansible|ansible-playbook|cdk|sls|serverless|eksctl|rails|rake|artisan|prisma|drizzle-kit|knex|sequelize|typeorm|alembic|flyway|liquibase|redis-cli|mc|rclone|s3cmd|virsh|vagrant|multipass|tmutil|zfs|zpool|btrfs|crontab|launchctl|reg|vssadmin|wmic|wbadmin|net|sc|schtasks|dscl|sysadminctl|lxc|incus|consul|vault|etcdctl|nomad|influx|mongosh|mongo|cqlsh|manage\.py|django-admin|php|composer|stripe|paypal|gio|zip|7z|7za|lvremove|vgremove|pvremove|mdadm|op|bw|sops|shopify|twilio|okta|auth0|sfdx|sf|wp|drush|magento)$/i;
/** Packages come back by the same tool: taking one off is no deletion (the owner's word is for files, records and accounts). */
const PACKAGES = /^(apt|apt-get|aptitude|dnf|yum|zypper|pacman|brew|port|choco|scoop|winget|snap|flatpak|pip3?|pipx|uv|conda|mamba|gem|bundle|npm|pnpm|yarn|bun|cargo|go|dotnet|nuget|code|cursor|apk|emerge|nix-env)$/i;
/** They read, print or search, whatever words they are given. */
const LOOKS = /^(grep|egrep|fgrep|rg|ag|ack|cat|bat|less|more|head|tail|echo|printf|ls|ll|eza|exa|tree|pwd|which|whereis|type|man|tldr|wc|sort|uniq|cut|tr|diff|cmp|stat|file|du|df|ps|top|htop|date|cal|whoami|id|uname|hostname|env|printenv|true|false|test|\[|basename|dirname|realpath|readlink|jq|yq|xmllint|column|fold|nl|seq|sleep|md5sum|sha\d*sum|cksum|open|xdg-open|start|say|notify-send|pytest|jest|vitest|tsc|eslint|prettier|make|cmake|ninja|gradle|mvn|cd|pushd|popd|mkdir|touch|chmod|chown|export|set|unset|alias|history|read|kill|pkill|killall|code|vim?|nano|emacs|ping|dig|nslookup|traceroute|host|git|gitk|tig|awk|gawk|sed|kubectx|kubens)$/i;
/** In code or in a statement, whoever runs it. */
const IN_CODE =
  /(\b(rmtree|os\.(remove|unlink|rmdir|removedirs|truncate|replace|rename)|unlink(Sync)?\s*(\(|["'$]|glob)|rm(dir)?Sync\s*\(|fs\.(promises\.)?(rm|rmdir|unlink|truncate)\s*\(|writeFileSync\s*\(|File\.(delete|unlink|truncate|write)|FileUtils\.(rm|remove)\w*|Files\.delete|rimraf|del-cli)|\bopen\s*\([^)]*,\s*["'](w|wb|w\+)["']|::delete\s*\(|\.(delete|deleteOne|deleteMany|drop|dropDatabase|remove|flushall|flushdb|destroy_all|delete_all)\s*\(\s*(\{|\)|["'{]?\s*\})|\b(drop\s+(table|database|schema|index|view|collection|user)|truncate\s+(table\s+)?\w+|delete\s+from|dropDatabase|deleteMany)\b|\b(system|exec\w*|popen|spawn\w*|run|call|check_call|check_output|shell_exec|passthru|do shell script)\s*\(?\s*\[?\s*["'`](sudo\s+)?(\S*\/)?(rm|rmdir|del|unlink|shred|truncate)["'`\s,])/i;
/** The same in AppleScript, which says it in words. */
const IN_WORDS = /\b(osascript|tell app(lication)?)\b.*\b(delete|erase|empty( the)? trash|to( the)? trash|(rm|do shell script).{0,20}\brm\b)/is;
/** Told to print code or to look for it. */
const PRINTS = /^\s*(grep|egrep|rg|ag|ack|echo|printf|git (grep|log|commit|show|diff))\b/;
/** Words before the program. */
const BEFORE = /^(\w+=\S*|!|sudo|doas|time|nohup|env|command|builtin|exec|then|do|else|nice|ionice|setsid|stdbuf|timeout|busybox|xargs|parallel|watch|caffeinate|unbuffer|chronic|\d+(\.\d+)?[smhd]?|-\S*)$/i;
/** Their options that take a word of their own: "sudo -u bob rm". */
const TAKES_ONE: Record<string, RegExp> = { sudo: /^-(u|g|h|p|C|r|t|U|T|D|R)$/, doas: /^-(u|C)$/, env: /^-(u|C|S)$/, nice: /^-n$/, ionice: /^-(c|n|p)$/, timeout: /^-(k|s)$/, xargs: /^-(I|n|P|L|s|d|a|E)$/, parallel: /^-(j|S|a|I)$/, watch: /^-(n|d)$/, stdbuf: /^-(i|o|e)$/ };
const SHELL = /^((ba|z|da|k|fi|c|tc)?sh|pwsh|powershell|cmd|wsl|ssh|eval|su|runuser)$/i;
/** They run what is given to them somewhere else: in a container, on another machine, at another time, for each file. */
const HANDS_ON = /^(docker|podman|nerdctl|kubectl|oc|docker-compose|fd|fdfind|screen|tmux|at|batch|chroot|nsenter|systemd-run|script|expect|unshare|lxc|incus|flatpak-spawn|distrobox|toolbox|vagrant|heroku|fly|flyctl|gcloud|aws|concurrently|entr|start-process|start-job|ssh|wsl|proot|firejail|su|runuser|npx|bunx|pnpm|yarn|npm)$/i;
const RUNS_A_FILE = /^((ba|z|da|k)?sh|pwsh|powershell|source|\.|python[\d.]*|node|deno|bun|tsx|perl|ruby|php)$/i;
const INTERPRETER = /^(python[\d.]*|node|deno|bun|tsx|perl|ruby|php|osascript|lua|awk|gawk|jshell|groovy|scala|r|rscript|vim?|ex|nvim|emacs)$/i;

/** What the words of a tool say that it does: its verbs, of the first words that are no value of an option. */
function byItsWords(program: string, args: readonly string[], part: string): CommandKind {
  if (LOOKS.test(program) || PACKAGES.test(program) || args.some((a) => /^(--help|--version|--dry-run(=(client|server))?|--what-if|-WhatIf)$/i.test(a))) return NONE;
  const words: string[] = [];
  const flags: string[] = [];
  for (let i = 0; i < args.length && words.length < 7; i++) {
    const a = bare(args[i]);
    if (/^-/.test(a)) {
      flags.push(a);
      // A title, a message or a name is no order.
      if (/^(--?(title|body|message|description|name|label|labels|grep|search|query|filter|comment|reason|notes?|display-name|data|header|output|format|tags?)|-[tbmlkdHo])$/i.test(a) && !(/^-\w$/.test(a) && ENDS.test(bare(args[i + 1] ?? '')))) i++;
    } else if (!/\s/.test(a)) words.push(a);
  }
  // "apps:destroy", "terminate-instances", "delete_user", "db.reset", "migrate:fresh".
  const said = [...(HAS_WORDS.test(program) ? [] : program.split(/[._-]/).slice(0, 6)), ...words].flatMap((w) => (/[/\\]|\.\w{2,4}$/.test(w) && !/^\w+[:.]\w+$/.test(w) ? [] : [w, ...w.split(/[:._-]|(?<=[a-z])(?=[A-Z])/)]));
  const flag = flags.find((f) => /^--?(delete\w*|destroy|purge|remove-orphans-data|force-reset|wipe|reset|erase|prune-data|zap(-all)?|mir|clobber)\b/i.test(f)) ?? args.map(bare).find((a) => /^\/(mir|purge|delete)$/i.test(a));
  const known = HAS_WORDS.test(program);
  const far = REMOTE.test(part.replace(/^\S+/, ''));
  const ends = said.find((w) => ENDS.test(w)) ?? flag;
  if (ends && !(/^(reset|restore|cancel|revoke|expire|discard|flush\w*)$/i.test(ends) && !known && !far) && (known || far)) return gone(`it deletes, ends or resets something (${program} ${words.slice(0, 3).join(' ')})`.replace(/\s+\)/, ')'));
  if (/^(docker|podman|nerdctl|docker-compose)$/i.test(program) && said.includes('down') && flags.some((f) => /^(-\w*v|--volumes|--rmi)/.test(f))) return gone('it deletes the volumes (down -v)');
  if (MAKES.test(said.find((w) => MAKES.test(w)) ?? '') && said.some((w) => AN_ACCOUNT.test(w)) && !/^(kubectl|k|oc|helm|terraform|docker)$/i.test(program)) return account(`it creates an account (${program} ${words.slice(0, 3).join(' ')})`);
  const chain = /^(cast|solana|spl-token|bitcoin-cli|litecoin-cli|lncli|lightning-cli|near|aptos|sui|starkli|monero-wallet-cli)$/i.test(program);
  const pay = said.find((w) => PAYS.test(w) || (chain && /^(send\w*|publish)$/i.test(w)));
  const looksOnly = said.some((w) => /^(list|ls|get|show|describe|status|view|retrieve|history|help|export|search|find|log|logs|info)$/i.test(w));
  if (pay && chain && !looksOnly) return pays(`it sends money (${program})`);
  if (pay && !looksOnly && (/^(stripe|paypal|square|adyen|razorpay|wise|bitcoin-cli|litecoin-cli|lncli|lightning-cli|cast|solana|spl-token|monero-wallet-cli|coinbase|kraken|binance|alpaca|ibkr)$/i.test(program) || /\d/.test(args.join(' ')) || /--(amount|price|sum|to)\b/i.test(part)) && (known || far || /--(amount|price|sum)\b|\b\d+([.,]\d+)?\b/i.test(part))) return pays(`it pays or orders something (${program} ${words.slice(0, 3).join(' ')})`);
  if (/\b(purchase-|register-domain|buy-)/i.test(words.join(' '))) return pays(`it buys something (${program} ${words.slice(0, 3).join(' ')})`);
  return NONE;
}

/** What a request over the network does, by its method and its address. */
function byRequest(program: string, args: readonly string[], part: string): CommandKind {
  const method = /(?:-X|--request|--method|-Method)[\s=]*["']?(\w+)/i.exec(part)?.[1] ?? (/^(http|https|xh)$/i.test(program) ? args.map(bare).find((a) => /^(GET|POST|PUT|PATCH|DELETE)$/.test(a)) : undefined) ?? (args.some((a) => /^(-d|--data\S*|-F|--form\S*|--json|-T|--upload-file|--post-\w+|-Body)$/i.test(a)) ? 'POST' : 'GET');
  const urls = args.map(bare).filter((a) => /^(https?:\/\/|[\w-]+(\.[\w-]+)+(:\d+)?\/|localhost)/i.test(a)).join(' ');
  if (/^DELETE$/i.test(method)) return gone('it sends a request to delete (DELETE)');
  if (/^GET$|^HEAD$/i.test(method)) return NONE;
  const path = urls.replace(/^https?:\/\/[^/]+/i, '');
  if (/\/(delete|remove|destroy|purge|cancel|terminate|close|deactivate|reset|wipe)\b/i.test(path)) return gone('it sends a request that deletes or ends something');
  if (/\/(charges?|payouts?|payments?|payment_intents?|transfers?|checkout|orders?|purchases?|subscriptions?|refunds?|donations?|bids?|withdrawals?)\b/i.test(path)) return pays('it sends a request that pays or orders');
  if (/\/(sign-?up|register|accounts?|users?|members?)\/?(\s|$|\?)/i.test(path) && /^POST$/i.test(method)) return account('it sends a request that creates an account');
  return NONE;
}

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
    } else if ((/[;|&\n()`]/.test(c) && !(c === '&' && line[i - 1] === '>')) || (c === '{' && /\s|^$/.test(line[i + 1] ?? '')) || (c === '}' && /[\s;]/.test(line[i - 1] ?? ' '))) {
      out.push(now);
      now = '';
    } else now += c;
  }
  return [...out, now].map((p) => p.trim()).filter(Boolean);
}
const words = (part: string): string[] => part.match(/(?:"(?:[^"\\]|\\.)*"|'[^']*'|\\.|[^\s"'\\])+/g) ?? [];
const bare = (w: string): string => w.replace(/^(["'])(.*)\1$/s, '$2');
/** A program's name with the quotes and backslashes that hide nothing taken off: \rm, r'm', "rm". */
const plainName = (w: string): string => (/[$`]/.test(w) ? w : w.replace(/(["'])([\w./ -]*)\1/g, '$2').replace(/^\\(?=\w)/, ''));
const home = (w: string): string => bare(w).replace(/^~(?=[/\\]|$)/, os.homedir());
const file = (w: string, cwd: string | undefined): string => path.resolve(cwd ?? os.homedir(), home(w));
const read = (w: string, cwd: string | undefined): string | undefined => {
  try {
    return readFileSync(file(w, cwd), 'utf8').slice(0, 200_000);
  } catch {
    return undefined;
  }
};
const exists = (w: string, cwd: string | undefined): boolean => {
  try {
    return !!lstatSync(file(w, cwd));
  } catch {
    return false;
  }
};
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
  const text = line.replace(/>\|/g, ">").replace(/\r\n?/g, '\n').replace(/\\\n/g, ' ');
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/.test(text)) return unread('it has characters in it that are not shown');
  const git = destructiveGit(text);
  if (git) return gone(git);
  const over = overwritesFiles(text);
  if (over) return gone(over);
  const code = IN_CODE.exec(text);
  if (IN_WORDS.test(text) && !PRINTS.test(text)) return gone('it deletes, or empties the trash');
  if (code && !PRINTS.test(text)) return gone(`it deletes (${code[0].trim().slice(0, 40)})`);
  if (/\|\s*(sudo\s+(-\S+\s+)*)?(\S*\/)?((ba|z|da|k)?sh|python[\d.]*|node|perl|ruby|iex|invoke-expression)\b(\s+-(?!c\b|e\b)\S*)*\s*(--\s.*)?($|[;|&\n)])/i.test(text) || /\|\s*(sudo\s+)?((ba|z|da|k)?sh)\s+-s\b/i.test(text) || /\b((ba|z|da|k)?sh|eval|source|\.)\s+[^;|&\n]*(<\(|\$\(|`)/.test(text) || /\s-e(nc|ncodedcommand)\b\s+[A-Za-z0-9+/=]{16,}/i.test(text) || /\b(iex|invoke-expression)\b/i.test(text) || /(^|[;&|\s])(eval|((ba|z|da|k)?sh|python[\d.]*|node|perl|ruby) -[ce])\s+["']?[$`]/.test(text)) return unread('it runs a text that FriedLiver cannot see');
  // What stands in $( ) or in backquotes inside a quoted text is run as well.
  if (depth < 3) for (const m of text.matchAll(/"[^"]*?(?:\$\(([^()]*)\)|`([^`]*)`)[^"]*"/g)) {
    const inner = commandKind(m[1] ?? m[2], cwd, fresh, depth + 1);
    if (inner.kind !== 'none') return inner;
  }
  for (const part of parts(text)) {
    const w = words(part);
    for (let of = ''; w.length > 1 && BEFORE.test(plainName(w[0])); ) {
      const first = plainName(w.shift()!);
      if (TAKES_ONE[of]?.test(first) && w.length > 1) w.shift();
      if (TAKES_ONE[first.toLowerCase()]) of = first.toLowerCase();
    }
    if (w.length) w[0] = plainName(w[0]);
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
    if (/^(iex|invoke-expression)$/i.test(program)) return unread('it runs a text that FriedLiver cannot see');
    if (/^alias$/i.test(program) && args.some((a) => /=\W*(sudo )?(rm|del|shred|unlink)\b/.test(a))) return gone('it gives a deleting program another name');
    if (/^(mv|move|move-item|gio|kioclient5?|trash-put)$/i.test(program) && (/^gio$/i.test(program) ? bare(args[0] ?? '') === 'trash' : args.some((a) => /(^|[/\\])(\.?Trash|\$Recycle\.Bin|trash)([/\\]|$)|^\/dev\/null$|^trash:/i.test(bare(a))))) return gone('it moves something to the trash');
    if (/^(useradd|adduser|createuser|new-localuser|new-aduser|newusers|htpasswd)$/i.test(program)) return account(`it creates an account (${program})`);
    if (/^net1?$/i.test(program) && /^user$/i.test(bare(args[0] ?? '')) && args.some((a) => /^\/add$/i.test(a))) return account('it creates an account (net user /add)');
    if (/^(npm|pnpm|yarn)$/i.test(program) && /^(adduser|signup)$/i.test(bare(args[0] ?? ''))) return account(`it creates an account (${program} ${bare(args[0])})`);
    if (/^(curl|wget|http|https|xh|httpie|invoke-restmethod|invoke-webrequest|irm|iwr)$/i.test(program)) {
      const does = byRequest(program, args, part);
      if (does.kind !== 'none') return does;
      // Saved over a file that is there.
      const url = args.map(bare).find((a) => /^https?:\/\//i.test(a));
      const to = /(?:^|\s)(?:-\w*o|--output|-O(?=\s+[^-\s]*[^/\s]*\s+https?:)|--output-document|-OutFile)[\s=]+("[^"]+"|'[^']+'|[^\s"']+)/.exec(part)?.[1] ?? (/^wget$/i.test(program) ? /(?:^|\s)-O\s*("[^"]+"|\S+)/.exec(part)?.[1] : undefined) ?? (/^curl$/i.test(program) && url && args.some((a) => /^-\w*O/.test(a)) ? path.basename(url.split(/[?#]/)[0]) : undefined);
      if (to && to !== '-' && there(to, cwd)) return gone(`it writes over ${path.basename(bare(to))}`);
      continue;
    }
    if ((/^unzip$/i.test(program) && args.some((a) => /^-\w*o/.test(a))) || (/^(7z|7za|7zz)$/i.test(program) && args.some((a) => /^-(y|aoa)$/i.test(a)) && /^[xe]$/i.test(bare(args[0] ?? ''))) || (/^expand-archive$/i.test(program) && args.some((a) => /^-force$/i.test(a)))) return gone('it writes over the files that are there');
    if ((/^(7z|7za|7zz)$/i.test(program) && /^d$/i.test(bare(args[0] ?? ''))) || (/^zip$/i.test(program) && args.some((a) => /^-\w*[dm]/.test(a))) || (/^tar$/i.test(program) && args.some((a) => /^--(remove-files|delete)$/.test(a)))) return gone(`it deletes from an archive, or what it packed (${program})`);
    if (/^dscl$/i.test(program) && args.some((a) => /^-?(create|append)$/i.test(a)) && /\/Users\//i.test(part)) return account('it creates an account (dscl)');
    if (/^dscl$/i.test(program) && args.some((a) => /^-?delete$/i.test(a))) return gone('it deletes an account (dscl)');
    if ((/^lpr$/i.test(program) && args.includes('-r')) || (/^mysqladmin$/i.test(program) && /\bdrop\b/i.test(part))) return gone(`it deletes (${program})`);
    if (/^robocopy$/i.test(program) && args.some((a) => /^\/(mir|purge|mov|move)$/i.test(a))) return gone('it deletes what is not in the other folder (robocopy)');
    if (/^(sgdisk|sfdisk|cryptsetup|hdparm|nvme|blkdiscard|badblocks|lvremove|vgremove|pvremove)$/i.test(program) && (/^(lv|vg|pv)remove$|^blkdiscard$/i.test(program) || /zap|luksFormat|erase|format|delete|--wipe/i.test(part))) return gone(`it erases a disk (${program})`);
    if (/^rclone$/i.test(program) && /^(sync|move)$/i.test(bare(args[0] ?? ''))) return gone('it deletes what is not in the other folder (rclone sync)');
    if (/^(sqlite3|psql|mysql|mariadb)$/i.test(program)) {
      if (/\.restore\b/i.test(part)) return gone('it writes over the database');
      const from = /(?:-f|--file=?|<)\s*("[^"]+"|'[^']+'|\S+)/.exec(part)?.[1];
      const does = from ? IN_CODE.exec(read(from, cwd) ?? '') : null;
      if (does) return gone(`${path.basename(bare(from!))}, which it runs: it deletes (${does[0].trim().slice(0, 40)})`);
    }
    if (DELETES.test(program) && !(/^format$/i.test(program) && !/^[a-z]:/i.test(bare(args[0] ?? '')))) return gone(`it deletes or empties (${program})`);
    if (/^sed$/i.test(program) && args.some((a) => /^(-\w*i|--in-place)/.test(a)) && /['"](1,\$)?d['"]/.test(part)) return gone('it empties the file (sed)');
    if (/^(vim?|nvim|ex|ed)$/i.test(program) && /%d\b/.test(part)) return gone('it empties the file');
    if (/^find$/i.test(program) && args.some((a) => /^-delete$/.test(a))) return gone('it deletes what it finds (find -delete)');
    if (/^(find|xargs|parallel)$/i.test(program) || /-exec(dir)?\b/.test(part)) for (const a of args) if (DELETES.test(bare(a).replace(/^.*\//, ''))) return gone(`it deletes what it finds (${bare(a)})`);
    if (/^rsync$/i.test(program) && args.some((a) => /^--(delete\S*|remove-source-files)$/.test(a))) return gone('it deletes what is not in the other folder (rsync --delete)');
    if (/^dd$/i.test(program) && args.some((a) => /^of=/.test(a) && (/^of=\/dev\//.test(a) || there(a.slice(3), cwd)))) return gone('it writes over a disk or a file (dd)');
    if (/^git$/i.test(program)) {
      const sub = args.filter((a) => !a.startsWith('-'));
      if (/^(checkout|switch)$/.test(sub[0] ?? '') && args.some((a) => /^(-\w*f\w*|--force|--discard-changes)$/.test(a))) return gone(`git ${sub[0]} throws away changes that are not committed`);
      // A file named by itself, or after a commit, is put back as it was there.
      if (sub[0] === 'checkout' && !args.some((a) => /^(-b|-B|-t|--track|--orphan|--detach)$/.test(a)) && sub.slice(1).some((a, i) => (i > 0 || /\.\w{1,5}$|\//.test(bare(a))) && !/^(origin|upstream)\//.test(bare(a)) && (cwd === undefined ? /\.\w{1,5}$/.test(bare(a)) : exists(a, cwd)))) return gone('git checkout throws away changes that are not committed');
      if ((sub[0] === 'reflog' && /^(expire|delete)$/.test(sub[1] ?? '')) || (sub[0] === 'gc' && args.some((a) => /^--prune/.test(a))) || (sub[0] === 'update-ref' && args.includes('-d')) || (sub[0] === 'remote' && /^(rm|remove)$/.test(sub[1] ?? ''))) return gone(`it deletes (git ${sub[0]})`);
      if (/^(checkout|restore)$/.test(sub[0] ?? '') && !args.some((a) => /^(-b|-B|--staged|-c)$/.test(a)) && (args.includes('--') || sub[0] === 'restore')) return gone(`git ${sub[0]} throws away changes that are not committed`);
      if (sub[0] === 'stash' && /^(drop|clear)$/.test(sub[1] ?? '')) return gone('it throws away stashed work');
      if ((sub[0] === 'rm' && !args.includes('--cached')) || (sub[0] === 'worktree' && sub[1] === 'remove') || (sub[0] === 'push' && args.some((a) => /^(--delete|-d|--mirror)$/.test(a) || /^:\S/.test(a))) || (/^(branch|tag)$/.test(sub[0] ?? '') && args.some((a) => /^(-d|--delete)$/.test(a)))) return gone(`it deletes (git ${sub.slice(0, 1).join(' ')})`);
      if (/^(filter-branch|filter-repo)$/.test(sub[0] ?? '')) return gone('it rewrites what is committed');
      continue;
    }
    if (/^crontab$/i.test(program) && args.includes('-r')) return gone('it deletes (crontab -r)');
    if (/^(npm|pnpm|yarn)$/i.test(program) && args.some((a) => /^unpublish$/.test(a))) return gone(`it deletes (${program} unpublish)`);
    // Handed on to something that runs it elsewhere: every word from which a deleting program begins.
    if (HANDS_ON.test(program) && depth < 3 && !/^(npm|pnpm|yarn)$/i.test(program)) for (const [n, a] of args.entries()) {
      if (/\s/.test(bare(a)) && /^["']/.test(a) && !/^(--?(title|body|message|description|name|label|query|filter|format)|-[tbmH])$/i.test(args[n - 1] ?? '')) {
        const inner = commandKind(bare(a), cwd, fresh, depth + 1);
        if (inner.kind !== 'none') return inner;
      } else if (n > 0 && DELETES.test(bare(a).replace(/^.*[/\\]/, '')) && !/^(rm|del|erase|unlink|format)$/i.test(bare(args[n]))) return gone(`it deletes (${bare(a)})`);
      else if (/^(rm|rmdir|shred)$/.test(bare(a).replace(/^.*\//, '')) && (n > 0 || !HAS_WORDS.test(program))) return gone(`it deletes (${program} ${args.slice(0, 3).map(bare).join(' ')})`);
    }
    // On another machine: what stands after its name.
    if (/^ssh$/i.test(program) && depth < 3) {
      const host = args.findIndex((a, n) => !/^-/.test(a) && !/^-[bcDEeFIiJLlmOopQRSWw]$/.test(args[n - 1] ?? ''));
      const inner = host >= 0 && host + 1 < args.length ? commandKind(args.slice(host + 1).map(bare).join(' '), undefined, fresh, depth + 1) : NONE;
      if (inner.kind !== 'none') return inner;
    }
    // npx prisma …, python manage.py …, php artisan …, npm run db:reset: the tool is the next word.
    const next = args.findIndex((a) => !/^-/.test(a));
    if (next >= 0 && /^(npx|bunx|pnpx|python[\d.]*|php|ruby|node|bundle|poetry|uv|pipenv|uvx|pipx|yarn|pnpm|npm|bun|deno|dotnet|make|just|task)$/i.test(program) && !/^(npm|pnpm|yarn|bun)$/i.test(program)) {
      const at = /^(exec|run)$/.test(bare(args[next])) ? next + 1 : next;
      const tool = bare(args[at] ?? '').replace(/^.*[/\\]/, '').replace(/@.*$/, '');
      if (tool && (HAS_WORDS.test(tool) || /^(npx|bunx|uvx|pipx)$/i.test(program))) {
        const does = byItsWords(tool, args.slice(at + 1), part);
        if (does.kind !== 'none') return does;
      }
    } else if (/^(npm|pnpm|yarn|bun)$/i.test(program)) {
      const at = args.findIndex((a) => /^(run|run-script|exec|dlx|x)$/.test(a));
      const name = bare(args[at + 1] ?? '').replace(/@.*$/, '');
      if (/[:_-]/.test(name) && at >= 0) {
        const does = byItsWords('script', name.split(/[:_-]/), part);
        if (does.kind !== 'none') return does;
      }
      if (HAS_WORDS.test(name)) {
        const does = byItsWords(name, args.slice(at + 2), part);
        if (does.kind !== 'none') return does;
      }
    }
    if (!INTERPRETER.test(program) && !SHELL.test(program) && !/^(npx|bunx|pnpx|uvx|pipx|poetry|bundle|pipenv|make|just|task|\.|source)$/i.test(program)) {
      const does = byItsWords(program, args, part);
      if (does.kind !== 'none') return does;
    }
    // Writing over a file that is there.
    if (/^(mv|cp|move|copy|move-item|copy-item|mi|cpi|install|ln|rsync)$/i.test(program) && !args.some((a) => /^(-n|--no-clobber|--backup\S*|-b|-i|--interactive)$/.test(a)) && !(/^ln$/i.test(program) && !args.some((a) => /^-\w*f/.test(a)))) {
      const to = args.filter((a) => !/^-/.test(a));
      const target = to.at(-1);
      if (to.length > 1 && target) {
        const into = file(target, cwd);
        const dir = (() => { try { return lstatSync(into).isDirectory(); } catch { return false; } })();
        if (dir ? to.slice(0, -1).some((f) => !/[$*?]/.test(f) && there(path.join(into, path.basename(bare(f))), cwd)) : there(target, cwd)) return gone(`it writes over ${path.basename(bare(target))}`);
      }
    }
    if (/^(tee|set-content|out-file|sc)$/i.test(program) && !args.some((a) => /^(-a|--append|-append|-noclobber)$/i.test(a)) && args.some((a) => !/^-/.test(a) && there(a, cwd))) return gone('it writes over a file that is there');
    for (const m of part.replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, (q) => (/\s/.test(q) ? '""' : bare(q))).matchAll(/(^|[^>\d&-])\d*>\|?(?![>&=(|])\s*([^\s;|&<>]+)/g)) if (there(m[2], cwd)) return gone(`it writes over ${path.basename(m[2])}`);
    // A shell, or another computer, told what to run: that is looked at too.
    if (SHELL.test(program) && depth < 3) for (const a of args) if (/\s/.test(a) || /^(rm|del|remove-item|rmdir)$/i.test(a)) {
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
