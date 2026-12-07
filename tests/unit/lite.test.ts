import { describe, expect, it } from 'vitest';
import { locate, placeFrame } from '../../src/scene/lite';
import { LITE } from '../../src/scene/liteManifest';
import { NARROW, WIDE, blankPose, fitStackPose, type TextLayout } from '../../src/scene/stage';

describe('locate', () => {
  const at = [0, 0.1, 0.2, 0.6, 1];
  it('stays on the first and the last frame outside the list', () => {
    expect(locate(-1, at)).toBe(0);
    expect(locate(0, at)).toBe(0);
    expect(locate(1, at)).toBe(4);
    expect(locate(7, at)).toBe(4);
  });
  it('lands on a frame at its own position', () => {
    expect(locate(0.1, at)).toBe(1);
    expect(locate(0.2, at)).toBe(2);
    expect(locate(0.6, at)).toBe(3);
  });
  it('gives the share of the way to the next frame in between', () => {
    expect(locate(0.05, at)).toBeCloseTo(0.5, 10);
    expect(locate(0.3, at)).toBeCloseTo(2.25, 10);
    expect(locate(0.9, at)).toBeCloseTo(3.75, 10);
  });
  it('copes with an empty list', () => {
    expect(locate(0.5, [])).toBe(0);
  });
});

describe('placeFrame', () => {
  const frame = { width: 1280, height: 800 };
  it('fills a viewport of the frame\'s own shape exactly', () => {
    expect(placeFrame(frame, [0.75, 0.3], [0.75, 0.3], 1280, 800)).toEqual([0, 0, 1280, 800]);
    expect(placeFrame(frame, [0.75, 0.3], [0.75, 0.3], 640, 400)).toEqual([0, 0, 640, 400]);
  });
  it('covers a viewport of another shape and keeps the subject at its place', () => {
    // squarer: the frame is cut left and right, and the subject's point stays at its share of the width
    const [x, y, w, h] = placeFrame(frame, [0.75, 0.5], [0.75, 0.5], 900, 800);
    expect([y, w, h]).toEqual([0, 1280, 800]);
    expect(x + 0.75 * w).toBeCloseTo(0.75 * 900, 6);
    // wider: cut top and bottom
    const wide = placeFrame(frame, [0.5, 0.9], [0.5, 0.9], 1920, 1080);
    expect(wide[2]).toBe(1920);
    expect(wide[3]).toBe(1200);
    expect(wide[1] + 0.9 * wide[3]).toBeCloseTo(0.9 * 1080, 6);
  });
  it('grows a little where the subject has to move further than the frame can', () => {
    // a short window pushes the wafer down, out of the way of the text
    const [x, y, w, h] = placeFrame(frame, [0.5, 0.91], [0.5, 1.0], 1280, 800);
    expect(w / 1280).toBeGreaterThan(1.05);
    expect(w / 1280).toBeLessThanOrEqual(1.2 + 1e-9);
    expect(y + 0.91 * h).toBeCloseTo(800, 6);
    expect(x + 0.5 * w).toBeCloseTo(640, 6);
    // but only so far
    expect(placeFrame(frame, [0.5, 0.5], [0.5, 1.4], 1280, 800)[2]).toBeCloseTo(1280 * 1.2, 6);
  });
  it('never leaves an edge of the viewport bare', () => {
    for (const onScreen of [[0, 0], [1, 1], [0.2, 0.9], [0.9, 0.1]] as [number, number][]) {
      for (const [width, height] of [[1280, 800], [949, 612], [1920, 1080], [390, 844], [1000, 1400]]) {
        const [x, y, w, h] = placeFrame(frame, [0.5, 0.5], onScreen, width, height);
        expect(x).toBeLessThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(0);
        expect(x + w).toBeGreaterThanOrEqual(width - 1e-6);
        expect(y + h).toBeGreaterThanOrEqual(height - 1e-6);
      }
    }
  });
});

describe('the lite frame sets', () => {
  // the files on disk (their names only: nothing is loaded)
  const onDisk = Object.keys(import.meta.glob('../../public/scene-lite/*/*.webp'));
  for (const name of ['wide', 'tall'] as const) {
    const set = LITE[name];
    it(`${name}: the frames cover the whole story in order`, () => {
      expect(set.at[0]).toBe(0);
      expect(set.at[set.at.length - 1]).toBe(4);
      for (let i = 1; i < set.at.length; i++) expect(set.at[i]).toBeGreaterThan(set.at[i - 1]);
      // every scene has a frame of its own, settled
      for (const scene of [0, 1, 2, 3]) expect(set.at).toContain(scene);
    });
    it(`${name}: one file per frame`, () => {
      const files = onDisk
        .filter((path) => path.includes(`/scene-lite/${name}/`))
        .map((path) => path.slice(path.lastIndexOf('/') + 1))
        .sort();
      expect(files).toEqual(set.at.map((_, k) => `${String(k).padStart(3, '0')}.webp`));
    });
    it(`${name}: the stack sits inside the frame`, () => {
      for (const v of set.stack) {
        expect(v).toBeGreaterThan(0);
        expect(v).toBeLessThan(1);
      }
    });
  }
  it('is taken at the shapes the poses are framed for', () => {
    expect(LITE.wide.width / LITE.wide.height).toBeCloseTo(1.6, 2);
    expect(LITE.tall.width).toBeLessThan(LITE.tall.height);
  });
});

describe('fitStackPose', () => {
  const layout = (over: Partial<TextLayout> = {}): TextLayout => ({
    head: { left: 0.08, top: 0.3, right: 0.56, bottom: 0.48 },
    row: { left: 0, top: 0.52, right: 1, bottom: 0.94 },
    top: 0.06,
    pinned: true,
    ...over,
  });
  it('puts the stack beside the heading and above the row on a wide screen', () => {
    const p = fitStackPose(layout(), 1280, 800, blankPose());
    expect(0.5 + p.ox).toBeCloseTo((0.6 + 1) / 2, 6);
    expect(0.5 + p.oy).toBeCloseTo((0.06 + 0.52) / 2, 6);
    expect(p.dist).toBeGreaterThanOrEqual(WIDE[3].dist);
    // the shade lies over the row, across the screen
    expect(p.scrim[1]).toBeCloseTo((0.52 + 0.94) / 2, 6);
    expect(p.scrim[2]).toBeGreaterThan(0.5);
    expect(p.scrim[4]).toBe(WIDE[3].scrim[4]);
  });
  it('puts it above the heading on a narrow screen', () => {
    const p = fitStackPose(layout({ head: { left: 0.1, top: 0.45, right: 0.9, bottom: 0.56 } }), 390, 844, blankPose());
    expect(p.ox).toBeCloseTo(0, 6);
    expect(0.5 + p.oy).toBeCloseTo((0.06 + 0.45) / 2, 6);
    expect(p.dist).toBeGreaterThanOrEqual(NARROW[3].dist);
  });
  it('leaves it in the middle, well dimmed, when the text scrolls or leaves no room', () => {
    for (const lay of [layout({ pinned: false }), layout({ head: { left: 0.08, top: 0.3, right: 0.9, bottom: 0.48 } })]) {
      const p = fitStackPose(lay, 1280, 800, blankPose());
      expect([p.ox, p.oy]).toEqual([0, 0]);
      expect(p.scrim[4]).toBe(0.9);
    }
  });
});
