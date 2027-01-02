import { expect, it } from 'vitest';
import { statusLine, turnOf } from '../src/shared/assistant';

const NOW = 'Put a dentist visit in my calendar for Friday at 10';
const later = [{ id: 'a', text: 'Find a cheap flight to Delhi' }, { id: 'b', text: 'Email Dana the report' }];

it('a job of its own waits its turn', () => {
  for (const t of ['Find the newest PDF in Downloads', 'after that email Dana the report', 'When you’re done, play some jazz', 'then make the slides shorter', 'also book a cab to the airport']) expect(turnOf(t, NOW, []), t).toMatchObject({ kind: 'later' });
  expect(turnOf('before the rest, call the bank', NOW, later)).toEqual({ kind: 'later', text: 'call the bank', first: true });
});

it('a change, an answer, or anything unclear goes to the job at work', () => {
  for (const t of ['make it 11 instead', 'no, Thursday', 'actually the dentist is at 9', 'add a reminder for it', 'open it in Chrome', 'cancel it', 'what time is the dentist visit', 'use the work calendar', 'Dana Lee', 'next']) expect(turnOf(t, NOW, later), t).toEqual({ kind: 'now' });
});

it('a quick question is answered beside the work, but not one only the screen can answer', () => {
  for (const t of ['what is the capital of France', 'how many grams in an ounce', 'who wrote Dune?']) expect(turnOf(t, NOW, []), t).toEqual({ kind: 'aside' });
  for (const t of ['what is in my inbox', 'which tab is open', 'can you hear me']) expect(turnOf(t, NOW, []).kind, t).not.toBe('aside');
});

it('the list is told, and taken from, never the job at work', () => {
  for (const t of ["how's it going?", 'what’s next?', "what's left"]) expect(turnOf(t, NOW, later), t).toEqual({ kind: 'status' });
  expect(turnOf('forget the flight', NOW, later)).toEqual({ kind: 'drop', ids: ['a'] });
  expect(turnOf('cancel everything else on the list', NOW, later)).toMatchObject({ kind: 'drop', ids: ['a', 'b'] });
  expect(turnOf('cancel the dentist', NOW, later)).toEqual({ kind: 'now' });
  expect(statusLine(NOW, later)).toBe('I’m on “Put a dentist visit in my…”. Then “Find a cheap flight to Delhi” and “Email Dana the report”.');
});
