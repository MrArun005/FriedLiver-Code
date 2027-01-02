import { spawn } from 'node:child_process';
import { expect, it } from 'vitest';
import { SmallBrain } from '../src/host/smallBrain';
import { bornOut, smallEnough } from '../src/shared/smallBrain';

it('what the small brain says counts when the words bear it out', () => {
  const ok: [string, string, object][] = [
    ["it's way too loud in here", 'turn the volume down', { kind: 'volume', to: 'down' }],
    ['I can barely hear this', 'turn the volume up', { kind: 'volume', to: 'up' }],
    ['make the sound sit at 30', 'set the volume to 30', { kind: 'volume', to: 30 }],
    ['my eyes hurt, this screen is so bright', 'turn the brightness down', { kind: 'media', key: 'brightness_down' }],
    ['get me into Spotify', 'open spotify', { kind: 'open' }],
    ['skip, I am bored of it', 'next song', { kind: 'media', key: 'next_track' }],
    ['kill the wifi, turn it off', 'turn off wifi', { kind: 'setting', name: 'wifi', on: false }],
    ['take me to the Bluetooth stuff', 'open bluetooth settings', { kind: 'mac' }],
  ];
  for (const [text, command, did] of ok) {
    expect(smallEnough(text), text).toBe(true);
    expect(bornOut(command, text), text).toMatchObject(did);
  }
});

it('a wrong answer does nothing', () => {
  for (const [text, command] of [
    ["it's way too loud in here", 'turn the volume up'],
    ['the music is nice', 'pause'],
    ['get me into Spotify', 'open slack'],
    ['I like the wifi here', 'turn off wifi'],
    ['the screen is far too dark', 'turn the brightness down'],
    ['make it 30', 'set the volume to 80'],
    ['get rid of chrome', 'quit chrome'],
    ['put hello there', 'type hello'],
    ['anything', 'none'],
    ['anything', 'none of these commands'],
    ['my mac is slow', 'sleep this mac'],
    ['scroll up a page', 'scroll down'],
  ]) expect(bornOut(command, text), `${text} -> ${command}`).toBeNull();
});

it('a job of more than one step, a question or a thing not to do is never asked', () => {
  for (const text of ['open chrome and find a flight to Delhi', 'tell Sam I am late', 'what is the volume', "don't touch the volume", 'pay the phone bill', 'delete the last photo', 'hello', 'Open Notes. Type hello.', 'look at github.com/a/b now'])
    expect(smallEnough(text), text).toBe(false);
});

const brain = (script: string, answerMs = 300) => {
  const b = new SmallBrain('x', { answerMs, spawn: ((_f: string, _a: string[], o: object) => spawn(process.execPath, ['-e', script], o)) as never });
  b.warm();
  return b;
};
const until = async (f: () => Promise<unknown>) => {
  for (let i = 0; i < 60; i++) {
    const r = await f();
    if (r) return r;
    await new Promise((r2) => setTimeout(r2, 50));
  }
  return undefined;
};
const ANSWERS = `console.log('{"ready":true}');require('readline').createInterface({input:process.stdin}).on('line',l=>{const q=JSON.parse(l);console.log(JSON.stringify({id:q.id,said:'turn the volume down'}))})`;

it('asks the helper, and goes on without one', async () => {
  const good = brain(ANSWERS);
  expect(await until(() => good.ask('it is too loud here'))).toMatchObject({ kind: 'volume', to: 'down' });
  good.dispose();
  for (const script of [`console.log('{"ready":false,"why":"no"}')`, 'process.exit(1)', `console.log('{"ready":true}');setInterval(()=>{},1000)`]) {
    const b = brain(script, 50);
    await new Promise((r) => setTimeout(r, 300));
    const began = Date.now();
    expect(await b.ask('it is too loud here')).toBeNull();
    expect(Date.now() - began).toBeLessThan(250);
    b.dispose();
  }
});
