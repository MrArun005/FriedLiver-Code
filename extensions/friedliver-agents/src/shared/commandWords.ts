// A command in plain English, for the top of its approval card (a tester's Windows run, 2026-12-17: cards showed raw
// PowerShell). "Rename 12 photos in Downloads", "Zip 3 PDFs to Desktop". Built from the common PowerShell cmdlets and
// shell verbs only; anything else gets no summary and the card shows the command as before. The exact command is
// always on the card, under "Details". Pure, for the host, the webviews and the tests.

/** The folder a path names, as a person says it: "Downloads", "Desktop", "Goa Trip"; '' for none. */
export function folderWords(raw: string | undefined): string {
  if (!raw) return '';
  let p = raw.trim().replace(/^['"]|['"]$/g, '');
  p = p.replace(/^\$(env:USERPROFILE|HOME|home)[\\/]?|^~[\\/]?/i, '');
  p = p.replace(/[\\/]+\*?[^\\/]*[*?][^\\/]*$/, '').replace(/[\\/]+$/, '');
  const last = p.split(/[\\/]/).filter(Boolean).pop() ?? '';
  return last.replace(/^\$\(.*\)$/, '');
}

const EXT_WORDS: [RegExp, string, string][] = [
  [/\.(jpe?g|png|heic|gif|webp|bmp|tiff?|raw|cr2|nef)$/i, 'photo', 'photos'],
  [/\.pdf$/i, 'PDF', 'PDFs'],
  [/\.(docx?|odt|rtf)$/i, 'document', 'documents'],
  [/\.(xlsx?|csv|ods)$/i, 'spreadsheet', 'spreadsheets'],
  [/\.(mp4|mov|mkv|avi|webm)$/i, 'video', 'videos'],
  [/\.(mp3|wav|m4a|flac|aac)$/i, 'song', 'songs'],
  [/\.txt$/i, 'text file', 'text files'],
];

/** "3 PDFs", "12 photos", "photos", "budget.csv", "2 files": what a list of paths or patterns is. */
export function filesWords(items: string[]): string {
  const names = items.map((i) => i.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
  if (!names.length) return 'files';
  const kind = EXT_WORDS.find(([re]) => names.every((n) => re.test(n)));
  const wild = names.some((n) => /[*?]/.test(n));
  if (names.length === 1 && !wild) return names[0].split(/[\\/]/).pop()!;
  if (wild) return kind ? kind[2] : 'files';
  return `${names.length} ${kind ? kind[2] : 'files'}`;
}

/** The value of a PowerShell parameter (-Path x, -Path:x), or the positional argument at `n` (0-based) when not named. */
function param(words: string[], names: string[], n?: number): string | undefined {
  for (let i = 1; i < words.length; i++) {
    const m = /^-([A-Za-z]+)(?::(.*))?$/.exec(words[i]);
    if (!m || !names.some((x) => x.toLowerCase() === m[1].toLowerCase())) continue;
    return m[2] ?? words[i + 1];
  }
  if (n === undefined) return undefined;
  const positional: string[] = [];
  for (let i = 1; i < words.length; i++) {
    if (/^-[A-Za-z]/.test(words[i])) {
      if (!/^-(Force|Recurse|WhatIf|Confirm|File|Directory|NoClobber|PassThru|r|R|f|rf|fr|v|p)$/i.test(words[i])) i++;
      continue;
    }
    positional.push(words[i]);
  }
  return positional[n];
}

/** Splits a command into words, quotes kept together. */
function split(seg: string): string[] {
  return seg.match(/(?:"[^"]*"|'[^']*'|[^\s"'])+/g) ?? [];
}

const list = (v: string | undefined) => (v ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const where = (folder: string, word: string) => (folder ? ` ${word} ${folder}` : '');

/** The plain-English line for a command, or undefined when FriedLiver can't say it plainly. */
export function commandSummary(line: string): string | undefined {
  const segs = line.split(/\s*(?:\||;|&&|\n)\s*/).map(split).filter((w) => w.length);
  if (!segs.length) return undefined;
  const cmd = (w: string[]) => w[0].replace(/^&\s*/, '').toLowerCase();
  // A listing piped into an action: what was listed is what it acts on.
  const listing = segs.find((w) => /^(get-childitem|gci|ls|dir)$/.test(cmd(w)));
  const listed = listing ? { what: filesWords(list(param(listing, ['Filter']) ?? param(listing, ['Include']) ?? ([param(listing, ['Path', 'LiteralPath'], 0)].find((p) => p && /[*?]/.test(p)) ?? '*')).map((p) => p.split(/[\\/]/).pop()!)), folder: folderWords(param(listing, ['Path', 'LiteralPath'], 0)) } : undefined;
  for (const w of segs) {
    const c = cmd(w);
    switch (c) {
      case 'compress-archive': {
        const src = list(param(w, ['Path', 'LiteralPath'], 0));
        const dst = param(w, ['DestinationPath'], 1);
        return `Zip ${src.length ? filesWords(src) : (listed?.what ?? 'files')}${where(folderWords(dst ? dst.replace(/[\\/][^\\/]*$/, '') : ''), 'to')}`;
      }
      case 'expand-archive':
        return `Unzip ${filesWords(list(param(w, ['Path', 'LiteralPath'], 0)))}${where(folderWords(param(w, ['DestinationPath'], 1)), 'to')}`;
      case 'zip':
        return `Zip ${filesWords(w.slice(2).filter((x) => !x.startsWith('-')))}`;
      case 'unzip':
        return `Unzip ${filesWords(w.slice(1).filter((x) => !x.startsWith('-')).slice(0, 1))}`;
      case 'rename-item':
      case 'ren': {
        const path = param(w, ['Path', 'LiteralPath'], 0);
        if (listed) return `Rename ${listed.what}${where(listed.folder, 'in')}`;
        const to = param(w, ['NewName'], 1);
        return `Rename ${filesWords(list(path))}${to && !to.startsWith('{') && !to.startsWith('$') ? ` to ${to.replace(/^['"]|['"]$/g, '')}` : ''}`;
      }
      case 'move-item':
      case 'mv':
      case 'move':
      case 'copy-item':
      case 'cp':
      case 'copy': {
        const verb = /^(copy-item|cp|copy)$/.test(c) ? 'Copy' : 'Move';
        let src = list(param(w, ['Path', 'LiteralPath'], 0));
        let dst = param(w, ['Destination'], 1);
        // The shell's own (cp a b dir): every operand but the last is a source.
        if (!/-item$/.test(c) && !param(w, ['Destination'])) {
          const ops = w.slice(1).filter((x) => !x.startsWith('-'));
          if (ops.length >= 2) [src, dst] = [ops.slice(0, -1), ops.at(-1)];
        }
        const what = listed && !src.length ? listed.what : filesWords(src);
        return `${verb} ${what}${where(folderWords(dst), 'to')}`;
      }
      case 'remove-item':
      case 'rm':
      case 'del':
      case 'erase':
      case 'rmdir': {
        const src = param(w, ['Path', 'LiteralPath'], 0);
        return `Delete ${listed && !src ? listed.what : filesWords(list(src))}`;
      }
      case 'new-item':
      case 'mkdir':
      case 'md': {
        const path = param(w, ['Path', 'Name'], 0) ?? '';
        const folder = c !== 'new-item' || /^directory$/i.test(param(w, ['ItemType', 'Type']) ?? '');
        const name = path.replace(/^['"]|['"]$/g, '').split(/[\\/]/).filter(Boolean).pop() ?? '';
        const parent = folderWords(path.replace(/^['"]|['"]$/g, '').replace(/[\\/][^\\/]+[\\/]?$/, ''));
        return `Create ${folder ? 'the folder' : 'the file'} ${name || 'here'}${where(parent !== name ? parent : '', 'in')}`;
      }
      case 'set-content':
      case 'add-content':
      case 'out-file': {
        const path = param(w, ['Path', 'LiteralPath', 'FilePath'], 0);
        return `${c === 'add-content' ? 'Add to' : 'Write'} ${filesWords(list(path))}`;
      }
      case 'import-csv':
        if (segs.some((x) => /^(sort-object|sort)$/.test(cmd(x)))) return `Sort ${filesWords(list(param(w, ['Path', 'LiteralPath'], 0)))}`;
        break;
      case 'invoke-webrequest':
      case 'iwr':
      case 'curl':
      case 'wget':
        return 'Download a file from the internet';
      case 'start-process':
      case 'start':
      case 'invoke-item':
      case 'ii':
        return `Open ${filesWords(list(param(w, ['FilePath', 'Path'], 0)))}`;
      case 'git': {
        const sub = w[1];
        const words: Record<string, string> = { status: 'See what changed in the repository', diff: 'See the changes', log: 'See the history', commit: 'Commit the changes', push: 'Push the commits', pull: 'Pull the latest changes', clone: 'Copy a repository', checkout: 'Switch branches', switch: 'Switch branches', add: 'Stage the changes' };
        if (sub && words[sub]) return words[sub];
        break;
      }
    }
  }
  if (listing && segs.length === 1) return `List ${listed!.what}${where(listed!.folder, 'in')}`;
  return undefined;
}
