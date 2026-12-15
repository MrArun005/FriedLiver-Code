// Runnable logic checks for the cross-platform Companion. No framework: node test/run.js, exits non-zero on failure.
const assert = require('assert');
const os = require('os'), fs = require('fs'), path = require('path');
const c = require('../src/characters.js');
const { Vault, siteHost } = require('../src/vault.js');

const files = ['thor.svg', 'thor-run.svg', 'Hulk.png', 'hulk-run.gif', 'fun-run.png', 'clip.mp4'];
assert.deepStrictEqual(files.filter((f) => c.isRunPicture(f, files)), ['thor-run.svg', 'hulk-run.gif']);
assert.strictEqual(c.runFileFor('thor.svg', files), 'thor-run.svg');
assert.strictEqual(c.runFileFor('fun-run.png', files), null, 'a run picture has no run picture of its own');
assert.strictEqual(c.displayName('spider-man_2.png'), 'Spider Man 2');
assert.strictEqual(c.id('Hulk.PNG'), 'hulk');

assert.strictEqual(siteHost('https://mail.google.com/x'), 'mail.google.com');
assert.strictEqual(siteHost('www.Example.com/login'), 'example.com');

const fakeSafe = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from('v' + s), decryptString: (b) => b.toString().slice(1) };
const file = path.join(os.tmpdir(), `vault-ci-${process.pid}.json`);
const v = new Vault(file, fakeSafe);
v.add({ site: 'mail.google.com', username: 'me@gmail.com', password: 's3cret' });
v.add({ site: 'google.com', username: 'other', password: 'p2' });
assert.strictEqual(v.password(v.entries[0].id), 's3cret', 'decrypts to the saved password');
assert.strictEqual(v.matches('mail.google.com')[0].username, 'me@gmail.com', 'exact host first');
assert.strictEqual(v.matches('mail.google.com').length, 2, 'parent domain matches too');
assert.strictEqual(v.list()[0].password, undefined, 'the list never carries a password');
v.add({ site: 'mail.google.com', username: 'me@gmail.com', password: 'changed' });
assert.strictEqual(v.entries.length, 2, 'the same site+user updates, not duplicates');
assert.strictEqual(v.password(v.entries.find((e) => e.username === 'me@gmail.com').id), 'changed');
fs.unlinkSync(file);

// ---- alive: the shelf, timers, what it says, what is playing, a dragged region ----
const a = require('../src/alive.js');
const abs = (n) => path.join(os.tmpdir(), n);
const sh = new a.Shelf();
assert.strictEqual(sh.addFiles([abs('one.txt'), abs('two.png')]), 2);
assert.strictEqual(sh.addFiles([abs('two.png'), abs('three.pdf'), 'relative.txt']), 1, 'a later drop adds only what is new, and only real paths');
assert.strictEqual(sh.addText('  hello   there  '), true);
assert.strictEqual(sh.addText('hello there'), true, 'different text is a different thing');
assert.strictEqual(sh.addText('  hello   there  '), false, 'the same text twice is kept once');
assert.strictEqual(sh.addText('   '), false);
assert.deepStrictEqual(sh.files(), [abs('one.txt'), abs('two.png'), abs('three.pdf')], 'files stay in the order they came');
assert.strictEqual(sh.items.find((i) => i.kind === 'text').name, 'hello there');
sh.remove(sh.items[0].id);
assert.strictEqual(sh.files().length, 2);
const again = new a.Shelf(JSON.parse(JSON.stringify(sh)));
assert.deepStrictEqual(again.files(), sh.files(), 'the files come back after a restart');
assert.strictEqual(again.items.some((i) => i.kind === 'text'), false, 'text is never written to disk');
again.prune((p) => p.endsWith('.png'));
assert.deepStrictEqual(again.files(), [abs('two.png')], 'a file that is gone leaves the shelf');
const full = new a.Shelf();
full.addFiles(Array.from({ length: a.SHELF_MAX + 5 }, (_, i) => abs(`f${i}`)));
assert.strictEqual(full.items.length, a.SHELF_MAX);

assert.strictEqual(a.remaining(25 * 60_000), '25:00');
assert.strictEqual(a.remaining(59_001), '1:00');
assert.strictEqual(a.remaining(3_723_000), '1:02:03');
assert.strictEqual(a.remaining(-5), '0:00');
assert.strictEqual(a.minutesLabel(1), '1 minute');
assert.strictEqual(a.minutesLabel(60), '1 hour');
assert.strictEqual(a.greeting(9), 'Good morning');
assert.strictEqual(a.greeting(19), 'Good evening');

assert.strictEqual(a.batteryLine({ level: 0.25, charging: false }, { level: 0.2, charging: false }), 'Battery at 20% — plug me in');
assert.strictEqual(a.batteryLine({ level: 0.2, charging: false }, { level: 0.19, charging: false }), null, 'said once, not at every percent');
assert.strictEqual(a.batteryLine({ level: 0.11, charging: false }, { level: 0.1, charging: false }), 'Battery at 10% — plug me in');
assert.strictEqual(a.batteryLine({ level: 0.3, charging: false }, { level: 0.15, charging: true }), null, 'not while it charges');
assert.strictEqual(a.batteryLine(null, { level: 0.15, charging: false }), 'Battery at 15% — plug me in', 'started already low');

assert.deepStrictEqual(a.mprisPlayers("(['org.freedesktop.DBus', ':1.5', 'org.mpris.MediaPlayer2.spotify', 'org.mpris.MediaPlayer2.vlc'],)"), ['org.mpris.MediaPlayer2.spotify', 'org.mpris.MediaPlayer2.vlc']);
const getAll = "({'PlaybackStatus': <'Playing'>, 'Metadata': <{'mpris:trackid': <objectpath '/t/1'>, 'xesam:title': <'Don\\'t Stop'>, 'xesam:artist': <['Fleetwood Mac', 'x']>}>, 'Volume': <1.0>},)";
assert.deepStrictEqual(a.mprisTrack(getAll), { title: "Don't Stop", artist: 'Fleetwood Mac', playing: true });
assert.strictEqual(a.trackLine(a.mprisTrack(getAll)), "Don't Stop — Fleetwood Mac");
assert.strictEqual(a.mprisTrack("({'PlaybackStatus': <'Paused'>, 'Metadata': <{'xesam:title': <\"Say \\\"hi\\\"\">}>},)").title, 'Say "hi"');
assert.strictEqual(a.mprisTrack('Error: no such name'), null);

assert.deepStrictEqual(a.cropRect({ x: 10, y: 20, width: 100, height: 50 }, 2, { width: 1000, height: 800 }), { x: 20, y: 40, width: 200, height: 100 });
assert.deepStrictEqual(a.cropRect({ x: 450, y: 390, width: 100, height: 50 }, 2, { width: 1000, height: 800 }), { x: 900, y: 780, width: 100, height: 20 }, 'kept inside the picture');
assert.strictEqual(a.cropRect({ x: 5, y: 5, width: 1, height: 1 }, 1, { width: 100, height: 100 }), null, 'a click is not a region');
assert.strictEqual(a.cropRect(null, 1, { width: 100, height: 100 }), null);
assert.strictEqual(a.inAny({ x: 5, y: 5 }, [{ x: 0, y: 0, width: 10, height: 10 }]), true);
assert.strictEqual(a.inAny({ x: 15, y: 5 }, [{ x: 0, y: 0, width: 10, height: 10 }]), false);

// ---- powers, a throw, a stroll, the editor's agents ----
assert.strictEqual(a.powerFor('thor'), 'lightning');
assert.strictEqual(a.powerFor('thunder'), 'lightning');
assert.strictEqual(a.powerFor('Spider-Man_2'), 'web');
assert.strictEqual(a.powerFor('hulk'), 'smash');
assert.strictEqual(a.powerFor('iron-man'), 'beam');
assert.strictEqual(a.powerFor('captain-america'), 'shield');
assert.strictEqual(a.powerFor('escape'), 'sparkle', '"cap" inside a word is not the Captain');
assert.strictEqual(a.powerFor('panda'), 'sparkle');

let thrown = { x: 100, y: 300, vx: 900, vy: 400 };
let top = 0, steps = 0;
while (!thrown.resting && steps < 2000) { thrown = a.fall(thrown, 1 / 60, 500); top = Math.max(top, thrown.y); steps++; assert.ok(thrown.x >= 0 && thrown.x <= 500 && thrown.y >= 0, 'it never leaves the screen'); }
assert.ok(thrown.resting && thrown.y === 0 && thrown.vx === 0, 'it comes to rest on the floor');
assert.ok(top > 300, 'thrown upward, it rises first');
assert.ok(steps > 30 && steps < 600, `and that takes a moment, not forever (${steps} steps)`);
assert.deepStrictEqual(a.fall({ x: 10, y: 0, vx: 0, vy: 0 }, 1 / 60, 500), { x: 10, y: 0, vx: 0, vy: 0, resting: true });
const up = a.fall({ x: 10, y: 395, vx: 0, vy: 2000 }, 1 / 60, 500, 400);
assert.ok(up.y === 400 && up.vy < 0, 'it comes off the ceiling');

assert.strictEqual(a.strollTarget(0, 1000, () => 0.5), 500);
assert.strictEqual(a.strollTarget(500, 1000, () => 0.5), 1000, 'never a shuffle on the spot: the far side');
assert.strictEqual(a.strollTarget(900, 1000, () => 0.9), 0);
assert.strictEqual(a.strollTarget(5, 0, Math.random), 0);

const feedText = (pid, chats) => JSON.stringify({ version: 1, pid, updatedAt: 1, chats });
const live = (pid) => pid === 7;
const chatsA = a.readFeeds([feedText(7, [{ id: 'a', title: 'Fix login', agent: 'Claude', status: 'working' }]), feedText(8, [{ id: 'z', title: 'Gone', agent: 'Codex', status: 'working' }]), 'not json', '{"version":2}'], live);
assert.deepStrictEqual(chatsA, [{ id: '7:a', title: 'Fix login', agent: 'Claude', status: 'working', ask: '' }], 'only a live editor window, only a feed it understands');
assert.deepStrictEqual(a.readFeeds([feedText(7, [{ id: 'a', status: 'approved' }, { id: 5, status: 'done' }, null])], live), [], 'a chat it cannot make sense of is left out');
const chatsB = a.readFeeds([feedText(7, [{ id: 'a', title: 'Fix login', agent: 'Claude', status: 'needs-you', ask: 'Run npm test\n\u0007' }])], live);
assert.deepStrictEqual(a.feedNews(chatsA, chatsB), [{ kind: 'needs-you', text: 'Claude needs you: Run npm test' }]);
assert.deepStrictEqual(a.feedNews(chatsB, chatsB), [], 'said once');
const chatsC = a.readFeeds([feedText(7, [{ id: 'a', title: 'Fix login', agent: 'Claude', status: 'done' }])], live);
assert.deepStrictEqual(a.feedNews(chatsB, chatsC), [{ kind: 'done', text: 'Claude finished: Fix login' }]);
assert.deepStrictEqual(a.feedNews([], chatsC), [], 'a chat already done when the Companion starts is not news');
assert.deepStrictEqual(a.feedNews([], chatsB).length, 1, 'one already waiting is');
assert.strictEqual(a.statusMark('needs-you'), '● Needs you');

// ---- reaching into other apps: connections, shortcuts, the window list ----
const r = require('../src/reach.js');
const cons = new r.Connections([{ key: 'antigravity.exe', name: 'Antigravity' }, { key: 'antigravity.exe', name: 'Again' }, { key: '' }, null, { key: 'notes', focusKeys: 'ctrl+l', submit: 'none' }, { key: 'bad', focusKeys: 'ctrl+nonsense', submit: 'launch' }]);
assert.deepStrictEqual(cons.all.map((c) => c.key), ['antigravity.exe', 'notes', 'bad'], 'an app is connected once; nonsense is not a connection');
assert.deepStrictEqual(cons.get('bad'), { key: 'bad', name: 'bad', focusKeys: '', pasteKeys: '', submit: 'enter' }, 'settings it cannot read fall back');
assert.strictEqual(cons.update('antigravity.exe', { submit: 'ctrl+enter', focusKeys: ' Ctrl + L ' }), true);
assert.strictEqual(cons.update('antigravity.exe', { focusKeys: 'ctrl+' }), false, 'a shortcut it cannot read is refused');
assert.strictEqual(cons.update('antigravity.exe', { submit: 'whatever' }), false);
assert.deepStrictEqual(new r.Connections(JSON.parse(JSON.stringify(cons))).get('antigravity.exe'), { key: 'antigravity.exe', name: 'Antigravity', focusKeys: 'Ctrl + L', pasteKeys: '', submit: 'ctrl+enter' }, 'they come back after a restart');
assert.deepStrictEqual(r.pasteCombo(cons.get('antigravity.exe')), { key: 'v', ctrl: true, shift: false, alt: false }, 'Ctrl+V unless the app has its own');
assert.strictEqual(cons.update('antigravity.exe', { pasteKeys: 'shift+insert' }), true);
assert.strictEqual(r.toXdotool(r.pasteCombo(cons.get('antigravity.exe'))), 'shift+Insert', 'a terminal pastes its own way');
assert.strictEqual(r.toSendKeys(r.pasteCombo(cons.get('antigravity.exe'))), '+{INSERT}');
assert.strictEqual(cons.update('antigravity.exe', { pasteKeys: 'paste please' }), false);
cons.remove('notes');
assert.strictEqual(cons.get('notes'), null);

assert.deepStrictEqual(r.parseCombo('ctrl+shift+l'), { key: 'l', ctrl: true, shift: true, alt: false });
assert.deepStrictEqual(r.parseCombo('Cmd + Return'), { key: 'enter', ctrl: true, shift: false, alt: false }, 'written the Mac way, read the Windows way');
assert.strictEqual(r.parseCombo('ctrl'), null);
assert.strictEqual(r.parseCombo('a+b'), null);
assert.strictEqual(r.parseCombo(''), null);
assert.strictEqual(r.toSendKeys(r.parseCombo('ctrl+shift+l')), '^+l');
assert.strictEqual(r.toSendKeys(r.parseCombo('enter')), '{ENTER}');
assert.strictEqual(r.toSendKeys(r.parseCombo('ctrl+enter')), '^{ENTER}');
assert.strictEqual(r.toSendKeys(r.parseCombo('alt+f4')), '%{F4}');
assert.strictEqual(r.toSendKeys(r.parseCombo('ctrl+[')), '^{[}', 'a character SendKeys reads as a command goes in braces');
assert.strictEqual(r.toXdotool(r.parseCombo('ctrl+shift+l')), 'ctrl+shift+l');
assert.strictEqual(r.toXdotool(r.parseCombo('ctrl+enter')), 'ctrl+Return');
assert.strictEqual(r.toXdotool(r.parseCombo('ctrl+/')), 'ctrl+slash');
assert.strictEqual(r.submitCombo('none'), null);
assert.strictEqual(r.defaultPaste('gnome-terminal-server Gnome-terminal', 'linux'), 'ctrl+shift+v', 'a terminal on Linux pastes its own way');
assert.strictEqual(r.defaultPaste('claude-code XTerm', 'linux'), 'shift+insert');
assert.strictEqual(r.defaultPaste('antigravity ide Antigravity IDE', 'linux'), '');
assert.strictEqual(r.defaultPaste('windowsterminal.exe', 'win32'), '', 'Windows Terminal takes Ctrl+V');
assert.deepStrictEqual(r.submitCombo('ctrl+enter'), { key: 'enter', ctrl: true, shift: false, alt: false });

const wins = r.parseWindows(JSON.stringify([
  { id: 1001, pid: 50, app: 'Antigravity.exe', title: 'project-one — Antigravity' },
  { id: '0x02a00003', pid: 50, app: 'Antigravity.exe', title: 'project-two — Antigravity' },
  { id: 7, pid: 99, app: 'Companion.exe', title: 'our own window' },
  { id: 8, pid: 60, app: 'notepad.exe', title: '   ' },
  { id: 'rm -rf', pid: 61, app: 'evil.exe', title: 'x' },
  { id: 9, pid: 62, app: 'notepad.exe', title: 'notes.txt\n- Notepad' },
]), 99);
assert.deepStrictEqual(wins.map((w) => [w.id, w.app, w.title]), [['1001', 'antigravity.exe', 'project-one — Antigravity'], ['0x02a00003', 'antigravity.exe', 'project-two — Antigravity'], ['9', 'notepad.exe', 'notes.txt - Notepad']], 'our own windows, untitled ones and ids that are not ids are left out');
assert.deepStrictEqual(r.parseWindows(JSON.stringify({ id: 5, pid: 1, app: 'one.exe', title: 'Only one' }), 0).length, 1, 'PowerShell prints a single window as a bare object');
assert.deepStrictEqual(r.parseWindows('not json', 0), []);
assert.deepStrictEqual(r.openApps(wins), [{ key: 'antigravity.exe', name: 'Antigravity', count: 2 }, { key: 'notepad.exe', name: 'Notepad', count: 1 }]);
assert.strictEqual(r.prettyName('agent-chat'), 'Agent Chat');
assert.deepStrictEqual(r.windowLabels([{ title: 'same' }, { title: 'same' }, { title: 'x'.repeat(60) }]), ['same', 'same (2)', 'x'.repeat(47) + '…']);
assert.strictEqual(r.cleanPrompt('  fix the login page \n'), 'fix the login page');
assert.strictEqual(r.cleanPrompt('  \n'), null);
assert.strictEqual(r.cleanPrompt('x'.repeat(50_001)), null);

// ---- the window list on Linux, as wmctrl prints it: a class can hold spaces ----
const ros = require('../src/reach-os.js');
const listed = ros.parseWmctrl([
  '0x00600004  0 5761   antigravity ide.Antigravity IDE  vm shop - Antigravity IDE - Claude Code',
  '0x00c0000c  0 5611   claude-code.XTerm     vm api - Claude Code',
  '0x00200003 -1 100    panel.Panel  vm Top Panel',
  '0x00a00008  0 5405   untitled.Untitled  vm',
  'garbage',
].join('\n'), 'vm');
assert.deepStrictEqual(listed, [
  { id: '0x00600004', pid: 5761, app: 'antigravity ide', label: 'Antigravity IDE', title: 'shop - Antigravity IDE - Claude Code' },
  { id: '0x00c0000c', pid: 5611, app: 'claude-code', label: 'XTerm', title: 'api - Claude Code' },
  { id: '0x00a00008', pid: 5405, app: 'untitled', label: 'Untitled', title: '' },
], 'a class with a space in it stays whole; panels are left out');
const seenWins = r.parseWindows(JSON.stringify(listed), 0);
assert.deepStrictEqual(r.openApps(seenWins), [{ key: 'antigravity ide', name: 'Antigravity IDE', count: 1 }, { key: 'claude-code', name: 'XTerm', count: 1 }], 'named as the app names itself');
assert.strictEqual(ros.parseWmctrl('0x01  0 7 app.App  otherhost A title', 'vm')[0].title, 'A title', 'a window from another computer is still read');

// ---- hearing from Claude Code: its settings, what a hook says, which window it is ----
const h = require('../src/claude-hooks.js');
const cmd = h.hookCommand('/home/me/.friedliver/companion/friedliver-companion-hook.sh', 'linux');
assert.strictEqual(cmd, "sh '/home/me/.friedliver/companion/friedliver-companion-hook.sh'");
assert.ok(h.hookCommand('C:\\Users\\me\\.friedliver\\companion\\friedliver-companion-hook.ps1', 'win32').startsWith('powershell -NoProfile'));
assert.ok(h.hookScript('/home/me/it\'s/events', 'linux').includes("d='/home/me/it'\\''s/events'"), 'a quote in the folder name cannot end the script\'s string');
const mine = { model: 'opus', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'say done' }] }], PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'audit' }] }] } };
assert.strictEqual(h.hasHooks(mine), false);
const withOurs = h.addHooks(mine, cmd);
assert.strictEqual(h.hasHooks(withOurs), true);
assert.strictEqual(withOurs.model, 'opus', 'the rest of the settings is left alone');
assert.deepStrictEqual(withOurs.hooks.Stop[0], mine.hooks.Stop[0], 'your own hooks stay, first');
assert.deepStrictEqual(withOurs.hooks.PreToolUse, mine.hooks.PreToolUse);
assert.strictEqual(h.addHooks(withOurs, cmd).hooks.Stop.length, 2, 'added once, however often it is asked');
assert.deepStrictEqual(h.removeHooks(withOurs), mine, 'taken out again, the settings are as they were');
assert.deepStrictEqual(h.removeHooks(h.addHooks({}, cmd)), {}, 'and nothing is left behind in empty settings');
assert.deepStrictEqual(h.addHooks(null, cmd).hooks.Notification.length, 1);

assert.strictEqual(h.summarise('## Done\n\n**Fixed** the `total()` bug.\n\n```js\nconst a = 1;\n```\n- added a test\n- see [the docs](https://x.y)'), 'Done Fixed the total() bug. (code) · added a test · see the docs');
const long = h.summarise('First sentence here. ' + 'word '.repeat(80), 60);
assert.ok(long.length <= 61 && long.endsWith('…'), long);
assert.strictEqual(h.summarise('One. Two is the second sentence and it runs on for a good while longer than that.', 40), 'One. Two is the second sentence and it…', 'cut at a word when no sentence ends late enough');
assert.strictEqual(h.summarise('The first sentence is long enough to keep. The second one is cut off somewhere here.', 60), 'The first sentence is long enough to keep.');

const stop = JSON.stringify({ hook_event_name: 'Stop', cwd: '/home/me/code/shop/', session_id: 's1', stop_hook_active: false, last_assistant_message: 'Added a **dark mode** toggle.' });
assert.deepStrictEqual(h.parseEvent(stop), { kind: 'done', project: 'shop', cwd: '/home/me/code/shop/', session: 's1', text: 'Added a dark mode toggle.', full: 'Added a dark mode toggle.' });
const longAnswer = h.parseEvent(JSON.stringify({ hook_event_name: 'Stop', cwd: '/x/shop', last_assistant_message: 'Sentence one is here. '.repeat(40) }));
assert.ok(longAnswer.text.length <= 241 && longAnswer.full.length > 600 && longAnswer.full.startsWith(longAnswer.text.replace(/…$/, '')), 'a few lines to show, more to open up to');
assert.deepStrictEqual(h.parseEvent('\uFEFF' + stop).project, 'shop', 'a byte-order mark from Windows is ignored');
assert.strictEqual(h.parseEvent(JSON.stringify({ hook_event_name: 'Stop', cwd: '/x', stop_hook_active: true })), null, 'kept going by a hook, it has not finished');
assert.deepStrictEqual(h.parseEvent(JSON.stringify({ hook_event_name: 'Notification', cwd: 'C:\\code\\api', message: 'Claude needs your permission to use Bash' })).kind, 'needs-you');
assert.strictEqual(h.parseEvent(JSON.stringify({ hook_event_name: 'PreToolUse', cwd: '/x' })), null);
assert.strictEqual(h.parseEvent(JSON.stringify({ hook_event_name: 'Notification', cwd: '/x/shop', message: 'Claude is waiting for your input' })), null, 'idle after finishing is not news: the answer already came');
assert.strictEqual(h.parseEvent('not json'), null);
assert.strictEqual(h.parseEvent(JSON.stringify({ hook_event_name: 'Stop' })), null);

const open = [{ id: '1', app: 'firefox', title: 'shop docs - Firefox' }, { id: '2', app: 'antigravity', title: 'shop - Antigravity' }, { id: '3', app: 'antigravity', title: 'blog - Antigravity' }];
assert.strictEqual(h.windowFor({ project: 'shop' }, open, ['antigravity']).id, '2', 'the connected app\'s window before another that happens to say the name');
assert.strictEqual(h.windowFor({ project: 'shop' }, open).id, '1');
assert.strictEqual(h.windowFor({ project: 'api' }, open, ['antigravity']), null);
assert.deepStrictEqual(h.chipLabels(['shop - Claude Code', 'blog - Claude Code', 'api - Claude Code']), ['shop', 'blog', 'api']);
assert.deepStrictEqual(h.chipLabels(['only one - Antigravity']), ['only one - Antigravity']);
assert.deepStrictEqual(h.chipLabels(['alpha', 'beta']), ['alpha', 'beta']);
assert.deepStrictEqual(h.chipLabels(['main.rs — shop', 'lib.rs — shop']), ['main.rs', 'lib.rs']);

// The menu as data: numbered for the drawn menu, bare for the system's.
const mm = require('../src/menu-model.js');
let ran = null;
const tpl = [{ label: 'A', glyph: 'bell', type: 'checkbox', checked: true, click: (i) => { ran = i.checked; } }, { type: 'separator' }, null,
  { label: 'B', glyph: 'send', submenu: [{ label: 'B1', click: () => { ran = 'b1'; }, toolTip: 'tip' }, { label: 'note', enabled: false }] }];
const numbered = mm.number(tpl);
assert.deepStrictEqual(numbered.items, [{ id: 1, label: 'A', type: 'checkbox', enabled: true, checked: true, glyph: 'bell' }, { type: 'separator' },
  { id: 2, label: 'B', type: 'submenu', enabled: true, checked: false, glyph: 'send', items: [{ id: 3, label: 'B1', type: 'normal', enabled: true, checked: false, tip: 'tip' }, { id: 4, label: 'note', type: 'normal', enabled: false, checked: false }] }]);
assert.deepStrictEqual([...numbered.handlers.keys()], [1, 3]);
numbered.handlers.get(1).click({ checked: false }); assert.strictEqual(ran, false);
numbered.handlers.get(3).click({}); assert.strictEqual(ran, 'b1');
assert.strictEqual(JSON.stringify(mm.native(tpl)).includes('glyph'), false);
assert.strictEqual(mm.native(tpl)[2].submenu[0].label, 'B1');
const area = { x: 0, y: 0, width: 1280, height: 760 };
assert.deepStrictEqual(mm.place({ x: 950, y: 640, width: 120, height: 150 }, area, 296, 400), { x: 648, y: 352, width: 296, height: 400 }, 'to the left, foot level with the character');
assert.strictEqual(mm.place({ x: 40, y: 640, width: 120, height: 150 }, area, 296, 400).x, 166, 'to the right when the left has no room');
assert.deepStrictEqual(mm.place({ x: 950, y: 640, width: 120, height: 150 }, area, 296, 2000), { x: 648, y: 8, width: 296, height: 744 }, 'never taller than the screen');

// ---- voice: what goes to the editor, which window, what comes back, the speech helper's lines ----
const vo = require('../src/voice.js');
const wireLine = (t) => { assert.ok(t.endsWith('\n') && !t.slice(0, -1).includes('\n'), 'one line'); return JSON.parse(t); };
assert.deepStrictEqual(wireLine(vo.wire.hello('ab'.repeat(24), 'companion-win')), { v: 1, type: 'hello', token: 'ab'.repeat(24), client: 'companion-win' });
assert.deepStrictEqual(wireLine(vo.wire.partial('w1-1', 3, 'open\nTextEdit\u0007  and "type"\u2028hello')), { v: 1, type: 'partial', utterance: 'w1-1', seq: 3, text: 'open TextEdit and "type" hello' });
assert.strictEqual(wireLine(vo.wire.final('w1-1', 4, 'x')).type, 'final');
assert.deepStrictEqual(wireLine(vo.wire.cancel('w1-1')), { v: 1, type: 'cancel', utterance: 'w1-1' });
assert.strictEqual(wireLine(vo.wire.typed('y'.repeat(5000))).text.length, vo.MAX_TEXT, 'cut to what the editor takes');
assert.deepStrictEqual(vo.parseReply('{"v":1,"type":"started","agent":"Claude","text":"open notes"}'), { type: 'started', agent: 'Claude', text: 'open notes' });
assert.deepStrictEqual(vo.parseReply('{"v":1,"type":"sent","text":"and then","into":"queue"}'), { type: 'sent', text: 'and then', into: 'queue' });
for (const bad of ['{"v":1,"type":"sent","text":"x","into":"elsewhere"}', '{"v":2,"type":"stopped"}', '{"v":1,"type":"approve"}', 'junk', '[1]', '{"v":1}']) assert.strictEqual(vo.parseReply(bad), null, bad);
assert.strictEqual(vo.sayReply({ type: 'started', agent: 'Claude', text: 'open notes' }), 'Claude is on it: open notes');
assert.strictEqual(vo.sayReply({ type: 'sent', text: 'x', into: 'turn' }), 'Added to the running request');
assert.strictEqual(vo.sayReply({ type: 'error', message: 'Open a folder first.' }), 'Open a folder first.');
const linkText = (pid, focusedAt, over = {}) => JSON.stringify({ version: 1, pid, address: `\\\\.\\pipe\\friedliver-voice-${pid}-ab12`, token: 'cd'.repeat(24), focusedAt, workspace: 'shop', ...over });
const picked = vo.pickLink([linkText(10, 5), linkText(11, 9), linkText(12, 99), 'junk', linkText(13, 50, { token: 'short' }), linkText(14, 70, { address: 'C:\\anything.exe' }), linkText(15, 80, { address: '/home/me/.friedliver/companion/voice-15.sock' })], (pid) => pid !== 12);
assert.strictEqual(picked.pid, 15, 'the live window most recently in front, a Linux socket too');
assert.strictEqual(vo.pickLink([linkText(10, 5), linkText(11, 9)], () => true).pid, 11);
assert.strictEqual(vo.pickLink([linkText(10, 5)], () => false), null, 'a window whose process is gone is not talked to');
assert.strictEqual(vo.pickLink([linkText(14, 1, { address: 'C:\\anything.exe' })], () => true), null, 'only a FriedLiver pipe or socket');
const nextId = vo.utteranceIds('k9');
const ids = [nextId(), nextId(), vo.utteranceIds()()];
assert.notStrictEqual(ids[0], ids[1]);
for (const id of ids) assert.match(id, /^[A-Za-z0-9_-]{1,40}$/);
assert.deepStrictEqual(vo.support('win32'), { ok: true });
assert.deepStrictEqual(vo.support('linux'), { ok: false, why: "Voice isn't available on Linux yet" });
assert.strictEqual(vo.voiceShortcut(undefined), 'Control+Alt+Space', 'hold Ctrl+Alt+Space by default');
assert.strictEqual(vo.voiceShortcut('Alt+Shift+Space'), 'Alt+Shift+Space');
assert.strictEqual(vo.voiceShortcut('off'), '');
assert.strictEqual(vo.voiceShortcut('F13'), 'Control+Alt+Space', 'only the offered ones');
const longWords = vo.tail('word '.repeat(60) + 'and then reply to her', 40);
assert.ok(longWords.startsWith('…') && longWords.endsWith('reply to her') && longWords.length <= 40, longWords);
assert.deepStrictEqual(vo.parseHelperLine('{"partial":"open text\\u0007 edit"}'), { kind: 'partial', text: 'open text edit' });
assert.deepStrictEqual(vo.parseHelperLine('{"final":""}'), { kind: 'final', text: '' });
assert.deepStrictEqual(vo.parseHelperLine('{"level":3}'), { kind: 'level', level: 1 });
assert.deepStrictEqual(vo.parseHelperLine('{"released":true}'), { kind: 'released' });
assert.deepStrictEqual(vo.parseHelperLine('{"ready":true,"recognizer":"Microsoft Speech Recognizer 8.0","culture":"en-US"}'), { kind: 'ready', recognizer: 'Microsoft Speech Recognizer 8.0', culture: 'en-US' });
assert.deepStrictEqual(vo.parseHelperLine('{"error":"no mic","code":"audio"}'), { kind: 'error', code: 'audio', message: 'no mic' });
assert.deepStrictEqual(vo.parseHelperLine('{"error":"x","code":"rm -rf"}').code, 'recognition');
for (const bad of ['', 'junk', '{}', '{"level":"loud"}', '[]']) assert.strictEqual(vo.parseHelperLine(bad), null, bad);
assert.strictEqual(vo.heard('Open text edit and type hello.', 'open TextEdit and type hello'), true);
assert.strictEqual(vo.heard('close the window', 'open TextEdit and type hello'), false);
const vw = require('../src/voice-win.js');
assert.ok(vw.PS_SCRIPT.includes('System.Speech') && vw.PS_SCRIPT.includes('DictationGrammar'), 'the desktop recognizer, on the PC');
assert.ok(!/Invoke-Expression|iex\b|\$\(\$/i.test(vw.PS_SCRIPT), 'the helper runs nothing it is given');
assert.ok(vw.PS_SCRIPT.includes('AppendDictation') && vw.PS_SCRIPT.includes('"commands"') && vw.PS_SCRIPT.includes('Priority'), 'a weighted command grammar beside dictation');
assert.deepStrictEqual(vo.parseHelperLine('{"partial":"open text added","confidence":0.42}'), { kind: 'partial', text: 'open text added', confidence: 0.42 });
assert.deepStrictEqual(vo.parseHelperLine('{"final":"x","confidence":7}'), { kind: 'final', text: 'x', confidence: 1 });
assert.deepStrictEqual(vo.parseHelperLine('{"final":"x","confidence":"high"}'), { kind: 'final', text: 'x' });
assert.deepStrictEqual(vo.parseHelperLine('{"phrase":"open TextEdit","grammar":"commands","confidence":0.9}'), { kind: 'phrase', text: 'open TextEdit', grammar: 'commands', confidence: 0.9 });
assert.deepStrictEqual(vo.parseHelperLine('{"grammar":"loaded","apps":120,"commands":40}'), { kind: 'grammar', loaded: true, apps: 120, why: '' });
assert.deepStrictEqual(vo.parseHelperLine('{"grammar":"off","why":"no vocabulary"}'), { kind: 'grammar', loaded: false, apps: 0, why: 'no vocabulary' });

// ---- voice vocabulary: the recognizer's app names and command words, and near-miss correction ----
const vc = require('../src/vocab.js');
assert.deepStrictEqual(vc.appNames(['Notepad.lnk', 'Uninstall Zoom.lnk', 'Zoom.lnk', 'zoom.lnk', 'Excel (2)', 'Help.lnk', 'Readme', '123', 'Visual Studio Code.lnk', 'x', 'Bad|Name', 'Microsoft Edge™']),
  ['Notepad', 'Zoom', 'Excel', 'Visual Studio Code', 'Microsoft Edge'], 'shortcut names cleaned: no uninstallers, help, duplicates or odd characters');
assert.strictEqual(vc.appNames(Array.from({ length: 900 }, (_, i) => `App ${i}`)).length, vc.MAX_APPS, 'at most MAX_APPS names');
const vocabNow = vc.vocabulary(['Notepad', 'Figma Agent']);
assert.strictEqual(vocabNow.apps[0], 'Notepad', 'installed apps first');
assert.ok(vocabNow.apps.includes('Figma Agent') && vocabNow.apps.includes('TextEdit') && vocabNow.apps.includes('Outlook'), 'installed and common apps');
assert.strictEqual(vocabNow.apps.filter((a) => a === 'Notepad').length, 1, 'no duplicates');
for (const w of ['open', 'type', 'reply', 'send', 'save', 'stop', 'cancel', 'click', 'search', 'email']) assert.ok(vocabNow.commands.includes(w), w);
assert.deepStrictEqual(vc.spokenForms('TextEdit'), ['TextEdit', 'Text Edit']);
assert.deepStrictEqual(vc.spokenForms('Notepad'), ['Notepad']);
const vfile = vc.vocabFile({ apps: ['TextEdit'], commands: ['open', 'switch to'] });
assert.strictEqual(vfile, 'app\tTextEdit\napp\tText Edit\ncommand\topen\ncommand\tswitch to\n');
assert.ok(!/[\r\0]/.test(vc.vocabFile(vc.vocabulary(vc.appNames(['Evil\r\napp\tx.lnk', 'Fine.lnk'])))), 'nothing but names and tabs in the file');
assert.strictEqual(vc.soundKey('text added'), vc.soundKey('TextEdit'), '"text added" sounds like TextEdit');
assert.notStrictEqual(vc.soundKey('text'), vc.soundKey('Teams'));
assert.strictEqual(vc.levenshtein('kitten', 'sitting'), 3);
assert.strictEqual(vc.nameMatch('note pad', 'Notepad'), 1);
assert.ok(vc.nameMatch('text added', 'TextEdit') > 0, 'a near-miss that sounds the same');
assert.strictEqual(vc.nameMatch('text', 'TextEdit'), 0, 'too short to be it');
assert.strictEqual(vc.nameMatch('the door', 'Teams'), 0);
assert.strictEqual(vc.nameMatch('wad', 'Word'), 0, 'short names only exactly');
const knownApps = vc.vocabulary(['Notepad', 'Microsoft Edge', 'Google Chrome', 'Visual Studio Code']).apps;
const fix = (t, c) => vc.correctAppNames(t, knownApps, c);
assert.strictEqual(fix('Open text added and type hello', 0.5), 'Open TextEdit and type hello', 'a near-miss is corrected when the recognizer was unsure');
assert.strictEqual(fix('Open text added and type hello', undefined), 'Open TextEdit and type hello', 'unknown confidence counts as unsure');
assert.strictEqual(fix('Open text added and type hello', 0.95), 'Open text added and type hello', 'a sure recognizer is trusted');
assert.strictEqual(fix('open note pad and type hi', 0.95), 'open Notepad and type hi', 'a name said in pieces gets its spelling back');
assert.strictEqual(fix('open text edit.', 0.95), 'open TextEdit.', 'punctuation kept');
assert.strictEqual(fix('switch to out look, then reply', 0.3), 'switch to Outlook, then reply', 'after a two-word lead');
assert.strictEqual(fix('go to slak and send hi', 0.4), 'go to Slack and send hi');
assert.strictEqual(fix('type hello in note pad', 0.3), 'type hello in Notepad', 'after "in"');
for (const keep of ['open the door', 'start the server', 'use it now', 'open a new tab in crow', 'stop', 'open Teams', 'reply to Sam about the text added', 'text added to the file'])
  assert.strictEqual(fix(keep, 0.2), keep, `left alone: ${keep}`);
assert.strictEqual(fix('open text, edit it', 0.2), 'open text, edit it', 'a name does not run across a comma');
assert.strictEqual(vc.correctAppNames('', knownApps, 0), '');
const fixedEvent = (() => { const v = require('../src/voice-win.js'); return v.corrected; })();
assert.deepStrictEqual(fixedEvent({ kind: 'level', level: 0.3 }), { kind: 'level', level: 0.3 }, 'only words are corrected');

console.log('companion-cross logic: all checks pass');
