import { describe, expect, it } from 'vitest';
import { ease, sceneState, textOpacity } from '../../src/scene/timeline';

const tops = [0, 1000, 2000, 3000];

describe('sceneState', () => {
  it('stays on the first pair before and inside the hold', () => {
    expect(sceneState(-50, tops, 0.2)).toEqual({ from: 0, to: 1, t: 0 });
    expect(sceneState(100, tops, 0.2)).toEqual({ from: 0, to: 1, t: 0 });
  });
  it('progresses after the hold', () => {
    const s = sceneState(600, tops, 0.2);
    expect(s.from).toBe(0);
    expect(s.to).toBe(1);
    expect(s.t).toBeCloseTo(0.5, 10);
  });
  it('moves to the next pair at the next top', () => {
    expect(sceneState(1000, tops, 0.2)).toEqual({ from: 1, to: 2, t: 0 });
  });
  it('clamps at the last scene', () => {
    expect(sceneState(9999, tops, 0.2)).toEqual({ from: 3, to: 3, t: 0 });
  });
  it('handles no scenes', () => {
    expect(sceneState(0, [], 0.2)).toEqual({ from: 0, to: 0, t: 0 });
  });
});

describe('ease', () => {
  it('hits 0, 0.5, 1', () => {
    expect([ease(0), ease(0.5), ease(1)]).toEqual([0, 0.5, 1]);
  });
});

describe('textOpacity', () => {
  it('is fully visible at the top', () => {
    expect(textOpacity(0, false)).toBe(1);
  });
  it('is hidden well before and after', () => {
    expect(textOpacity(-0.6, false)).toBe(0);
    expect(textOpacity(0.5, false)).toBe(0);
  });
  it('stays visible on the last scene', () => {
    expect(textOpacity(2, true)).toBe(1);
  });
  it('never returns negative zero', () => {
    expect(Object.is(textOpacity(-0.6, false), 0)).toBe(true);
  });
});
