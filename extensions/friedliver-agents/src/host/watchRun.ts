import type { SystemCall } from '../bridge/protocol';
import { refused } from '../shared/instant';
import { pickProfile, pickResult, playState, stillLoading, type Watch } from '../shared/watch';

/**
 * How it ended: `say` is for the person and the request is over; `agent` hands it over, with what is already done, so
 * the agent goes on from the open page instead of starting again.
 */
export type WatchEnd = { say: string } | { agent: string };

/** A page that has not changed for this long, and is not loading, has shown what it has. */
export const WATCH_WAIT_MS = 5000;
/** The longest a page is waited for at all (a first real run: 15 s until JioHotstar's page showed). */
const PAGE_MS = 30_000;
/** How long the person has to say who is watching. */
const PROFILE_MS = 60_000;
const LOOK_MS = 300;
/** Players hide their controls and load for long (24 s on a real run), so whether it plays is not looked for longer than this. */
const PLAYING_MS = 4000;

/**
 * The browser a page was opened in, from system_open's answer. Where the page was read with it (Linux), the answer ends with
 * the window's own words, which must not choose the app: there it is only what FriedLiver says before them.
 */
export function openedIn(said: string): string | undefined {
  if (!/ Its window now \(up to date/.test(said)) return [...said.matchAll(/system_ui_read, app “([^”]+)”/g)].at(-1)?.[1];
  const name = /^Opened \S+ in ([^:,“”\n]+)(?:: its|, whose) window shows /.exec(said)?.[1];
  return name === 'the system browser' ? undefined : name;
}

/**
 * Plays a film or show named exactly on a site named exactly, with no model: its search page, the result, its play
 * button. Every step goes through `invoke`, so through the same permissions and checks as an agent's.
 */
export async function watchRun(watch: Watch, invoke: (call: SystemCall) => Promise<string>, signal: AbortSignal, tell: (text: string) => void = () => {}, waitMs = WATCH_WAIT_MS): Promise<WatchEnd> {
  const { title, site } = watch;
  const name = title.replace(/(^| )\p{L}/gu, (c) => c.toUpperCase());
  let done = '';
  const step = async (call: SystemCall) => {
    signal.throwIfAborted();
    const said = await invoke(call);
    signal.throwIfAborted();
    return said;
  };
  try {
    const opened = await step({ tool: 'system_open', url: site.search(title) });
    done = `${site.name}'s search for “${title}” is already open`;
    // FriedLiver's own words come after the page's title in that answer: the last match is ours.
    const app = openedIn(opened);
    if (!app) return { agent: `${done}.` };
    done += ` in ${app}`;

    const look = async <T>(find: (outline: string) => T | undefined, atMost = waitMs, inAll = PAGE_MS): Promise<{ found: T; observation?: string } | undefined> => {
      const began = Date.now();
      let changed = began;
      let before = '';
      for (;;) {
        const seen = await step({ tool: 'system_ui_read', app });
        const found = find(seen);
        const now = seen.replace(/\bobservation o\d+\b/, '');
        if (now !== before || stillLoading(seen)) changed = Date.now();
        before = now;
        if (found !== undefined) return { found, observation: /\bobservation (o\d+)\b/.exec(seen)?.[1] };
        if (Date.now() - changed >= atMost || Date.now() - began >= inAll) return undefined;
        await new Promise((r) => setTimeout(r, LOOK_MS));
      }
    };
    /** Presses what `find` finds. A page still loading moves its controls between the look and the press: looked for again. */
    const press = async (id: string, observation: string | undefined, find: (outline: string) => string | undefined) => {
      for (let tries = 0; ; tries++) {
        try {
          return await step({ tool: 'system_ui_act', app, id, action: 'press', ...(observation ? { observation } : {}) });
        } catch (err) {
          if (tries >= 3 || !/not there any more/.test(String(err))) throw err;
          const again = await look(find);
          if (!again) throw err;
          ({ found: id, observation } = again);
        }
      }
    };
    const idOf = (x: ReturnType<typeof pickResult> | ReturnType<typeof playState> | ReturnType<typeof pickProfile>) => (x && typeof x === 'object' && 'id' in x ? x.id : undefined);

    let who: ReturnType<typeof pickProfile>;
    let result = await look((o) => (who = pickProfile(o)) ?? pickResult(o, title));
    if (who && result) {
      const profile = who;
      if (profile === 'ask') {
        done = `${site.name} is open in ${app} and asks who is watching`;
        tell(`${site.name} asks who is watching. Pick a profile and I'll go on.`);
        const end = Date.now() + PROFILE_MS;
        while (pickProfile(await step({ tool: 'system_ui_read', app }))) {
          if (Date.now() >= end) return { say: `${site.name} is open and still asks who is watching. Pick a profile, then ask me again.` };
          await new Promise((r) => setTimeout(r, LOOK_MS));
        }
      } else await press(profile.id, result.observation, (o) => idOf(pickProfile(o)));
      result = await look((o) => (pickProfile(o) ? undefined : pickResult(o, title)));
    }
    if (!result) return { agent: `${done}, but no result has exactly that name.` };
    if (typeof result.found === 'string') return { agent: `${done}, and more than one result has that name: ask which.` };
    await press(result.found.id, result.observation, (o) => idOf(pickResult(o, title)));
    done = `${name}'s page on ${site.name} is already open in ${app}`;

    const page = await look(playState);
    if (!page) return { agent: `${done}, but its play button was not found.` };
    if (page.found.is === 'subscribe') return { say: `${name} is open, but ${site.name} asks for a subscription or sign-in to play it.` };
    if (page.found.is === 'button') {
      await press(page.found.id, page.observation, (o) => idOf(playState(o)));
      const playing = await look((o) => {
        const now = playState(o);
        return now?.is === 'button' ? undefined : now;
      }, Math.min(waitMs, PLAYING_MS), PLAYING_MS);
      if (playing?.found.is === 'subscribe') return { say: `${name} is open, but ${site.name} asks for a subscription or sign-in to play it.` };
      // Players hide their controls: pressed, and not seen to play, is said as just that.
      if (!playing) return { say: `I pressed play for ${name} on ${site.name}.` };
    }
    return { say: `Playing ${name} on ${site.name}.` };
  } catch (err) {
    if (signal.aborted) throw err;
    const message = err instanceof Error ? err.message : String(err);
    if (refused(message)) throw err;
    return { agent: done ? `${done}. The next step failed: ${message.slice(0, 200)}` : '' };
  }
}

/** The person's words for the agent, with what was done before it took over. */
export const withDone = (text: string, done: string): string => (done ? `${text}\n\n(Already done by FriedLiver: ${done} Go on from there; do not open it again.)` : text);
