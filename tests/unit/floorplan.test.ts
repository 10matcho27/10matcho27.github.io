import { describe, expect, it } from 'vitest';
import {
  CELL_REGION,
  CHIP_HALF,
  COL_PITCH,
  HERO_MACRO,
  MACROS,
  PADS,
  ROW_PITCH,
  arrayExtent,
  macroTop,
  planMacro,
  type Rect,
  type RegionKind,
} from '../../src/scene/layout';
import { chip } from '../../src/scene/shapes';

const area = (r: Rect) => (r.x1 - r.x0) * (r.z1 - r.z0);
const overlap = (a: Rect, b: Rect) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 1e-9 && Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > 1e-9;
const inside = (r: Rect, o: Rect) => r.x0 >= o.x0 - 1e-9 && r.x1 <= o.x1 + 1e-9 && r.z0 >= o.z0 - 1e-9 && r.z1 <= o.z1 + 1e-9;
const COLUMN_STRIP: RegionKind[] = ['shift', 'mux', 'sense', 'write', 'io'];

describe('memory macro floorplan', () => {
  it('mirrors the two arrays of the large macro about the middle of its decoder', () => {
    const m = HERO_MACRO;
    const mid = (m.spine.x0 + m.spine.x1) / 2;
    expect(m.banks).toHaveLength(2);
    expect(mid).toBeCloseTo((m.outline.x0 + m.outline.x1) / 2, 9);
    const [left, right] = m.banks;
    expect(mid - left.x1).toBeCloseTo(right.x0 - mid, 9);
    expect(mid - left.x0).toBeCloseTo(right.x1 - mid, 9);
    expect(left.z0).toBeCloseTo(right.z0, 9);
    expect(left.z1).toBeCloseTo(right.z1, 9);
    // and every part of the left array has its twin on the right, bar the tracking column
    const twin = (k: RegionKind) => (k === 'tracking' ? 'edge' : k);
    const parts = (bank: number) => m.regions.filter((r) => r.bank === bank);
    for (const r of parts(0)) {
      const match = parts(1).some(
        (q) => twin(q.kind) === twin(r.kind) && Math.abs(2 * mid - q.x1 - r.x0) < 1e-9 && Math.abs(2 * mid - q.x0 - r.x1) < 1e-9 && Math.abs(q.z0 - r.z0) < 1e-9 && Math.abs(q.z1 - r.z1) < 1e-9,
      );
      expect(match, `${r.kind} at x ${r.x0.toFixed(3)}`).toBe(true);
    }
  });

  it('gives the arrays 70 to 80 percent of the large macro', () => {
    const share = HERO_MACRO.banks.reduce((sum, b) => sum + area(b), 0) / area(HERO_MACRO.outline);
    expect(share).toBeGreaterThan(0.7);
    expect(share).toBeLessThan(0.8);
  });

  it('puts the column strip, the control block and the pins in front of the arrays, in order', () => {
    for (const m of MACROS) {
      const front = Math.max(...m.banks.map((b) => b.z1));
      const below = m.regions.filter((r) => COLUMN_STRIP.includes(r.kind) || r.kind === 'control' || r.kind === 'pins');
      expect(below.length).toBeGreaterThan(0);
      for (const r of below) expect(r.z0).toBeGreaterThanOrEqual(front - 1e-9);
      m.banks.forEach((b, bank) => {
        const strip = COLUMN_STRIP.map((kind) => m.regions.find((r) => r.kind === kind && r.bank === bank)!);
        let z = b.z1;
        for (const r of strip) {
          // each band starts where the one before ended and is as wide as its array
          expect(r.z0).toBeCloseTo(z, 9);
          expect([r.x0, r.x1]).toEqual([b.x0, b.x1]);
          z = r.z1;
        }
        const pins = m.regions.find((r) => r.kind === 'pins' && r.bank === bank)!;
        expect(pins.z0).toBeCloseTo(z, 9);
      });
      // the control block sits under the decoder, level with the column strip
      const control = m.regions.find((r) => r.kind === 'control')!;
      expect([control.x0, control.x1]).toEqual([m.spine.x0, m.spine.x1]);
      expect(control.z0).toBeCloseTo(m.spine.z1, 9);
    }
  });

  it('lays the parts out without overlaps, inside their macro', () => {
    for (const m of MACROS) {
      for (const r of m.regions) {
        expect(area(r)).toBeGreaterThan(0);
        expect(inside(r, m.outline), r.kind).toBe(true);
      }
      for (let i = 0; i < m.regions.length; i++) {
        for (let j = i + 1; j < m.regions.length; j++) {
          expect(overlap(m.regions[i], m.regions[j]), `${m.regions[i].kind} over ${m.regions[j].kind}`).toBe(false);
        }
      }
      // an array is covered exactly by its cells, strap rows and ring
      m.banks.forEach((b, bank) => {
        const within = m.regions.filter((r) => r.bank === bank && inside(r, b));
        expect(within.reduce((sum, r) => sum + area(r), 0)).toBeCloseTo(area(b), 9);
      });
    }
  });

  it('keeps the macros apart, and inside the pad ring', () => {
    const core = PADS.at - PADS.halfWidth;
    for (let i = 0; i < MACROS.length; i++) {
      const o = MACROS[i].outline;
      expect(Math.max(Math.abs(o.x0), Math.abs(o.x1), Math.abs(o.z0), Math.abs(o.z1))).toBeLessThan(core);
      for (let j = i + 1; j < MACROS.length; j++) expect(overlap(o, MACROS[j].outline)).toBe(false);
    }
    expect(PADS.at + PADS.halfWidth).toBeLessThan(CHIP_HALF);
  });

  it('has strap rows across the arrays, a ring of edge cells and one tracking column at an outer edge', () => {
    const m = HERO_MACRO;
    for (let bank = 0; bank < 2; bank++) {
      const straps = m.regions.filter((r) => r.kind === 'strap' && r.bank === bank);
      expect(straps).toHaveLength(m.spec.bands - 1);
      expect(m.regions.filter((r) => r.kind === 'array' && r.bank === bank)).toHaveLength(m.spec.bands);
      for (const r of straps) expect([r.x0, r.x1]).toEqual([m.cells[bank].x0, m.cells[bank].x1]);
    }
    for (const mm of MACROS) {
      const tracking = mm.regions.filter((r) => r.kind === 'tracking');
      expect(tracking).toHaveLength(1);
      // farthest from the word-line drivers
      expect(tracking[0].x1).toBeCloseTo(mm.banks[mm.banks.length - 1].x1, 9);
    }
    expect(m.regions.filter((r) => r.kind === 'edge').length).toBe(7);
  });

  it('uses one bit cell in every macro, and pitches the columns to it', () => {
    for (const m of MACROS) {
      for (const c of m.cells) {
        expect(c.x1 - c.x0).toBeCloseTo(m.spec.cols * COL_PITCH, 9);
        expect(c.z1 - c.z0).toBeCloseTo(m.spec.rows * ROW_PITCH, 9);
      }
      expect(m.spec.cols % m.spec.mux).toBe(0);
    }
    expect(new Set(MACROS.map((m) => `${m.spec.cols}x${m.spec.rows}`)).size).toBe(MACROS.length);
  });

  it('keeps the power grid sparse and over the macro', () => {
    for (const m of MACROS) {
      const covered = (m.grid.xs.length * (m.outline.z1 - m.outline.z0) + m.grid.zs.length * (m.outline.x1 - m.outline.x0)) * m.grid.width;
      expect(covered / area(m.outline)).toBeLessThan(0.12);
      for (const x of m.grid.xs) expect(m.cells.some((c) => x > c.x0 && x < c.x1)).toBe(true);
      for (const z of m.grid.zs) expect(z > m.outline.z0 && z < m.outline.z1).toBe(true);
    }
  });

  it('stands the cell array of the next scene in the left array of the large macro', () => {
    expect(CELL_REGION).toBe(HERO_MACRO.cells[0]);
    const tops: number[] = [];
    // the arrays the tiers draw, finest first
    for (const size of [{ cols: 28, rows: 60 }, { cols: 22, rows: 47 }, { cols: 16, rows: 34 }]) {
      const e = arrayExtent(size);
      expect(e.w * e.scaleInMacro).toBeCloseTo(CELL_REGION.x1 - CELL_REGION.x0, 9);
      expect(e.d * e.scaleInMacro).toBeLessThanOrEqual(CELL_REGION.z1 - CELL_REGION.z0 + 1e-9);
      // low relief: the macro is a plateau a few hundredths of the die high
      expect(macroTop(e.scaleInMacro)).toBeLessThan(0.09);
      tops.push(macroTop(e.scaleInMacro));
    }
    expect(tops[0]).toBe(0.04);
  });

  it('plans a single-array macro with the decoder on its left', () => {
    const m = planMacro({ x0: 0, z1: 0, cols: 8, rows: 16, mux: 4, bands: 2, butterfly: false });
    expect(m.banks).toHaveLength(1);
    expect(m.spine.x1).toBeCloseTo(m.banks[0].x0, 9);
  });

  it('draws the still from the same floorplan', () => {
    const lines = chip();
    expect(lines.length).toBeLessThan(600);
    // an outline for every macro: its four corners all appear as line ends
    for (const m of MACROS) {
      for (const [x, z] of [[m.outline.x0, m.outline.z0], [m.outline.x1, m.outline.z1]]) {
        expect(lines.some((l) => Math.abs(l[0] - x) < 1e-9 && Math.abs(l[1] + z) < 1e-9)).toBe(true);
      }
    }
  });
});
