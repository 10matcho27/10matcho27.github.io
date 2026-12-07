// Numbers shared by the procedural textures and the solid geometry, so the miniature dies on the
// wafer, the die itself, the cell array inside its memory macro and the metal stack above the
// cells all describe the same object at four scales. No DOM, no Three.js.

/** Wafer: radius 1, lying in the XZ plane, top surface at y = WAFER_TOP. */
export const WAFER_THICKNESS = 0.016;
export const WAFER_TOP = WAFER_THICKNESS;
export const DIE_PITCH = 0.13;
export const DIE_SIZE = 0.118;
/** Grid index of the die the camera flies into. */
export const HERO_DIE = { i: 1, j: 1 };
export const WAFER_NOTCH_ANGLE = 2.2; // radians in the wafer's own shape plane (far left of the hero view)

/** Die: 2 × CHIP_HALF square, top surface at y = 0. */
export const CHIP_HALF = 0.86;
export const CHIP_THICKNESS = 0.07;

export type BlockKind = 'sram' | 'logic' | 'analog' | 'cap';

export interface Block {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  h: number;
  kind: BlockKind;
  hero?: boolean;
}

function capBank(): Block[] {
  const out: Block[] = [];
  const x0 = -0.47;
  const z0 = -0.53;
  const n = 4;
  const pitchX = (0.39 + 0.02) / n;
  const pitchZ = (0.39 + 0.02) / n;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      out.push({
        x0: x0 + i * pitchX,
        z0: z0 + j * pitchZ,
        x1: x0 + i * pitchX + pitchX - 0.02,
        z1: z0 + j * pitchZ + pitchZ - 0.02,
        h: 0.03 + (((i * 3 + j * 5) % 4) === 0 ? 0.012 : 0),
        kind: 'cap',
      });
    }
  }
  return out;
}

/** Floorplan of the die (x to the right, z toward the viewer). The hero block holds the cell array. */
export const BLOCKS: Block[] = [
  // memory macro A, front left: the one the camera dives into
  { x0: -0.74, z0: -0.02, x1: -0.08, z1: 0.74, h: 0.1, kind: 'sram', hero: true },
  // memory macro B, back right: four banks and a decoder spine
  { x0: 0.04, z0: -0.74, x1: 0.375, z1: -0.32, h: 0.125, kind: 'sram' },
  { x0: 0.405, z0: -0.74, x1: 0.74, z1: -0.32, h: 0.125, kind: 'sram' },
  { x0: 0.04, z0: -0.29, x1: 0.375, z1: 0.14, h: 0.105, kind: 'sram' },
  { x0: 0.405, z0: -0.29, x1: 0.74, z1: 0.14, h: 0.105, kind: 'sram' },
  { x0: 0.378, z0: -0.72, x1: 0.402, z1: 0.12, h: 0.06, kind: 'logic' },
  // logic, front right
  { x0: 0.04, z0: 0.26, x1: 0.3, z1: 0.48, h: 0.05, kind: 'logic' },
  { x0: 0.33, z0: 0.26, x1: 0.74, z1: 0.4, h: 0.068, kind: 'logic' },
  { x0: 0.04, z0: 0.51, x1: 0.3, z1: 0.74, h: 0.082, kind: 'logic' },
  { x0: 0.33, z0: 0.43, x1: 0.52, z1: 0.74, h: 0.044, kind: 'logic' },
  { x0: 0.55, z0: 0.43, x1: 0.74, z1: 0.74, h: 0.072, kind: 'logic' },
  // analog and clocking, back left
  { x0: -0.74, z0: -0.74, x1: -0.5, z1: -0.5, h: 0.055, kind: 'analog' },
  { x0: -0.47, z0: -0.74, x1: -0.08, z1: -0.56, h: 0.085, kind: 'analog' },
  { x0: -0.74, z0: -0.47, x1: -0.5, z1: -0.14, h: 0.11, kind: 'analog' },
  ...capBank(),
];

export const HERO_BLOCK = BLOCKS[0];
/** Centre of the spiral inductor on the clocking block. */
export const INDUCTOR = { x: -0.62, z: -0.62, y: 0.055, r: 0.082 };

/**
 * Signal routes on the die: Manhattan polylines of [x, z], each drawn as a small bus.
 * They run in the channels between the blocks and out to the pad ring.
 */
export const ROUTES: { points: [number, number][]; lanes: number; flip?: boolean }[] = [
  { points: [[-0.8, -0.08], [-0.02, -0.08], [-0.02, 0.2], [0.74, 0.2]], lanes: 5 },
  { points: [[-0.02, 0.8], [-0.02, 0.2]], lanes: 4, flip: true },
  { points: [[-0.02, -0.8], [-0.02, -0.08]], lanes: 3 },
  { points: [[0.8, 0.2], [0.775, 0.2], [0.775, -0.775], [-0.3, -0.775]], lanes: 3, flip: true },
  { points: [[-0.775, 0.5], [-0.775, 0.775], [0.5, 0.775], [0.5, 0.8]], lanes: 3 },
  { points: [[0.315, 0.74], [0.315, 0.2]], lanes: 2 },
  { points: [[-0.485, -0.74], [-0.485, -0.08]], lanes: 2, flip: true },
  { points: [[0.04, 0.495], [0.315, 0.495]], lanes: 2 },
  { points: [[0.535, 0.74], [0.535, 0.415], [0.74, 0.415]], lanes: 2 },
];

/** Cell array: columns along x (word-line direction), rows along z (bit-line direction). */
export const CELL_W = 0.2;
export const CELL_D = 0.1075;

export interface ArraySize {
  cols: number;
  rows: number;
}

export function arrayExtent(size: ArraySize): { w: number; d: number; scaleInMacro: number } {
  const macroW = HERO_BLOCK.x1 - HERO_BLOCK.x0;
  const macroD = HERO_BLOCK.z1 - HERO_BLOCK.z0;
  const scaleInMacro = macroW / (size.cols * CELL_W);
  return { w: size.cols * CELL_W, d: Math.min(size.rows * CELL_D, macroD / scaleInMacro), scaleInMacro };
}

/** Metal stack: six layers, alternating direction, coarser and thicker toward the top. */
export interface MetalLayer {
  alongX: boolean;
  pitch: number;
  width: number;
  thick: number;
  y: number;
}

export const STACK_HALF_X = 0.85;
export const STACK_HALF_Z = 0.6;
export const METAL_LAYERS: MetalLayer[] = [
  { alongX: true, pitch: 0.075, width: 0.034, thick: 0.03, y: 0.0 },
  { alongX: false, pitch: 0.095, width: 0.042, thick: 0.035, y: 0.17 },
  { alongX: true, pitch: 0.125, width: 0.056, thick: 0.045, y: 0.36 },
  { alongX: false, pitch: 0.17, width: 0.08, thick: 0.055, y: 0.57 },
  { alongX: true, pitch: 0.24, width: 0.12, thick: 0.075, y: 0.81 },
  { alongX: false, pitch: 0.36, width: 0.2, thick: 0.11, y: 1.08 },
];
export const STACK_HEIGHT = 1.19;
/** Where the stack stands on the cell array (array units) and its size relative to the cells. */
export const STACK_ON_ARRAY = { x: 0.1, y: 0.27, z: 0.35, scale: 0.8 };

/** Deterministic hash in [0, 1). */
export function hash(a: number, b = 0, c = 0): number {
  const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7 + 1.37) * 43758.5453123;
  return s - Math.floor(s);
}
