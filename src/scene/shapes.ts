// Pure line geometry for the background scenes. No DOM, no Three.js.
import { CHIP_HALF, COL_PITCH, HERO_MACRO, MACROS, PADS } from './layout';

export type Segment = [number, number, number, number, number, number]; // ax,ay,az,bx,by,bz
export const SEGMENT_COUNT = 1700;

export interface View {
  tilt: number; // rotation about X
  yaw: number; // rotation about Y
  sway: number; // yaw oscillation amplitude
  spin: number; // rad/s about the shape's own Z
  scale: number;
  ox: number;
  oy: number;
  alpha: number;
}

const CAMERA_DISTANCE = 3.4;

export function wafer(): Segment[] {
  const s: Segment[] = [];
  const n = 96;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const b = ((i + 1) / n) * Math.PI * 2;
    s.push([Math.cos(a), Math.sin(a), 0, Math.cos(b), Math.sin(b), 0]);
  }
  for (let k = -7; k <= 7; k++) {
    const x = k * 0.13;
    const h = Math.sqrt(Math.max(0, 1 - x * x)) * 0.985;
    s.push([x, -h, 0, x, h, 0]);
    s.push([-h, x, 0, h, x, 0]);
  }
  return s;
}

function rect(s: Segment[], x0: number, y0: number, x1: number, y1: number, z: number): void {
  s.push(
    [x0, y0, z, x1, y0, z],
    [x1, y0, z, x1, y1, z],
    [x1, y1, z, x0, y1, z],
    [x0, y1, z, x0, y0, z],
  );
}

/**
 * The die as a line drawing, from the same floorplan as the solid one: memory macros on a bare die,
 * the large one across the front with its two arrays either side of the decoder. x is the die's x,
 * y is toward the back of the die (the solid die's -z).
 */
export function chip(): Segment[] {
  const s: Segment[] = [];
  const E = CHIP_HALF;
  rect(s, -E, -E, E, E, 0);
  rect(s, -E, -E, E, E, -0.12);
  for (const [cx, cy] of [[-E, -E], [E, -E], [E, E], [-E, E]]) s.push([cx, cy, 0, cx, cy, -0.12]);
  for (let i = -(PADS.count - 1) / 2; i <= (PADS.count - 1) / 2; i++) {
    // pad ring
    const t = i * PADS.pitch;
    const a = PADS.at - PADS.halfWidth;
    const b = PADS.at + PADS.halfWidth;
    s.push([t, a, 0, t, b, 0], [t, -a, 0, t, -b, 0], [a, t, 0, b, t, 0], [-a, t, 0, -b, t, 0]);
  }
  for (const m of MACROS) {
    const hero = m === HERO_MACRO;
    const o = m.outline;
    rect(s, o.x0, -o.z1, o.x1, -o.z0, 0);
    // row decoder and word-line drivers
    rect(s, m.spine.x0, -m.spine.z1, m.spine.x1, -m.spine.z0, 0);
    m.cells.forEach((c, bank) => {
      const b = m.banks[bank];
      rect(s, b.x0, -b.z1, b.x1, -b.z0, 0);
      // bit lines down the array, strap rows across it
      const every = hero ? 2 : 4;
      for (let col = every; col < m.spec.cols; col += every) {
        const x = c.x0 + col * COL_PITCH;
        s.push([x, -c.z0, 0, x, -c.z1, 0]);
      }
      for (const r of m.regions) {
        if (r.bank !== bank) continue;
        if (r.kind === 'strap') s.push([c.x0, -(r.z0 + r.z1) / 2, 0, c.x1, -(r.z0 + r.z1) / 2, 0]);
        // the column strip: a line under each band, and a tick for each sense amplifier
        if (r.kind === 'mux' || r.kind === 'sense' || r.kind === 'write' || r.kind === 'io') s.push([b.x0, -r.z1, 0, b.x1, -r.z1, 0]);
        if (r.kind === 'sense' && hero) {
          for (let x = c.x0; x < c.x1 + 1e-9; x += m.spec.mux * COL_PITCH) s.push([x, -r.z0, 0, x, -r.z1, 0]);
        }
      }
    });
    const control = m.regions.find((r) => r.kind === 'control');
    if (control) rect(s, control.x0, -control.z1, control.x1, -control.z0, 0);
  }
  return s;
}

export function cellArray(): Segment[] {
  const s: Segment[] = [];
  const cols = 22;
  const rows = 12;
  const d = 0.17;
  const W = (cols * d) / 2;
  const H = (rows * d) / 2;
  const q = 0.032;
  for (let r = 0; r <= rows; r++) {
    const y = -H + r * d;
    s.push([-W, y, 0, W, y, 0]);
  }
  for (let c = 0; c <= cols; c++) {
    const x = -W + c * d;
    s.push([x - 0.02, -H, 0, x - 0.02, H, 0], [x + 0.02, -H, 0, x + 0.02, H, 0]);
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = -W + (c + 0.5) * d;
      const y = -H + (r + 0.5) * d;
      rect(s, x - q, y - q, x + q, y + q, 0.03);
    }
  }
  return s;
}

export function layers(): Segment[] {
  const s: Segment[] = [];
  for (let L = 0; L < 5; L++) {
    const y = -0.62 + L * 0.31;
    s.push(
      [-0.85, y, -0.55, 0.85, y, -0.55],
      [0.85, y, -0.55, 0.85, y, 0.55],
      [0.85, y, 0.55, -0.85, y, 0.55],
      [-0.85, y, 0.55, -0.85, y, -0.55],
    );
    for (let i = -4; i <= 4; i++) {
      if (L % 2 === 0) s.push([-0.78, y, i * 0.11, 0.78, y, i * 0.11]);
      else s.push([i * 0.17, y, -0.48, i * 0.17, y, 0.48]);
    }
    if (L < 4) {
      for (let v = 0; v < 14; v++) {
        const vx = (((v * 37 + L * 13) % 9) - 4) * 0.17;
        const vz = (((v * 23 + L * 7) % 9) - 4) * 0.11;
        s.push([vx, y, vz, vx, y + 0.31, vz]);
      }
    }
  }
  return s;
}

function len2(g: Segment): number {
  const x = g[3] - g[0];
  const y = g[4] - g[1];
  const z = g[5] - g[2];
  return x * x + y * y + z * z;
}

function sortKey(g: Segment): number {
  return g[0] + g[3] + 0.35 * (g[1] + g[4]);
}

/**
 * Bring a shape to exactly `count` segments and pack it into a Float32Array.
 * Fewer segments: split the longest ones. More: keep every k-th in original order.
 * Result is sorted along x + 0.35y (midpoint) so the sweep highlight travels spatially.
 */
export function normalise(segments: Segment[], count: number): Float32Array {
  let s = segments.slice();
  if (s.length > count) {
    const n = s.length;
    s = Array.from({ length: count }, (_, i) => s[Math.floor((i * n) / count)]);
  }
  while (s.length < count) {
    const add = Math.min(count - s.length, Math.max(1, s.length >> 2));
    s.sort((a, b) => len2(b) - len2(a));
    for (let i = 0; i < add; i++) {
      const g = s[i];
      const mx = (g[0] + g[3]) / 2;
      const my = (g[1] + g[4]) / 2;
      const mz = (g[2] + g[5]) / 2;
      s[i] = [g[0], g[1], g[2], mx, my, mz];
      s.push([mx, my, mz, g[3], g[4], g[5]]);
    }
  }
  s.sort((a, b) => sortKey(a) - sortKey(b));
  const f = new Float32Array(count * 6);
  for (let k = 0; k < count; k++) f.set(s[k], k * 6);
  return f;
}

export const SCENES: { name: 'wafer' | 'chip' | 'cellArray' | 'layers'; build: () => Segment[]; view: View }[] = [
  { name: 'wafer', build: wafer, view: { tilt: -1.08, yaw: 0.0, sway: 0.06, spin: 0.1, scale: 1.0, ox: 0, oy: 0.15, alpha: 0.6 } },
  { name: 'chip', build: chip, view: { tilt: -0.7, yaw: -0.5, sway: 0.1, spin: 0, scale: 0.92, ox: 0.2, oy: 0.02, alpha: 0.95 } },
  { name: 'cellArray', build: cellArray, view: { tilt: -0.55, yaw: 0.0, sway: 0.05, spin: 0, scale: 1.25, ox: 0, oy: 0.1, alpha: 0.36 } },
  { name: 'layers', build: layers, view: { tilt: 0.42, yaw: 0.65, sway: 0.16, spin: 0, scale: 0.95, ox: -0.2, oy: 0.0, alpha: 0.95 } },
];

/**
 * Own-axis spin, X tilt (view.tilt), Y yaw, then perspective (camera distance 3.4).
 * Returns [x, y, depth] where x/y are in unit space (y up), before pixel scaling.
 */
export function project(x: number, y: number, z: number, view: View, spin: number, yaw: number): [number, number, number] {
  const cs = Math.cos(spin);
  const ss = Math.sin(spin);
  const ct = Math.cos(view.tilt);
  const st = Math.sin(view.tilt);
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const x1 = x * cs - y * ss;
  const y1 = x * ss + y * cs;
  const y2 = y1 * ct - z * st;
  const z2 = y1 * st + z * ct;
  const x3 = x1 * cy + z2 * sy;
  const z3 = -x1 * sy + z2 * cy;
  const p = CAMERA_DISTANCE / (CAMERA_DISTANCE - z3);
  return [x3 * p, y2 * p, z3];
}
