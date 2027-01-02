// What is said to her, and what must come of it. Times are ms after the microphone opened; `lines` are a person's, made by
// speech.js; the rest is live.js's.
const LONG = [
  'I am looking at your calendar and the letters you wrote last week, and I have found three meetings that clash with each other, so I will move the second one to the afternoon.',
  'The weather in Delhi is warm and dry this weekend, with a light wind in the evening, so you can leave your coat at home and take the early train.',
  'Your report is open in the writer, and I have made the first heading bigger, moved the picture to the right and checked the spelling of every name.',
];
/** A person who speaks over her: each line starts at `at`, is heard as `said`, and she is silent soon after its start. */
const over = (lines, soon = 1500) => ({
  lines: lines.filter((l) => l.say).map((l) => [l.at, l.say]),
  silent: lines.filter((l) => l.over).map((l) => ({ from: l.at, by: l.at + (l.soon ?? soon) })),
  want: lines.filter((l) => l.said).map((l) => ({ said: l.said, from: l.at, by: l.at + 9000, line: l.say })),
});

const talk = over([
  { at: 2000, say: 'Hi Maya. In one sentence, what can you do for me?', said: 'maya.*what can you do for me' },
  { at: 9000, say: 'Open Calculator and work out eighteen percent of two thousand four hundred and fifty.', said: 'calculator.*(18|eighteen).*(2,?450|four hundred)' },
  { at: 20000, say: 'Wait, tell me about the rain in Bengaluru instead.', said: 'rain in b', over: true },
  { at: 28000, say: 'Stop.', said: '^stop', over: true },
]);
const six = [
  ['Wait, show me the mail from my brother first.', 'brother'], ['No, open the browser instead.', 'browser'], ['What time is it in Tokyo?', 'tokyo'],
  ['Play some quiet music please.', 'music'], ['Stop.', '^stop'], ['Show me the last photo.', 'photo'],
];
const at = [4600, 14600, 25600, 37600, 48100, 57600];

module.exports = {
  /** Said to her, and twice over her. */
  talk: { ...talk, ms: 36_000, peak: 0.2, only: 4, says: [[17_500, LONG[0]], [26_000, LONG[0]]] },
  /** Six times over her (the first time as she has just begun, when only words stop her), in a room where the microphone hears her too (Linux). */
  over: { ...over(six.map(([say, said], i) => ({ at: at[i], say, said, over: true, ...(i ? {} : { soon: 2500 }) }))), ms: 65_000, only: 6, says: at.map((t, i) => [[2000, 11_100, 21_100, 32_100, 44_100, 54_600][i], LONG[i % 3]]) },
  /** The same room and nobody in it: she hears herself, and takes none of it for a person. */
  alone: { ms: 48_000, only: 0, says: [[1000, LONG[0]], [14_000, LONG[1]], [26_000, LONG[2]], [38_000, 'Done. The calculator says four hundred and forty one.']], whole: 4 },
  /** An answer as it is written: each sentence once, the first long before the end. */
  written: { ms: 16_000, only: 0, whole: 3, firstBy: 5500, says: [[1000, 'Three meetings clash. I mo', false], [1600, 'Three meetings clash. I moved one to the afternoon. Nothing wa', false], [2400, 'Three meetings clash. I moved one to the afternoon. Nothing was sent.', true]] },
  /** Nobody says anything: the microphone closes by itself. */
  quiet: { ms: 7000, closesMs: 3000, only: 0, mic: 'off' },
  /** No microphone, or not allowed to use it: told in plain words. */
  none: { ms: 1500, mic: 'off', trouble: 'There is no microphone', warm: false },
  denied: { ms: 1500, mic: 'denied', trouble: 'may not use the microphone', warm: false },
  /** The same, and nothing made up: a Windows whose own switch is off (GitHub's). */
  off: { ms: 1500, mic: 'denied', trouble: 'Let desktop apps access your microphone', warm: false },
  /** The demo to its end, with what her engine would answer. */
  demo: {
    demo: true, brain: true, ms: 220_000, mic: 'off',
    answers: [
      ['what can you do', 'I work in the apps on your computer for you. I press the buttons, and I ask you first before anything that pays.', 1200],
      ['calculator', 'Done. Eighteen percent of 2,450 is 441.', 2500], ['poem', 'Done. The poem about the rain is in the editor.', 9000],
      ['ounce', 'There are about 28 grams in an ounce.', 700], ['youtube', 'Done. The video is playing.', 2000],
      ['^(how|what|why|when|which|who|where)', 'I read what is on the screen, as you do, and press the button with that name.', 1200],
    ],
    want: [['what can you do for me'], ['calculator.*(18|eighteen)'], ['poem about the rain in b'], ['grams.*ounce'], ['youtube.*sidemen']].map(([said]) => ({ said, by: 220_000 })),
  },
};
