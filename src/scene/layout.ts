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

/** Die: 2 × CHIP_HALF square, top surface at y = 0. Its floorplan is at the end of this file. */
export const CHIP_HALF = 0.86;
export const CHIP_THICKNESS = 0.07;

/**
 * Wiring on the bare die between the macros and the pad ring: Manhattan polylines of [x, z], each
 * drawn as a small bus. Faint and still: a channel between the large macro and the small ones, and
 * a trunk down either side to the pads.
 */
export const ROUTES: { points: [number, number][]; lanes: number; flip?: boolean }[] = [
  { points: [[-0.74, -0.176], [0.74, -0.176]], lanes: 6 },
  { points: [[-0.716, -0.176], [-0.716, 0.775], [-0.3, 0.775]], lanes: 3 },
  { points: [[0.716, -0.176], [0.716, 0.775], [0.3, 0.775]], lanes: 3, flip: true },
  { points: [[-0.124, -0.72], [-0.124, -0.176]], lanes: 2 },
  { points: [[0.349, -0.72], [0.349, -0.176]], lanes: 2 },
];

/** Cell array: columns along x (word-line direction), rows along z (bit-line direction). */
export const CELL_W = 0.2;
export const CELL_D = 0.1075;

export interface ArraySize {
  cols: number;
  rows: number;
}

/**
 * The array in its own units, and its size on the die: it fills the cells of the large macro's
 * left array (see the macros below), column for column.
 */
export function arrayExtent(size: ArraySize): { w: number; d: number; scaleInMacro: number } {
  const regionW = CELL_REGION_SIZE.cols * COL_PITCH;
  const regionD = CELL_REGION_SIZE.rows * ROW_PITCH;
  const scaleInMacro = regionW / (size.cols * CELL_W);
  return { w: size.cols * CELL_W, d: Math.min(size.rows * CELL_D, regionD / scaleInMacro), scaleInMacro };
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

// ------------------------------------------------------------------ SRAM macros
//
// The die is a memory test chip: a few SRAM macros of different sizes, all built from the same
// bit cell, one of them large (the one the camera settles on and dives into). Every macro follows
// the textbook floorplan, seen from above with the pins toward the viewer (+z):
//
//   bit-cell array | word-line drivers, row decoder, word-line drivers | bit-cell array
//   level shifters, column mux, sense amplifiers, write drivers, I/O latches (under each array)
//   control and timing where the spine meets the column strip, and a row of pins along the edge
//
// Bit lines run along z, word lines along x. Strap (well-tap) rows break each array into bands, a
// ring of edge cells surrounds it, and the column furthest from the word-line drivers is the
// tracking column that times the sense amplifiers.

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export type RegionKind =
  | 'array' // bit cells
  | 'edge' // ring of edge (dummy) cells
  | 'strap' // well-tap row between two bands of cells
  | 'tracking' // replica column
  | 'decoder' // row decoder
  | 'wldriver' // word-line drivers
  | 'shift' // level shifters between the two supply rails
  | 'mux' // column multiplexer
  | 'sense' // sense amplifiers
  | 'write' // write drivers
  | 'io' // input and output latches
  | 'control' // control and timing
  | 'pins';

export interface Region extends Rect {
  kind: RegionKind;
  /** The array it belongs to (0 is the left one), for the kinds that belong to one. */
  bank?: number;
}

export interface MacroSpec {
  /** Left edge, and the edge the pins are on (toward the viewer). */
  x0: number;
  z1: number;
  /** Bit-cell columns of one array, rows, and columns to one sense amplifier. */
  cols: number;
  rows: number;
  mux: number;
  /** Bands of rows between strap rows. */
  bands: number;
  /** Two arrays mirrored about the decoder; otherwise one array with the decoder on its left. */
  butterfly: boolean;
}

export interface Macro {
  spec: MacroSpec;
  outline: Rect;
  /** The arrays with their ring of edge cells. */
  banks: Rect[];
  /** The bit cells proper, inside each ring. */
  cells: Rect[];
  /** Row decoder and word-line drivers together. */
  spine: Rect;
  regions: Region[];
  /** Upper-metal power straps over the macro: x of those along z, z of those along x. */
  grid: { xs: number[]; zs: number[]; width: number };
}

/** Top of every macro above the die surface: a low plateau, as flat as the eye allows. */
export const MACRO_HEIGHT = 0.04;
/** The cell array stands inside the large macro, this tall from its slab's foot to its top (array units). */
export const ARRAY_RISE = { slab: 0.06, features: 0.225 };
/**
 * The plateau's height where the cell array is drawn at `arrayScale`: a tier with fewer, larger
 * cells needs a little more for the array to fit under the surface.
 */
export function macroTop(arrayScale: number): number {
  return Math.max(MACRO_HEIGHT, (ARRAY_RISE.slab + ARRAY_RISE.features) * arrayScale + 0.002);
}

/** The bit cell's footprint on the die: the same in every macro, as on a real chip. */
export const COL_PITCH = 0.0215;
export const ROW_PITCH = (COL_PITCH * CELL_D) / CELL_W;
/** Columns and rows of one array of the large macro. */
export const CELL_REGION_SIZE: ArraySize = { cols: 28, rows: 60 };

/** Sizes of the periphery, in die units. */
export const PERIPHERY = {
  guard: 0.01, // bare margin inside the outline
  ring: 0.012, // edge cells around an array
  decoder: 0.04,
  driver: 0.03,
  shift: 0.01,
  mux: 0.026,
  sense: 0.04,
  write: 0.026,
  io: 0.026,
  pins: 0.016,
  foot: 0.005, // margin below the pins
};

/** Rows covered by a strap, centred on the boundary between two bands. */
const STRAP_ROWS = 1;

export function planMacro(spec: MacroSpec): Macro {
  const P = PERIPHERY;
  const strip = P.shift + P.mux + P.sense + P.write + P.io;
  const cellW = spec.cols * COL_PITCH;
  const cellD = spec.rows * ROW_PITCH;
  const bankW = cellW + 2 * P.ring;
  const bankD = cellD + 2 * P.ring;
  const spineW = spec.butterfly ? P.decoder + 2 * P.driver : P.decoder + P.driver;
  const width = 2 * P.guard + spineW + (spec.butterfly ? 2 : 1) * bankW;
  const depth = P.guard + bankD + strip + P.pins + P.foot;
  const outline: Rect = { x0: spec.x0, x1: spec.x0 + width, z0: spec.z1 - depth, z1: spec.z1 };
  const zb0 = outline.z0 + P.guard;
  const zb1 = zb0 + bankD;

  const banks: Rect[] = [];
  let spine: Rect;
  if (spec.butterfly) {
    const left = { x0: outline.x0 + P.guard, x1: outline.x0 + P.guard + bankW, z0: zb0, z1: zb1 };
    spine = { x0: left.x1, x1: left.x1 + spineW, z0: zb0, z1: zb1 };
    banks.push(left, { x0: spine.x1, x1: spine.x1 + bankW, z0: zb0, z1: zb1 });
  } else {
    spine = { x0: outline.x0 + P.guard, x1: outline.x0 + P.guard + spineW, z0: zb0, z1: zb1 };
    banks.push({ x0: spine.x1, x1: spine.x1 + bankW, z0: zb0, z1: zb1 });
  }
  const cells = banks.map((b) => ({ x0: b.x0 + P.ring, x1: b.x1 - P.ring, z0: b.z0 + P.ring, z1: b.z1 - P.ring }));

  const regions: Region[] = [];
  const strapZ: number[] = [];
  for (let k = 1; k < spec.bands; k++) strapZ.push(cells[0].z0 + Math.round((spec.rows * k) / spec.bands) * ROW_PITCH);
  const half = (STRAP_ROWS * ROW_PITCH) / 2;
  banks.forEach((b, bank) => {
    const c = cells[bank];
    // the ring: a row of edge cells behind and in front, a column either side; the column away
    // from the word-line drivers of the last array is the tracking column
    const trackingRight = bank === banks.length - 1;
    regions.push({ kind: 'edge', bank, x0: b.x0, x1: b.x1, z0: b.z0, z1: c.z0 });
    regions.push({ kind: 'edge', bank, x0: b.x0, x1: b.x1, z0: c.z1, z1: b.z1 });
    regions.push({ kind: 'edge', bank, x0: b.x0, x1: c.x0, z0: c.z0, z1: c.z1 });
    regions.push({ kind: trackingRight ? 'tracking' : 'edge', bank, x0: c.x1, x1: b.x1, z0: c.z0, z1: c.z1 });
    // bands of cells with strap rows between them
    let from = c.z0;
    for (const z of strapZ) {
      regions.push({ kind: 'array', bank, x0: c.x0, x1: c.x1, z0: from, z1: z - half });
      regions.push({ kind: 'strap', bank, x0: c.x0, x1: c.x1, z0: z - half, z1: z + half });
      from = z + half;
    }
    regions.push({ kind: 'array', bank, x0: c.x0, x1: c.x1, z0: from, z1: c.z1 });
    // the column strip under the array, band by band toward the pins
    let z = zb1;
    for (const kind of ['shift', 'mux', 'sense', 'write', 'io'] as const) {
      regions.push({ kind, bank, x0: b.x0, x1: b.x1, z0: z, z1: z + P[kind] });
      z += P[kind];
    }
  });
  if (spec.butterfly) {
    regions.push({ kind: 'wldriver', x0: spine.x0, x1: spine.x0 + P.driver, z0: zb0, z1: zb1 });
    regions.push({ kind: 'decoder', x0: spine.x0 + P.driver, x1: spine.x1 - P.driver, z0: zb0, z1: zb1 });
    regions.push({ kind: 'wldriver', x0: spine.x1 - P.driver, x1: spine.x1, z0: zb0, z1: zb1 });
  } else {
    regions.push({ kind: 'decoder', x0: spine.x0, x1: spine.x0 + P.decoder, z0: zb0, z1: zb1 });
    regions.push({ kind: 'wldriver', x0: spine.x0 + P.decoder, x1: spine.x1, z0: zb0, z1: zb1 });
  }
  regions.push({ kind: 'control', x0: spine.x0, x1: spine.x1, z0: zb1, z1: zb1 + strip });
  // pins: data under each array at the sense amplifiers' pitch, address and clock under the control block
  banks.forEach((b, bank) => regions.push({ kind: 'pins', bank, x0: b.x0, x1: b.x1, z0: zb1 + strip, z1: zb1 + strip + P.pins }));
  regions.push({ kind: 'pins', x0: spine.x0, x1: spine.x1, z0: zb1 + strip, z1: zb1 + strip + P.pins });

  // power straps: along z over the middle of a column, a few to an array; along x over each strap
  // row (where the wells are tapped) and over the sense amplifiers
  const perBank = Math.max(1, Math.round(spec.cols / (2 * spec.mux)));
  const xs: number[] = [];
  for (const c of cells) {
    for (let k = 0; k < perBank; k++) {
      const col = Math.floor((spec.cols * (k + 0.5)) / perBank);
      xs.push(c.x0 + (Math.min(spec.cols - 1, col) + 0.5) * COL_PITCH);
    }
  }
  const zs = [...strapZ, zb1 + P.shift + P.mux + P.sense / 2];
  return { spec, outline, banks, cells, spine, regions, grid: { xs, zs, width: 0.0055 } };
}

/**
 * The macro the camera dives into: 28 columns by 60 rows either side of the decoder, which is the
 * cell array of the next scene (its left array, cell for cell, on the tier that draws them all).
 */
export const HERO_MACRO = planMacro({ x0: -0.686, z1: 0.74, ...CELL_REGION_SIZE, mux: 4, bands: 4, butterfly: true });
/** The smaller macros behind it, pins toward the channel between them and the large one. */
export const SIDE_MACROS = [
  planMacro({ x0: -0.686, z1: -0.215, cols: 8, rows: 24, mux: 4, bands: 2, butterfly: true }),
  planMacro({ x0: -0.074, z1: -0.215, cols: 12, rows: 28, mux: 4, bands: 2, butterfly: false }),
  planMacro({ x0: 0.4, z1: -0.215, cols: 8, rows: 16, mux: 4, bands: 2, butterfly: false }),
];
export const MACROS = [HERO_MACRO, ...SIDE_MACROS];
/** The bit cells the next scene's array stands in: the large macro's left array. */
export const CELL_REGION = HERO_MACRO.cells[0];

/** Pads along each edge of the die, and where they sit. */
export const PADS = { count: 15, pitch: 0.105, at: 0.812, halfLength: 0.03, halfWidth: 0.022 };
