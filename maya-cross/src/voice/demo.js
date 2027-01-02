// A demo by itself (maya-app/Sources/Maya/Guest.swift): somebody at this computer talks with Maya, aloud, in a voice of his
// own, and she hears, does and answers as she does for anybody. His jobs are these and no others: nothing is sent, bought,
// deleted or changed in settings. What the small brain makes up is said to the room, and one question, which only asks.
const WRITER = { win32: 'Notepad', darwin: 'TextEdit' }[process.platform] || 'the text editor';
const SCENES = [
  { ask: 'Hi Maya. In one sentence, what can you do for me?' },
  { ask: 'How do you know which button to press?', wonders: true },
  { ask: 'Open Calculator and work out eighteen percent of two thousand four hundred and fifty.' },
  { ask: `Open ${WRITER} and write a four line poem about the rain in Bengaluru.`, beside: 'How many grams are in an ounce?' },
  { ask: 'Open YouTube in Chrome and play the most viewed Sidemen video.' },
];
/** Nothing here needs a model: for a computer without one (`maya --demo --short`). Each stands alone. */
const QUICK = [
  'Open Calculator.', `Open ${WRITER}.`, 'Type hello, I am Maya and I heard every word.', 'Tile this window left.', 'Open YouTube.', 'Scroll down.',
].map((ask) => ({ ask }));
const PLAIN = ['Nice.', 'Oh, that was quick.', 'Lovely.', 'Look at that.'];
/** The small brain's line is waited for this long. */
const WIT_MS = 3000;

const first = (s) => {
  const t = String(s ?? '').replace(/"/g, '').trim();
  if (!t || t.toLowerCase() === 'none') return null;
  const end = t.search(/[.!?\n]/);
  return end < 0 ? t : t.slice(0, end + 1).trim();
};
const count = (s) => s.split(/\s+/).length;
/** One short line for the room. */
function reaction(s) {
  const line = first(s);
  return line && count(line) <= 14 && !line.endsWith('?') ? line : null;
}
/** The one thing of the brain's own that she hears: a question, of the kind that only asks. */
function question(s) {
  const line = first(s);
  return line && line.endsWith('?') && count(line) <= 14 && /^(what|why|how|when|where|who|which)\b(?!.*\b(open|send|delete|buy|order|pay|post|install|turn|play|write|call|message|email)\b)/i.test(line)
    // The small brain sometimes speaks as Maya: hers to say, not his.
    && !/\bI (do|help)\b.*\byou\b/i.test(line) ? line : null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Guest {
  constructor({ talk, maya, brain, short = process.argv.includes('--short'), scenes = short ? QUICK : SCENES, slow = 1 }) { Object.assign(this, { talk, maya, brain, short, scenes, slow }); this.run = null; }

  start() {
    if (this.run) return;
    const run = (this.run = {});
    this.talk.set({ demo: true });
    void this.show(run).catch((err) => `The demo stopped there: ${err.message}`).then((why) => {
      if (this.run !== run) return;
      this.run = null;
      this.talk.set({ demo: false });
      if (why) this.talk.emit('tell', why);
    });
  }

  stop() {
    if (!this.run) return;
    this.run = null;
    this.talk.hushed();
    this.talk.set({ demo: false });
  }

  async until(run, seconds, so) {
    const end = Date.now() + seconds * 1000;
    while (!so()) {
      if (this.run !== run || Date.now() > end) return false;
      await sleep(100);
    }
    return this.run === run;
  }

  async wit(text) {
    const said = this.brain()?.guest?.(text);
    return said ? Promise.race([said.catch(() => null), sleep(WIT_MS).then(() => null)]) : null;
  }

  /** Null when it ran to its end, else why it did not. */
  async show(run) {
    const { talk } = this;
    const still = () => this.run === run;
    const room = (line) => talk.aside(line, { toHer: false, still });
    if (!talk.live) void talk.open();
    await this.until(run, 60, () => talk.live || talk.state.trouble);
    if (!still()) return null;
    if (!talk.live) return talk.state.trouble || 'The demo needs the microphone and speech. Allow them, then start it again.';
    talk.emit('tell', 'Getting the second voice ready…');
    const why = await talk.voices.seat();
    if (!still()) return null;
    if (why) return `The demo could not start: ${why}.`;
    for (const [at, scene] of this.scenes.entries()) {
      let { ask } = scene;
      if (at > 0) {
        const { request = '', answer = '' } = this.maya();
        const about = `Asked: ${request}\nMaya said: ${answer}`;
        const own = scene.wonders ? question(await this.wit(`QUESTION\n${about}`)) : null;
        if (own) ask = own;
        else await room(reaction(await this.wit(`REACTION\n${about}`)) ?? PLAIN[at % PLAIN.length]);
      }
      if (!still()) return null;
      // In the short one the next is asked all the same.
      if (!(await this.give(run, ask, scene.beside)) && !(this.short && still())) return still() ? 'The demo stopped there.' : null;
    }
    await room('And that is Maya. Thank you.');
    if (still()) { this.run = null; talk.set({ demo: false }); talk.close(); }
    return null;
  }

  /** Asked, and waited for until she is done and has said so. */
  async give(run, ask, beside) {
    const { talk } = this;
    const still = () => this.run === run;
    const now = () => ({ request: '', answer: '', trouble: '', cards: [], held: '', busy: false, ...this.maya() });
    for (let tries = 0; tries < 2; tries++) {
      const was = now();
      let said = false;
      const heard = () => { said = true; };
      const at = () => { const m = now(); return m.busy || m.trouble || m.request + m.answer !== was.request + was.answer; };
      talk.on('said', heard);
      try {
        await talk.aside(ask, { toHer: true, still });
        // A word of it was not made out at all: once more.
        if (!(await this.until(run, 8, () => said || at()))) continue;
      } finally { talk.off('said', heard); }
      // The same question with the same answer as before, done between two looks, never shows as a job at work.
      await this.until(run, 2, at);
      if (beside) {
        await sleep(3000 * this.slow);
        const m = now();
        if (m.busy && !m.cards.length && (await this.until(run, 10, () => !talk.speaking))) await talk.aside(beside, { toHer: true, still });
      }
      // A card waits for the person, and so does he.
      if (!(await this.until(run, 240, () => { const m = now(); return !m.busy && !m.cards.length && !m.held && !talk.speaking; }))) return false;
      await sleep(800 * this.slow);
      await this.until(run, 30, () => !talk.speaking);
      return still() && !now().trouble;
    }
    return false;
  }
}

module.exports = { Guest, SCENES, QUICK, reaction, question };
