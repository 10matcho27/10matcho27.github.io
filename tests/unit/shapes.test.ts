import { describe, expect, it } from 'vitest';
import { SCENES, SEGMENT_COUNT, cellArray, normalise, project } from '../../src/scene/shapes';

describe('shapes', () => {
  it('lists the four scenes in order', () => {
    expect(SCENES.map((s) => s.name)).toEqual(['wafer', 'chip', 'cellArray', 'layers']);
  });

  for (const s of SCENES) {
    it(`normalises ${s.name} to a finite, bounded, deterministic buffer`, () => {
      const p = normalise(s.build(), SEGMENT_COUNT);
      expect(p.length).toBe(SEGMENT_COUNT * 6);
      expect([...p].every(Number.isFinite)).toBe(true);
      expect(Math.max(...[...p].map(Math.abs))).toBeLessThan(2.0);
      expect(normalise(s.build(), SEGMENT_COUNT)).toEqual(p);
    });
  }

  it('decimates instead of truncating when there are too many segments', () => {
    expect(normalise(cellArray(), 900).length).toBe(900 * 6);
  });

  it('projects the origin to the centre with its own depth', () => {
    const view = SCENES[0].view;
    const [x, y, z] = project(0, 0, 0, view, 0, 0);
    expect(x).toBeCloseTo(0);
    expect(y).toBeCloseTo(0);
    expect(z).toBeCloseTo(0);
  });
});
