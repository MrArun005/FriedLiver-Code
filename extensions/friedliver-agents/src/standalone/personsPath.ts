// Where the person's own programs are (Claude, Codex): an app opened from the Dock, a menu or the Start menu has a bare
// PATH, and the person's own shell knows more. On Windows there is no such shell: PATH is the person's own, and npm's and
// Claude's own folders are looked in as well.
import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const MARKED = /@@(.*)@@/;

function shellPath(shell: string): Promise<string> {
  return new Promise((resolve) => {
    const child = execFile(shell, ['-ilc', 'printf "\\n@@%s@@" "$PATH"'], { timeout: 5000, encoding: 'utf8' }, (_err, text) => resolve(MARKED.exec(text ?? '')?.[1] ?? ''));
    child.stdin?.end();
  });
}

export async function personsPath(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env, home = os.homedir(), ask = shellPath): Promise<string> {
  const win = platform === 'win32';
  const at = win ? path.win32 : path.posix;
  const now = (env.PATH ?? env.Path ?? '').split(at.delimiter);
  const more = win
    ? [env.APPDATA && at.join(env.APPDATA, 'npm'), at.join(home, '.local', 'bin'), env.LOCALAPPDATA && at.join(env.LOCALAPPDATA, 'pnpm'), env.LOCALAPPDATA && at.join(env.LOCALAPPDATA, 'Volta', 'bin'), at.join(home, '.bun', 'bin'),
      env.ProgramFiles && at.join(env.ProgramFiles, 'nodejs')]
    : [...(platform === 'darwin' ? ['/opt/homebrew/bin'] : []), '/usr/local/bin', at.join(home, '.local', 'bin'), at.join(home, '.npm-global', 'bin'), ...(platform === 'linux' ? ['/snap/bin'] : [])];
  const shell = env.SHELL && at.isAbsolute(env.SHELL) ? env.SHELL : platform === 'darwin' ? '/bin/zsh' : '/bin/bash';
  const said = win ? [] : (await ask(shell)).split(':');
  return [...new Set([...said, ...now, ...more].filter((d): d is string => !!d && at.isAbsolute(d)))].join(at.delimiter);
}
