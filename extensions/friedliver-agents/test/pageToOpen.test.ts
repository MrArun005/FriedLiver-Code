// The page a message names, opened while the message is handed to the agent (shared/pageToOpen.ts, AgentCore.opened).
import { describe, expect, it } from 'vitest';
import { pageToOpen } from '../src/shared/pageToOpen';

describe('the page to open with a message', () => {
  it('is the first one the person sends the agent to', () => {
    expect(pageToOpen('At http://127.0.0.1:41723/calendar/, cancel my lunch with Tom.')).toBe('http://127.0.0.1:41723/calendar/');
    expect(pageToOpen('Turn the post at https://a.example/blog into drafts at https://b.example/new.')).toBe('https://a.example/blog');
    expect(pageToOpen('Fill in the form (https://forms.example/x?id=7).')).toBe('https://forms.example/x?id=7');
  });
  it('is none where the words speak against it, the link is only asked about, or it was named before', () => {
    for (const t of [
      "Don't open https://a.example/win, just tell me what it is",
      'Is https://a.example/login safe?',
      'I think https://a.example/login is a scam',
      'Answer without visiting https://a.example',
      'Block https://a.example, it is phishing',
      'Write a mail to Tom',
      'Open https://me:secret@a.example/',
    ])
      expect(pageToOpen(t), t).toBeUndefined();
    expect(pageToOpen('Now save it at https://a.example/x', ['Open https://a.example/x and fill it in'])).toBeUndefined();
  });
  it('is none for a download or code', () => {
    for (const t of ['git clone https://github.com/a/b', 'Download https://a.example/setup', 'Call the api at https://a.example/v1', 'Get https://a.example/file.zip', 'Put https://a.example/report.pdf?v=2 in my folder']) expect(pageToOpen(t), t).toBeUndefined();
  });
});
