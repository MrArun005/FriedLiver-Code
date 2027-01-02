// A stand-in until the voice is there: the shape main.js uses, and nothing heard or said.
const { EventEmitter } = require('events');

class Talk extends EventEmitter {
  constructor(options = {}) {
    super();
    this.options = options;
    this.now = { mic: 'off', hearing: false, speaking: false, level: 0, words: '', demo: false };
  }
  get state() { return this.now; }
  get demoOn() { return this.now.demo; }
  async check() { return { mic: false, speech: false, voice: false, trouble: 'Talking is not in this copy of Maya.' }; }
  set(more) { Object.assign(this.now, more); this.emit('change', this.now); }
  open() { this.set({ trouble: 'Talking is not in this copy of Maya.' }); }
  close() { this.set({ mic: 'off', hearing: false, speaking: false, level: 0, words: '', demo: false }); }
  toggleDemo() { this.open(); }
  say() {}
  quiet() { this.set({ speaking: false }); }
  working() {}
  dispose() { this.removeAllListeners(); }
}

module.exports = { Talk };
