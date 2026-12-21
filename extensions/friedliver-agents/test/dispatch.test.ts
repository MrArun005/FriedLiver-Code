import { describe, expect, it } from 'vitest';
import { goesOnFrom, moreAsked, newTaskAfter, pickTask, referredWords, splitTasks, stem, taskName, tasksLine, TASK_FORGET_MS, TASK_IT_MS, topicWords, type TaskCard } from '../src/shared/dispatch';

const game: TaskCard = { chatId: 'game', asked: 'make a tic-tac-toe game in VS Code', at: 1000 };
const flight: TaskCard = { chatId: 'flight', asked: 'and find me a flight to Delhi', at: 2000 };
const board: TaskCard = { chatId: 'board', asked: 'open a whiteboard and draw a tree', at: 3000 };
const tasks = [game, flight, board];

describe('the brain: which task a request is about', () => {
  it("the owner's four requests: three tasks, and the fourth goes back to the game", () => {
    expect(pickTask('make a tic-tac-toe game in VS Code', [], 0)).toBeUndefined();
    expect(pickTask('and find me a flight to Delhi', [game], 2000)).toBeUndefined();
    expect(pickTask('open a whiteboard and draw a tree', [game, flight], 3000)).toBeUndefined();
    expect(pickTask('change the button colour of the game', tasks, 4000)).toMatchObject({ chatId: 'game', why: 'topic', shared: ['game'] });
  });

  it('one word in passing is not enough: two shared words, or one said as a thing already there', () => {
    // A Linux run: a new request went into an old chat because the words looked alike.
    expect(pickTask('search the weather in Delhi', [flight], 3000)).toBeUndefined();
    const notes: TaskCard = { chatId: 'notes', asked: 'write hello world in Notes', at: 1000 };
    expect(pickTask('type hello in the terminal', [notes], 2000)).toBeUndefined();
    expect(pickTask('Open Notes. Type hello.', [notes], 2000)).toBeUndefined();
    // Said as the one already there, or two words of it: that task.
    expect(pickTask('book that flight', [flight, board], 4000)).toMatchObject({ chatId: 'flight', shared: ['flight'] });
    expect(pickTask('draw an apple tree on a whiteboard', [game, flight, board], 4000)).toMatchObject({ chatId: 'board' });
    expect([...referredWords('change the button colour of the game')]).toEqual(['button', 'colour', 'game']);
    expect(referredWords('the weather in Delhi').has('delhi')).toBe(false);
  });

  it('"Type hello." right after "Open Notes." is what to do there; a job of its own is not', () => {
    expect(goesOnFrom('Open Notes.', 'Type hello.')).toBe(true);
    expect(goesOnFrom('open VS Code', 'make a snake game')).toBe(true);
    expect(goesOnFrom('Open Notes.', 'Find me a flight to Delhi.')).toBe(false);
    expect(goesOnFrom('Open Notes.', 'open Chrome')).toBe(false);
    expect(goesOnFrom('Open Notes.', "What's the weather in Delhi?")).toBe(false);
    // More than an opening: a request of its own already.
    expect(goesOnFrom('Open Notes and write a list', 'Type hello.')).toBe(false);
    expect(goesOnFrom('make a game', 'Type hello.')).toBe(false);
  });

  it('apps and asking words are not a topic: two things in Chrome are two tasks', () => {
    const play: TaskCard = { chatId: 'play', asked: 'play the game in Chrome', at: 1000 };
    expect(pickTask('search flights in Chrome', [play], 2000)).toBeUndefined();
    expect(pickTask('open Chrome and show me the news', [play], 2000)).toBeUndefined();
  });

  it('what the agent answered counts too, less than what was asked', () => {
    const made = { ...game, answered: 'I made index.html with a 3x3 board of buttons and a reset button.' };
    expect(pickTask('make the buttons blue', [made, flight, board], 4000)).toMatchObject({ chatId: 'game', why: 'topic' });
    // Shared with what was asked of one and only with the answer of another: the asked one wins.
    const other: TaskCard = { chatId: 'other', asked: 'add a reset button to the form', at: 5000 };
    expect(pickTask('move the reset', [made, other], 6000)).toMatchObject({ chatId: 'other' });
  });

  it('"make it bigger" goes to the task spoken to last, only soon after', () => {
    const recent = [game, { ...flight, at: 9000 }];
    expect(pickTask('make it bigger', recent, 10_000)).toEqual({ chatId: 'flight', why: 'it', shared: [] });
    expect(pickTask('do that again', recent, 10_000)).toMatchObject({ chatId: 'flight', why: 'it' });
    expect(pickTask('make it bigger', recent, 9000 + TASK_IT_MS + 1)).toBeUndefined();
    // Pointing back but about something new: a new task.
    expect(pickTask('open Spotify and play that jazz playlist from yesterday evening', recent, 10_000)).toBeUndefined();
  });

  it('forgets a task long unspoken to, unless it is still working', () => {
    const later = 1000 + TASK_FORGET_MS + 1;
    expect(pickTask('change the game', [game], later)).toBeUndefined();
    expect(pickTask('change the game', [{ ...game, busy: true }], later)).toMatchObject({ chatId: 'game' });
  });

  it('on a tie, the task spoken to most recently', () => {
    const a: TaskCard = { chatId: 'a', asked: 'write the report', at: 1000 };
    const b: TaskCard = { chatId: 'b', asked: 'print the report', at: 2000 };
    expect(pickTask('email the report', [a, b], 3000)?.chatId).toBe('b');
  });

  it('words: plurals and -ing reduced, colour spelled one way, short and number words left out', () => {
    expect(stem('buttons')).toBe('button');
    expect(stem('stories')).toBe('story');
    expect(stem('drawing')).toBe('draw');
    expect(stem('class')).toBe('class');
    expect([...topicWords('Change the colors of 3 buttons in VS Code, please')]).toEqual(['colour', 'button']);
    expect(moreAsked('a'.repeat(1990), 'b'.repeat(20)).length).toBe(2000);
  });
});

describe('"do this and do that": one breath, several tasks', () => {
  it('parts a sentence where a new job starts that has nothing to do with the one before', () => {
    expect(splitTasks('make a tic-tac-toe game and find me a flight to Delhi')).toEqual(['make a tic-tac-toe game', 'find me a flight to Delhi']);
    // A file name heard as two sentences ("todo.txt" as "todo. text.") is still one task.
    expect(splitTasks('Open Notepad. Write a to-do list for tomorrow with 5 items, and save it on the desktop as todo. text.')).toEqual(['Open Notepad. Write a to-do list for tomorrow with 5 items, and save it on the desktop as todo. text.']);
    expect(splitTasks('open VS Code and make a game, and then search flights to Delhi. Play some jazz on Spotify')).toEqual(['open VS Code and make a game', 'search flights to Delhi', 'Play some jazz on Spotify']);
  });

  it('keeps together what is one task', () => {
    for (const one of [
      'open Chrome and search for flights to Delhi',
      'open a whiteboard and draw a tree',
      'open Notes and type a shopping list',
      'open Google Flights and search Delhi',
      'make a game and then open it in Chrome',
      'find flights and hotels in Delhi',
      'search for salt and pepper grinders',
      'make a game and add a reset button',
      'find a flight to Delhi and book the cheapest flight',
      'write the report. Email the report to Sam',
    ]) expect(splitTasks(one), one).toEqual([one]);
  });

  it('a new job: starts like one, points back at nothing, shares no topic, and follows more than an opening', () => {
    expect(newTaskAfter('make a game', 'find me a flight')).toBe(true);
    expect(newTaskAfter('make a game', 'open it in Chrome')).toBe(false);
    expect(newTaskAfter('open Chrome', 'find me a flight')).toBe(false);
    expect(newTaskAfter('make a game', 'make it blue')).toBe(false);
    expect(newTaskAfter('make a game', 'open Chrome')).toBe(false);
  });
});

it('a task is named by its first request\'s first words', () => {
  expect(taskName('and find me a flight to Delhi.')).toBe('find me a flight to Delhi');
  expect(taskName('make a tic-tac-toe game in VS Code')).toBe('make a tic-tac-toe game in VS…');
});

it('"how\'s it going": the tasks, working ones first, each by its first words', () => {
  expect(tasksLine([])).toBe('Nothing on the go.');
  expect(tasksLine([{ asked: 'make a tic-tac-toe game', busy: true }, { asked: 'find me a flight to Delhi', busy: false }])).toBe('One task working: “make a tic-tac-toe game”. Finished: “find me a flight to Delhi”.');
  expect(tasksLine([{ asked: 'a b', busy: false }, { asked: 'c d', busy: false }])).toBe('All done. 2 finished: “a b” and “c d”.');
  const six = Array.from({ length: 6 }, (_, i) => ({ asked: `task ${i}`, busy: true }));
  expect(tasksLine(six)).toBe('6 tasks working: “task 0”, “task 1”, “task 2” and “task 3”, and 2 more.');
});
