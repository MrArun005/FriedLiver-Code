// Code in the person's own Blender, in a chat voice began: it can do anything they can, so what a yes covers is narrow.
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BLENDER_ALLOWED, BLENDER_ASKS, BLENDER_ASKS_AGAIN, BLENDER_TOO_LONG, blenderStep, onlyModels } from '../src/shared/blenderLink';
import { disposeCores, gitRepo, makeCore } from './helpers';

afterEach(disposeCores);

const CUBE = "import bpy, bmesh, math\nfrom mathutils import Vector\nbm = bmesh.new()\nbmesh.ops.create_cube(bm, size=1)\nbpy.ops.mesh.primitive_plane_add(size=2)\nbpy.context.object.name = 'Body'";

describe('what the code may do on an earlier yes', () => {
  it('is modelling', () => {
    expect(onlyModels(CUBE)).toBe(true);
    expect(onlyModels('import bpy\nfor o in bpy.data.objects: print(o.name)')).toBe(true);
  });

  it.each([
    'import os', 'import bpy, subprocess', 'import bpy; import shutil', 'from urllib import request', 'if 1: import socket', 'from os import path', 'import\\\n os', 'import bpy as b, os as c', '(lambda: 0)()\nx = 1; import pty',
    "open('/etc/passwd')", 'e = eval\ne("1")', "exec(bpy.data.texts['h'].as_string())", "__import__('os')", "().__class__", "getattr(bpy, 'a' + 'pp')",
    "bpy.ops.wm.save_as_mainfile(filepath='/x')", 'bpy.ops.wm.quit_blender()', 'from bpy import ops as o', "bpy.ops . script.python_file_run()", 'bpy.ops.render.render(write_still=True)', 'bpy.app.timers.register(f)', "bpy.utils.register_class(X)",
    "bpy.data.libraries.load('/x')", "import numpy\nnumpy.savez_compressed('/x', a)", "import random\nrandom._os.system('x')", 'from random import _os', "import collections\ncollections._sys.modules['os']", 'g = (x for x in [1])\ng.gi_frame.f_builtins["op" + "en"]', 'f.func_code', 'import functools',
    "b = bpy\nb.utils.execfile('/x')", 'import bpy as b', 'f(bpy)', 'u = bpy.context\nu.x.utils.execfile', 'f = img.save\nf()', "setattr(img, 'file' + 'path_raw', '/x')", 'x = [bpy]',
    "x = '#'; (img. # c\nsave_render('/x'))", "x = 1 # c\rimport os", "x = 1 # c\rimg.save()", "import\\\r os",
    "(img. # c\nsave_render('/x'))", "(bpy.data.images. # c\nload('/x'))", 'match img:\n  case T(save=f): f()', "(bpy # c\n.utils)",
    "bpy.data.images.load('/x')", 'bpy.context.window_manager.clipboard', 'from bpy import app as a', 'bpy.app.driver_namespace', "n.new('ShaderNodeScript')", "nodes.new('CompositorNodeOutputFile')", 'import mathutils.os', "o.driver_add('location')", 'bpy.ops.export_scene.gltf()', '', '\uff4fpen("/x")',
  ])('is not %j', (code) => expect(onlyModels(code)).toBe(false));

  it('looking is no such step; what is not the one code tool asks each time', () => {
    for (const t of ['mcp__blender__look', 'mcp__blender__get_scene_info', 'mcp__other__execute_blender_code', undefined]) expect(blenderStep(t, { code: CUBE }), t).toBeUndefined();
    expect(blenderStep('mcp__blender__execute_blender_code', { code: CUBE })).toEqual({ code: CUBE, covered: true });
    expect(blenderStep('mcp__blender__generate_3d', { prompt: 'car' })).toEqual({ code: '{"prompt":"car"}', covered: false });
    expect(blenderStep('mcp__blender__execute_blender_code', undefined)?.covered).toBe(false);
  });
});

describe('on Full auto', () => {
  const setup = async (likeAPerson = true) => {
    const claudeConfig = path.join(await mkdtemp(path.join(os.tmpdir(), 'flx-')), '.claude.json');
    await writeFile(claudeConfig, '{}');
    const core = makeCore(await gitRepo(), { claudeConfig } as never);
    const chat = await core.createChat('claude', { likeAPerson, approval: 'full' } as never);
    const cards = () => core.chat(chat.id)!.items.flatMap((i) => (i.kind === 'permission' ? [i] : []));
    let n = 0;
    const ask = (code: string, tool = 'mcp__blender__execute_blender_code') => {
      const call = { toolCallId: `t${++n}`, title: tool, kind: 'other', rawInput: { code }, _meta: { claudeCode: { toolName: tool } } };
      const options = [{ optionId: 'always', name: 'Always Allow', kind: 'allow_always' }, { optionId: 'yes', name: 'Allow', kind: 'allow_once' }, { optionId: 'no', name: 'Reject', kind: 'reject_once' }];
      return (core as unknown as { askPermission(id: string, r: unknown, s: AbortSignal): Promise<{ outcome: { optionId?: string } }> }).askPermission(chat.id, { sessionId: 's', toolCall: call, options }, new AbortController().signal);
    };
    const waiting = async () => {
      for (let i = 0; i < 100 && !cards().some((c) => !c.answer); i++) await new Promise((r) => setTimeout(r, 10));
      return cards().find((c) => !c.answer);
    };
    const answer = (id: string, o: string) => (core as unknown as { answerPermission(id: string, o: string): void }).answerPermission(id, o);
    return { core, chat, ask, cards, waiting, answer };
  };

  it('the first code of a request asks, with the code on the card; the yes covers modelling, and nothing else', async () => {
    const { core, chat, ask, cards, waiting, answer } = await setup();
    const first = ask(CUBE);
    const card = await waiting();
    expect(card?.detail).toMatchObject({ guard: BLENDER_ASKS, text: CUBE });
    expect(card?.options.map((o) => o.kind)).toEqual(['allow_once', 'reject_once']);
    answer(card!.requestId, 'yes');
    expect((await first).outcome.optionId).toBe('yes');
    expect((await ask(CUBE)).outcome.optionId).toBe('yes');
    expect(cards().at(-1)?.auto).toBe(BLENDER_ALLOWED);
    const out = ask('import os');
    const again = await waiting();
    expect(again?.detail?.guard).toBe(BLENDER_ASKS_AGAIN);
    answer(again!.requestId, 'no');
    expect((await out).outcome.optionId).toBe('no');
    // The next request asks anew.
    await core.send(chat.id, 'hello');
    const next = ask(CUBE);
    const card2 = await waiting();
    expect(card2?.detail?.guard).toBe(BLENDER_ASKS);
    answer(card2!.requestId, 'no');
    await next;
  });

  it('a long step is shown whole, and one too long to show is refused without a card', async () => {
    const { ask, cards, waiting, answer } = await setup();
    const long = `${CUBE}\n${'x = 1\n'.repeat(2000)}import os`;
    const out = ask(long);
    const card = await waiting();
    expect(card?.detail?.text).toBe(long);
    answer(card!.requestId, 'no');
    await out;
    expect((await ask('x = 1\n'.repeat(8000))).outcome.optionId).toBe('no');
    expect(cards().at(-1)?.auto).toBe(BLENDER_TOO_LONG);
  });

  it('a yes to a step that reaches further covers nothing after it', async () => {
    const { ask, waiting, answer } = await setup();
    const out = ask('import os');
    answer((await waiting())!.requestId, 'yes');
    await out;
    const next = ask(CUBE);
    const card = await waiting();
    expect(card?.detail?.guard).toBe(BLENDER_ASKS);
    answer(card!.requestId, 'no');
    await next;
  });
});
