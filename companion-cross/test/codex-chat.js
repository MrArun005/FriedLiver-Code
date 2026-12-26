const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { CodexChat } = require('../src/codex-chat');

const calls = [], events = [];
let launches = 0;
const chat = new CodexChat(event => events.push(event), () => {
  launches++;
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.stdin = new PassThrough();
  child.stdin.on('data', chunk => calls.push(JSON.parse(chunk)));
  child.kill = () => child.stdout.end();
  return child;
});
function send(frame) { chat.child.stdout.write(JSON.stringify(frame) + '\n'); }
function reply(method, result) {
  const last = calls.at(-1);
  assert.equal(last.method, method);
  send({ id: last.id, result });
}
try {
  chat.ask('Hello');
  reply('initialize', {});
  reply('account/read', { account: { type: 'chatgpt' } });
  assert.equal(calls.at(-1).params.ephemeral, true);
  reply('thread/start', { thread: { id: 'one' } });
  reply('turn/start', { turn: { id: 'first' } });
  assert.equal(chat.ask('duplicate'), false);
  for (const turnId of ['old', 'first']) {
    send({ method: 'item/agentMessage/delta', params: { threadId: 'one', turnId, delta: 'Hi' } });
  }
  send({ method: 'item/completed', params: { threadId: 'one', turnId: 'first', item: { type: 'agentMessage', text: 'Hi there' } } });
  send({ method: 'turn/completed', params: { threadId: 'one', turn: { id: 'first', status: 'completed' } } });
  assert.deepEqual(events.map(e => e.text), ['Hi', 'Hi there']);
  chat.ask('More');
  reply('account/read', { account: { type: 'chatgpt' } });
  assert.equal(calls.at(-1).params.threadId, 'one');
  assert.equal(launches, 1);
  chat.stop();
  assert.equal(events.length, 2);
  for (const account of [null, { type: 'apiKey' }]) {
    chat.ask('Private');
    reply('initialize', {});
    reply('account/read', { account });
    assert.equal(events.at(-1).type, 'error');
    assert.equal(chat.busy, false);
    assert.ok(!JSON.stringify(calls).includes('Private'));
  }
  chat.ask('Reconnect');
  chat.child.emit('close');
  assert.equal(chat.busy, false);
  assert.match(events.at(-1).message, /disconnected/);
  console.log('Codex chat: ok');
} finally { chat.stop(); }
