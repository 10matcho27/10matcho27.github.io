import { describe, expect, it } from 'vitest';
import { NARROW, POINTER, TILT_BEFORE, WIDE, stepSpring, type Spring } from '../../src/scene/stage';

// Runs a spring toward `target` for `seconds` at a frame time of `dt`, and returns every position.
function run(s: Spring, target: number, [omega, zeta]: number[], seconds: number, dt = 1 / 60): number[] {
  const path: number[] = [];
  for (let t = 0; t < seconds - 1e-9; t += dt) {
    stepSpring(s, target, omega, zeta, dt);
    path.push(s.x);
  }
  return path;
}

describe('the pointer turning the camera', () => {
  it('turns it two to three times as far as before, within each scene\'s room', () => {
    for (const table of [WIDE, NARROW]) {
      table.forEach((pose, scene) => {
        const [side, up, down] = pose.tilt;
        expect(side / TILT_BEFORE.az, `scene ${scene}, sideways`).toBeGreaterThanOrEqual(1.8);
        expect(side / TILT_BEFORE.az, `scene ${scene}, sideways`).toBeLessThanOrEqual(3);
        expect(Math.max(up, down) / TILT_BEFORE.el, `scene ${scene}, up or down`).toBeGreaterThanOrEqual(2.2);
        expect(Math.max(up, down) / TILT_BEFORE.el, `scene ${scene}, up or down`).toBeLessThanOrEqual(3);
        // the camera never comes down to the subject's own plane
        expect(pose.el - down, `scene ${scene}`).toBeGreaterThan(0.12);
      });
      // the wafer does not rise further into the name above it than it did
      expect(table[0].tilt[1]).toBeLessThanOrEqual(TILT_BEFORE.el);
    }
  });

  it('follows quickly, overshoots a little and stops dead', () => {
    const s = { x: 0, v: 0 };
    const path = run(s, 1, POINTER.follow, 2);
    const reached = path.findIndex((x) => x >= 0.9) / 60;
    expect(reached).toBeGreaterThan(0.1); // not a jump
    expect(reached).toBeLessThan(0.35);
    const peak = Math.max(...path);
    expect(peak).toBeGreaterThan(1.01); // springy
    expect(peak).toBeLessThan(1.09);
    // at rest it is exactly there: nothing left to tremble
    expect(s).toEqual({ x: 1, v: 0 });
    expect(path.slice(90).every((x) => Math.abs(x - 1) < 0.01)).toBe(true);
  });

  it('eases back to rest without swinging past it once the pointer has left', () => {
    const s = { x: 1, v: 0 };
    const path = run(s, 0, POINTER.release, 3);
    expect(Math.min(...path)).toBeGreaterThanOrEqual(-1e-3);
    expect(path[30]).toBeGreaterThan(0.25); // soft: still on its way after half a second
    expect(path[110]).toBeLessThan(0.05);
    expect(s).toEqual({ x: 0, v: 0 });
  });

  it('keeps its head on a slow machine and when no time has passed', () => {
    const slow = { x: 0, v: 0 };
    const path = run(slow, 1, POINTER.follow, 3, 0.1);
    expect(Math.max(...path)).toBeLessThan(1.1);
    expect(slow).toEqual({ x: 1, v: 0 });
    const still = { x: 0.3, v: 0.5 };
    stepSpring(still, 1, POINTER.follow[0], POINTER.follow[1], 0);
    expect(still).toEqual({ x: 0.3, v: 0.5 });
  });
});
