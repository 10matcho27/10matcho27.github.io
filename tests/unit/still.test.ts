import { describe, expect, it } from 'vitest';
import { SCENES, normalise, wafer } from '../../src/scene/shapes';
import { stillSvg } from '../../src/scene/still';

describe('stillSvg', () => {
  const svg = stillSvg(normalise(wafer(), 200), SCENES[0].view, { w: 800, h: 600 }, '#64d2ff');
  it('is an svg with the stroke colour', () => {
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('#64d2ff');
    expect(svg).toContain('viewBox="0 0 800 600"');
  });
  it('has one moveto per segment', () => {
    expect(svg.match(/M/g)).toHaveLength(200);
  });
});
