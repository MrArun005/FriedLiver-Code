// Every page and state of hers on a real screen, a picture of each: node test/pictures.js <folder> [name…]
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { setTimeout: wait } = require('timers/promises');
const electron = require('electron');
const screen = require('./screen');

const ALL = ['rest', 'listening', 'talking', 'off', 'type', 'busy', 'said', 'sent', 'acked', 'needs', 'idle', 'working', 'done', 'trouble', 'pay', 'delete', 'allow', 'question', 'form', 'held', 'settings', 'models', 'welcome']
  .map((n) => `${n}-dark`).concat('idle-light', 'done-light', 'pay-light', 'question-light', 'settings-light', 'models-light');

async function main() {
  const [to = 'shots', ...names] = process.argv.slice(2);
  fs.mkdirSync(to, { recursive: true });
  const app = path.join(__dirname, '..');
  for (const name of names.length ? names : ALL) {
    const data = fs.mkdtempSync(path.join(os.tmpdir(), 'maya-picture-'));
    const p = spawn(electron, [app, ...(process.platform === 'linux' ? ['--no-sandbox'] : []), '--picture', name, '--data', data], { stdio: ['ignore', 'ignore', 'pipe'] });
    let said = '';
    p.stderr.on('data', (d) => { said += d; });
    await wait(process.platform === 'win32' ? 4500 : 3000);
    if (p.exitCode !== null) throw new Error(`${name} ended by itself (${p.exitCode})\n${said}`);
    screen(path.join(to, `${name}.png`));
    const gone = new Promise((r) => p.once('exit', r));
    p.kill();
    await gone;
    fs.rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    if (/Uncaught|TypeError|ReferenceError|Refused to/.test(said)) throw new Error(`${name}:\n${said}`);
    console.log(name);
  }
}
main().catch((err) => { console.error(err); process.exit(1); });
