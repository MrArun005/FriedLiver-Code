// The chat composer (message box, mic, attach, /, agents and model pills, mode button, send) is
// approved as it is: the workbench restyle must not touch it. Its menus (model, modes, /, typeahead)
// may change; they live in their own section. The packaged-app check is the computed-style
// baseline in scripts/workbench-shots.mjs; this one catches an edit on every push.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// The section lives in webview.css today; the design-system work (ds/components) moves it, unchanged,
// into components.css. Whichever file holds it must hold it unchanged.
const MEDIA = path.resolve(__dirname, '..', 'extensions', 'friedliver-agents', 'media');
const START = '/* ---- Composer (§2.1';
const END = '/* ---- Banners above the composer';
// Change only with the owner's sign-off on the new composer.
// 2026-10-20: owner-authorised v2 restyle (HANDOFF-v2 §B2.3): colours, radii, shadows and the send state; and, on the
// owner's later order ("use the whole screen"), the composer spans the chat's width on the transcript's gutters
// instead of a 680px centred column; and Stop (the send while an agent works) is the pill fill, so the accent
// marks only sending. DOM and controls unchanged.
// 2026-11-03: owner-authorised v3 "Mono" restyle (the prompt must look unlike every other place): the prompt-zone
// tone, edge, lift and focus glow, a two-line resting height, a round send; focus snaps (no animated shadow). DOM and controls unchanged.
// 2026-12-14: owner-authorised Bold v3 restyle ("Yes go redesign most", after being asked whether the message box
// should be redesigned too): a rounder box (--r-block) and the brand's orange for focus; the send's orange comes
// from the tokens. DOM and controls unchanged.
// 2026-12-15: tooltip wording for mid-turn steering, 2026-12-15, owner-delegated: the send button's tooltip while an
// agent works (chat.tsx) no longer says it always waits for the turn to end. Styles unchanged, so the hash is the same.
// 2026-12-30: the owner's five rules for the whole app (hierarchy, 8-point grid, four font sizes, layered glass, ambient
// light): its sizes and spaces moved to the new tokens, and focus is its edge alone, with no halo. DOM and controls unchanged.
// 2026-12-31: owner-approved redesign ("the design is good do the changes"): one + for adding and commands, the agent's
// name and the mode as plain words, the mic beside Send, quiet neutrals and one thin edge.
// 2026-12-31: the same approved boards, now matched by the app ("the design is clean but the app you implemented on top of
// it is really yuck"): the send is white with nothing written too, as every board draws it. DOM and controls unchanged.
// 2026-12-31: "this is the exact design i am expecting" (the owner, with the boards' link): one line at rest at 15px on 24px
// lines, the boards' paddings, and the mic on every system (talk to Maya where the system has no dictation of its own).
// 2026-12-31: the same sign-off, the Menus and Light boards: the + only adds things, the agent's menu holds the model, how
// much it does alone in one list, and the light box is flat on its own fill.
const APPROVED = '1704753947018aa956b360f6828ca15655bb08168e390a27633d981be02106c5';

describe('approved composer', () => {
  it('keeps its styles', () => {
    const css = ['components.css', 'webview.css']
      .map((f) => path.join(MEDIA, f))
      .filter((f) => fs.existsSync(f))
      .map((f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'))
      .find((text) => text.includes(START)) ?? '';
    const a = css.indexOf(START);
    const b = css.indexOf(END);
    expect(a).toBeGreaterThan(-1);
    expect(b).toBeGreaterThan(a);
    const hash = crypto.createHash('sha256').update(css.slice(a, b)).digest('hex');
    expect(hash, 'the composer section changed; it is frozen (WORKBENCH-MODERN-PLAN.md, frozen surfaces)').toBe(APPROVED);
  });
});
