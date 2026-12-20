// A closer look (skydive: "request a sharper crop when small labels or icons are unclear"): system_screenshot_window
// with `crop` and `zoom`, the PNG crop behind it, and what system_ui_act's `observation` takes.
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { parseCall } from '../src/bridge/protocol';
import { cropPng, encodeRgba, MAX_ZOOMED_SIDE, pngSize } from '../src/host/png';

/** A w × h RGBA PNG whose pixel (x, y) is (x, y, 7, 255). */
function grid(w: number, h: number): Buffer {
  const rows = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rows.set([x, y, 7, 255], y * (w * 4 + 1) + 1 + x * 4);
  return encodeRgba(w, h, rows);
}

/** Pixel (x, y) of a PNG this file made, read back through cropPng at zoom 1. */
function at(png: Buffer, x: number, y: number): number[] {
  const one = cropPng(png, { x, y, width: 1, height: 1 }, 1)!.png;
  const back = cropPng(one, { x: 0, y: 0, width: 1, height: 1 }, 1)!;
  expect(back.rect).toEqual({ x: 0, y: 0, width: 1, height: 1 });
  // encodeRgba stores filter 0 rows: the pixel is the first four bytes after the filter byte, inflated.
  return [...decodeFirstPixel(back.png)];
}

function decodeFirstPixel(png: Buffer): Buffer {
  const idatAt = png.indexOf('IDAT', 0, 'latin1');
  const len = png.readUInt32BE(idatAt - 4);
  return inflateSync(png.subarray(idatAt + 4, idatAt + 4 + len)).subarray(1, 5);
}

describe('a closer look at part of a window', () => {
  it('crops the part asked for and enlarges each pixel, sharp', () => {
    const png = grid(40, 30);
    const cut = cropPng(png, { x: 10, y: 5, width: 8, height: 4 }, 3)!;
    expect(cut.rect).toEqual({ x: 10, y: 5, width: 8, height: 4 });
    expect(cut.zoom).toBe(3);
    expect(pngSize(cut.png)).toEqual({ width: 24, height: 12 });
    // (px, py) in the closer look is (10 + px / 3, 5 + py / 3) in the window's picture.
    expect(at(cut.png, 0, 0)).toEqual([10, 5, 7, 255]);
    expect(at(cut.png, 2, 2)).toEqual([10, 5, 7, 255]);
    expect(at(cut.png, 3, 0)).toEqual([11, 5, 7, 255]);
    expect(at(cut.png, 23, 11)).toEqual([17, 8, 7, 255]);
  });

  it('cuts the part to the picture, refuses one outside it, and keeps the result within MAX_ZOOMED_SIDE', () => {
    const png = grid(40, 30);
    expect(cropPng(png, { x: 35, y: 25, width: 50, height: 50 }, 2)!.rect).toEqual({ x: 35, y: 25, width: 5, height: 5 });
    expect(cropPng(png, { x: 40, y: 0, width: 5, height: 5 }, 2)).toBeNull();
    expect(cropPng(Buffer.from('not a png'), { x: 0, y: 0, width: 1, height: 1 }, 2)).toBeNull();
    const wide = grid(1000, 2);
    const big = cropPng(wide, { x: 0, y: 0, width: 1000, height: 2 }, 4)!;
    expect(big.zoom).toBe(2);
    expect(pngSize(big.png)!.width).toBeLessThanOrEqual(MAX_ZOOMED_SIDE);
  });

  it('system_screenshot_window takes crop and zoom together, zoom only with crop, nothing else', () => {
    expect(parseCall('system_screenshot_window', { window: 5, crop: { x: 1, y: 2, width: 30, height: 10 }, zoom: 3 })).toEqual({ tool: 'system_screenshot_window', window: 5, crop: { x: 1, y: 2, width: 30, height: 10 }, zoom: 3 });
    expect(parseCall('system_screenshot_window', { window: 5, crop: { x: 0, y: 0, width: 1, height: 1 } })).toEqual({ tool: 'system_screenshot_window', window: 5, crop: { x: 0, y: 0, width: 1, height: 1 } });
    for (const bad of [{ zoom: 2 }, { crop: { x: 0, y: 0, width: 0, height: 1 } }, { crop: { x: -1, y: 0, width: 1, height: 1 } }, { crop: { x: 0, y: 0, width: 1 } }, { crop: { x: 0, y: 0, width: 1, height: 1, z: 1 } }, { crop: { x: 0, y: 0, width: 1, height: 1 }, zoom: 5 }, { crop: { x: 0.5, y: 0, width: 1, height: 1 } }]) {
      expect(parseCall('system_screenshot_window', { window: 5, ...bad }), JSON.stringify(bad)).toBeNull();
    }
  });

  it('system_ui_act takes an observation id, and nothing that is not one', () => {
    expect(parseCall('system_ui_act', { app: 'Notes', id: '0.1', action: 'press', observation: 'o12' })).toEqual({ tool: 'system_ui_act', app: 'Notes', id: '0.1', action: 'press', observation: 'o12' });
    expect(parseCall('system_ui_act', { app: 'Notes', id: '0.1', action: 'set_value', value: 'x', observation: 'o3' })).toMatchObject({ observation: 'o3' });
    expect(parseCall('system_ui_act', { app: 'Notes', id: '0.1', action: 'press' })).not.toHaveProperty('observation');
    for (const bad of ['12', 'o', 'oX', 'o1234567890', 3]) expect(parseCall('system_ui_act', { app: 'Notes', id: '0.1', action: 'press', observation: bad })).toBeNull();
  });
});
