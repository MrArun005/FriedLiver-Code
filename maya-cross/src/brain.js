// A stand-in until the small local model is there.
const localBrain = () => ({ ready: async () => false, ask: async () => null, guest: async () => null, dispose() {} });

module.exports = { localBrain };
