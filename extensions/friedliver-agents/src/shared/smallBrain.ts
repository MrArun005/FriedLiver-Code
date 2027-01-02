// The small brain: a request said in the person's own way ("it's way too loud in here") is said again by Apple's
// on-device model (native/friedliver-brain.swift) as one of the commands done at once (shared/instant.ts). The model is
// small and can be wrong, so what it says counts only when the person's own words bear it out; anything else goes to the
// agent as before. It never types, clicks, quits, or touches files, and only asks for what a word takes back.
import { matchInstant, type Instant } from './instant';

const plain = (s: string): string => s.toLowerCase().replace(/[’]/g, "'").replace(/wi-fi/g, 'wifi').replace(/\bwi fi\b/g, 'wifi').replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** More than one step, a job for the agent, or a thing not to do. */
const MORE = /\b(and|then|after|before|when|if|until|every|don't|do not|never|without|what|who|why|where|which|how|send|write|type|email|message|text|tell|call|find|search|look up|delete|remove|erase|create|make a|add|buy|order|book|pay|download|upload|install|sign|log|file|files|summari[sz]e|read|explain|remind|schedule|copy|paste|rename|share|save|print|close|quit|shut|restart)\b/;

/** Worth asking the small brain: one short thing. */
export function smallEnough(text: string): boolean {
  const said = plain(text);
  const n = said.split(' ').length;
  return n >= 2 && n <= 14 && text.length <= 120 && !/[.?!]\s+\S/.test(text.trim()) && !/https?:|[\\/@]/.test(text) && !MORE.test(said);
}

const UP = /\b(up|louder|higher|raise|increase|brighter|can't hear|cannot hear|(barely|hardly) (hear|see)|too (quiet|dark|dim|low))\b/;
const DOWN = /\b(down|quieter|softer|lower|reduce|decrease|dim|dimmer|darker|(too|so|very|really) (loud|bright|high|noisy))\b/;
/** Up or down as they meant it: said one way at least, and never the other. */
const agrees = (said: string, up: boolean): boolean => (up ? UP : DOWN).test(said) && !(up ? DOWN : UP).test(said);

/** The names in what the model said, without the words around them: each must be the person's own. */
const AROUND = new Set(['open', 'the', 'my', 'settings', 'folder', 'launch', 'start', 'show', 'switch', 'to', 'go', 'app', 'up']);
const named = (command: string, said: string): boolean => {
  const own = new Set(said.split(' '));
  const names = plain(command).split(' ').filter((w) => !AROUND.has(w));
  return names.length > 0 && names.every((w) => own.has(w));
};

const ABOUT: Partial<Record<Instant['kind'], RegExp>> = {
  scroll: /\b(scroll|page|further)\b/,
  tab: /\btab\b/,
  zoom: /\b(zoom|bigger|larger|smaller)\b/,
  browse: /\b(back|forward|refresh|reload|tab)\b/,
  window: /\b(window|minimi[sz]e|maximi[sz]e|snap|half|side|full ?screen)\b/,
};

/** The command, when the person's words bear it out; else null. */
export function bornOut(command: string, text: string): Instant | null {
  const line = command.trim().split('\n')[0].replace(/^["'`]+|["'`.]+$/g, '').trim();
  if (!line || line.length > 60 || /^none\b/i.test(line)) return null;
  const did = matchInstant(line);
  if (!did) return null;
  const said = plain(text);
  const ok = ((): boolean => {
    switch (did.kind) {
      case 'volume':
        if (!/\b(volume|sound|audio|loud|louder|quiet|quieter|softer|noisy|hear|mute|unmute|silence)\b/.test(said)) return false;
        if (typeof did.to === 'number') return new RegExp(`\\b${did.to}\\b`).test(said);
        if (did.to === 'mute') return /\b(mute|silence|no sound|sound off)\b/.test(said) && !/\bunmute\b/.test(said);
        if (did.to === 'unmute') return /\b(unmute|sound (back|on))\b/.test(said);
        return agrees(said, did.to === 'up');
      case 'media':
        if (did.key === 'brightness_up' || did.key === 'brightness_down') return /\b(bright|brighter|brightness|dim|dimmer|dark|darker)\b/.test(said) && agrees(said, did.key === 'brightness_up');
        if (did.key === 'next_track') return /\b(next|skip)\b/.test(said);
        if (did.key === 'previous_track') return /\b(previous|last|back)\b/.test(said);
        return did.key === 'play_pause' && /\b(pause|play|resume|unpause)\b/.test(said) && /\b(song|music|track|video|podcast|movie|film|it|this|playing)\b/.test(said);
      case 'setting': {
        const on = /\b(on|enable|use|want)\b/.test(said);
        const off = /\b(off|disable)\b/.test(said);
        return (did.name === 'wifi' ? /\bwifi\b/ : /\b(dark|light|night)\b/).test(said) && (did.on ? on && !off : off);
      }
      case 'open':
      case 'focus':
      case 'mac':
        return named(line, said);
      case 'window':
        return did.action !== 'quit' && ABOUT.window!.test(said) && (!did.app || named(did.app, said)) && !(/left/.test(did.action) && !/\bleft\b/.test(said)) && !(/right/.test(did.action) && !/\bright\b/.test(said));
      case 'scroll':
        return ABOUT.scroll!.test(said) && !new RegExp(`\\b${did.dir === 'up' ? 'down' : 'up'}\\b`).test(said);
      case 'zoom':
      case 'tab':
      case 'browse':
        return ABOUT[did.kind]!.test(said);
      default:
        return false;
    }
  })();
  return ok ? did : null;
}
