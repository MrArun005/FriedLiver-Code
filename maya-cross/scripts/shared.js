// What Maya's own app shares with the Companion (companion-cross/src) is kept there once: copied from it into src/shared
// before the app starts or is packaged, never edited here. Run by `npm start`, `npm test` and every dist.
//   node scripts/shared.js
const fs = require('fs');
const path = require('path');

const from = path.join(__dirname, '..', '..', 'companion-cross', 'src');
const to = path.join(__dirname, '..', 'src', 'shared');
/** The window's: where she sits, the blur under KDE, her letters. */
const WINDOW = ['blur-linux.js', 'fonts'];
/** The voice's (src/voice). */
const VOICE = ['maya.js', 'maya-g2p.js', 'maya-rules.js', 'maya-host.js', 'maya', 'maya-replies', 'quick-replies.js', 'ear.js', 'ears.js', 'vad.js', 'whisper.js', 'own-commands.js', 'notes.js', 'voice.js'];

fs.rmSync(to, { recursive: true, force: true });
fs.mkdirSync(to, { recursive: true });
for (const f of [...WINDOW, ...VOICE]) fs.cpSync(path.join(from, f), path.join(to, f), { recursive: true });
console.log(`shared: ${WINDOW.length + VOICE.length} from companion-cross`);
