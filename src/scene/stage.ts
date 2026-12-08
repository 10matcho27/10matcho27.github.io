// Composition: where the camera stands in each scene, for landscape and for portrait, and how the
// four subjects nest inside one another so a scroll reads as one continuous zoom. Pure numbers.
import { ARRAY_RISE, CELL_REGION, CHIP_HALF, CHIP_THICKNESS, DIE_PITCH, DIE_SIZE, HERO_DIE, STACK_ON_ARRAY, WAFER_TOP, macroTop } from './layout';

export interface Pose {
  /** Camera azimuth around the subject (0 = in front, +z), radians. */
  az: number;
  /** Camera elevation above the subject's plane, radians. */
  el: number;
  dist: number;
  /** Height of the point the camera looks at. */
  lookY: number;
  /** Where the subject's origin sits on screen, as a fraction of the viewport from its centre. */
  ox: number;
  oy: number;
  /** Linear fog, as offsets from the camera distance. */
  fogNear: number;
  fogFar: number;
  exposure: number;
  /** Idle sway of the azimuth, radians. */
  sway: number;
  /** Text protection: centre and half size of the text box (viewport fractions, y down) and scrim strength. */
  scrim: [number, number, number, number, number];
  /** Faint backdrop glow right behind the subject; none behind the wafer, whose light stays on its disc. */
  glow: number;
  /** Studio lighting: turn about the vertical axis (radians, on top of the camera azimuth), swing of that turn over time, and level. */
  envTurn: number;
  envSwing: number;
  envLevel: number;
  /**
   * Extra `oy` per unit of shortness: the text block keeps its size in pixels, so on a viewport
   * shorter than the design height the subject moves further out of its way.
   */
  tight: number;
  /** Depth of field around the camera distance: sharp range either side, falloff, largest blur radius (viewport heights). */
  lens: [number, number, number];
  /** Back light skimming the subject toward the camera. */
  rim: number;
  /** Back light raking the subject's surface: the wafer's diffraction streak. Nothing is lit in the air. */
  grating: number;
  /**
   * How far the pointer turns the camera around the subject, radians: to either side, upward and
   * downward. Each scene has its own room: the wafer may not rise into the name above it, and the
   * cell floor shows its edge when turned far.
   */
  tilt: [number, number, number];
}

/** 16:10 and wider: the subject shares the frame with the text block beside or above it. */
export const WIDE: Pose[] = [
  // wafer: a broad disc rising from the bottom edge, name above it
  { az: 0.0, el: 0.25, dist: 2.25, lookY: 0, ox: 0, oy: 0.41, fogNear: 2.5, fogFar: 9, exposure: 1.0, sway: 0.05, scrim: [0.5, 0.52, 0.36, 0.22, 0.35], glow: 0, envTurn: 0, envSwing: 0.3, envLevel: 1.15, tight: 0.35, lens: [0.4, 1.3, 0.008], rim: 0, grating: 1, tilt: [0.2, 0.035, 0.09] },
  // die: three-quarter view on the right, text on the left
  { az: -0.62, el: 0.66, dist: 4.7, lookY: 0.02, ox: 0.255, oy: 0.085, fogNear: 0.9, fogFar: 4.2, exposure: 1.0, sway: 0.07, scrim: [0.345, 0.515, 0.27, 0.14, 0.7], glow: 0.4, envTurn: 0.6, envSwing: 0.2, envLevel: 1, tight: 0, lens: [1.1, 2.2, 0.012], rim: 0.25, grating: 0, tilt: [0.19, 0.085, 0.085] },
  // cell array: a floor running to the horizon under the numbers
  { az: 0.2, el: 0.3, dist: 2.4, lookY: 0, ox: 0, oy: 0.3, fogNear: -1.5, fogFar: 2.3, exposure: 1.0, sway: 0.04, scrim: [0.5, 0.515, 0.33, 0.135, 0.85], glow: 0.25, envTurn: 0.35, envSwing: 0.15, envLevel: 0.55, tight: 0.25, lens: [0.55, 1.6, 0.013], rim: 0, grating: 0, tilt: [0.13, 0.045, 0.08] },
  // metal stack: low side view in the upper right, beside the heading and above the publication row
  { az: 0.72, el: 0.24, dist: 6.0, lookY: 0.5, ox: 0.28, oy: -0.2, fogNear: -0.4, fogFar: 3.4, exposure: 1.0, sway: 0.1, scrim: [0.5, 0.72, 0.53, 0.24, 0.75], glow: 0.4, envTurn: 0.5, envSwing: 0.25, envLevel: 1.15, tight: 0, lens: [1.0, 1.6, 0.009], rim: 0, grating: 0, tilt: [0.19, 0.08, 0.085] },
];

/** Portrait phones: text is centred, the subject owns the lower part of the screen. */
export const NARROW: Pose[] = [
  // wafer: an arc across the bottom of the screen
  { az: 0.0, el: 0.4, dist: 4.7, lookY: 0, ox: 0, oy: 0.375, fogNear: 2.5, fogFar: 12, exposure: 1.0, sway: 0.05, scrim: [0.5, 0.5, 0.5, 0.2, 0.4], glow: 0, envTurn: 0, envSwing: 0.3, envLevel: 1.15, tight: 0.45, lens: [0.8, 2.2, 0.007], rim: 0, grating: 1, tilt: [0.2, 0.035, 0.09] },
  // die: floats above the text, like a product shot over its caption
  { az: -0.58, el: 0.78, dist: 9.6, lookY: 0.02, ox: 0.0, oy: -0.285, fogNear: 1.2, fogFar: 5, exposure: 1.0, sway: 0.06, scrim: [0.5, 0.515, 0.5, 0.14, 0.7], glow: 0.4, envTurn: 0.6, envSwing: 0.2, envLevel: 1, tight: -0.3, lens: [1.4, 2.6, 0.011], rim: 0.3, grating: 0, tilt: [0.19, 0.085, 0.085] },
  // cell array: the floor again, close enough to read the cells
  { az: 0.16, el: 0.3, dist: 3.3, lookY: 0, ox: 0, oy: 0.31, fogNear: -1.6, fogFar: 3.0, exposure: 1.0, sway: 0.04, scrim: [0.5, 0.5, 0.5, 0.19, 0.85], glow: 0.25, envTurn: 0.35, envSwing: 0.15, envLevel: 0.55, tight: 0.55, lens: [0.7, 2.0, 0.011], rim: 0.1, grating: 0, tilt: [0.13, 0.045, 0.08] },
  // metal stack: above the heading and the publication row, which take the lower part of the screen
  { az: 0.7, el: 0.3, dist: 10.4, lookY: 0.5, ox: 0.0, oy: -0.2, fogNear: -0.4, fogFar: 4.5, exposure: 1.0, sway: 0.09, scrim: [0.5, 0.72, 0.5, 0.27, 0.75], glow: 0.4, envTurn: 0.5, envSwing: 0.25, envLevel: 1.3, tight: -0.25, lens: [1.3, 2.2, 0.008], rim: 0, grating: 0, tilt: [0.19, 0.08, 0.085] },
];

export const WIDE_FOV = 30;
export const NARROW_FOV = 30;
/** Aspect ratios the two pose sets were framed for. */
export const WIDE_ASPECT = 1.6;
export const NARROW_ASPECT = 390 / 844;
/** Viewport heights the two pose sets were framed for. */
export const WIDE_HEIGHT = 800;
export const NARROW_HEIGHT = 844;

/** How much shorter than the design the viewport is: 0 at the design height or taller, at most 0.5. */
export function shortness(narrow: boolean, height: number): number {
  const design = narrow ? NARROW_HEIGHT : WIDE_HEIGHT;
  return Math.min(0.5, Math.max(0, design / Math.max(1, height) - 1));
}

/** How far a pose's camera distance stretches for a viewport narrower or wider than the design. */
export function distanceScale(narrow: boolean, aspect: number): number {
  // slimmer than the design phone: keep the subject's width; squarer (tablets): the subject keeps
  // most of its height instead, or it would grow into the text
  if (narrow) return aspect <= NARROW_ASPECT ? Math.min(1.25, NARROW_ASPECT / aspect) : Math.max(0.8, Math.pow(NARROW_ASPECT / aspect, 0.3));
  return aspect >= WIDE_ASPECT ? 1 : Math.pow(WIDE_ASPECT / aspect, 0.8);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function mixPose(a: Pose, b: Pose, t: number, out: Pose): Pose {
  out.az = lerp(a.az, b.az, t);
  out.el = lerp(a.el, b.el, t);
  out.dist = lerp(a.dist, b.dist, t);
  out.lookY = lerp(a.lookY, b.lookY, t);
  out.ox = lerp(a.ox, b.ox, t);
  out.oy = lerp(a.oy, b.oy, t);
  out.fogNear = lerp(a.fogNear, b.fogNear, t);
  out.fogFar = lerp(a.fogFar, b.fogFar, t);
  out.exposure = lerp(a.exposure, b.exposure, t);
  out.sway = lerp(a.sway, b.sway, t);
  out.glow = lerp(a.glow, b.glow, t);
  out.envTurn = lerp(a.envTurn, b.envTurn, t);
  out.envSwing = lerp(a.envSwing, b.envSwing, t);
  out.envLevel = lerp(a.envLevel, b.envLevel, t);
  out.tight = lerp(a.tight, b.tight, t);
  out.rim = lerp(a.rim, b.rim, t);
  out.grating = lerp(a.grating, b.grating, t);
  for (let i = 0; i < 3; i++) out.lens[i] = lerp(a.lens[i], b.lens[i], t);
  for (let i = 0; i < 3; i++) out.tilt[i] = lerp(a.tilt[i], b.tilt[i], t);
  for (let i = 0; i < 5; i++) out.scrim[i] = lerp(a.scrim[i], b.scrim[i], t);
  return out;
}

export function blankPose(): Pose {
  return { az: 0, el: 0, dist: 1, lookY: 0, ox: 0, oy: 0, fogNear: 0, fogFar: 1, exposure: 1, sway: 0, scrim: [0.5, 0.5, 1, 1, 0], glow: 0, envTurn: 0, envSwing: 0, envLevel: 1, tight: 0, lens: [1, 1, 0], rim: 0, grating: 0, tilt: [0, 0, 0] };
}

/** The pointer's turn before the larger ranges above: 0.07 rad to either side, 0.035 up and down. */
export const TILT_BEFORE = { az: 0.07, el: 0.035 };

/**
 * The pointer turns the camera around the subject by each scene's own range (`Pose.tilt`), on a
 * spring: quick to follow, a little overshoot, a soft return when the pointer leaves the window.
 */
export const POINTER = {
  follow: [9, 0.68], // the spring's natural frequency (rad/s) and damping while the pointer is over the page
  release: [4.2, 1], // and once it has left
  backdrop: [0.03, 0.02], // the glow behind the subject shifts this far with it (viewport fractions); the subject itself stays put
};

/** A damped spring: the camera's follow of the pointer. */
export interface Spring {
  x: number;
  v: number;
}

/**
 * Moves a spring toward `target` over `dt` seconds. `omega` is its natural frequency (rad/s) and
 * `zeta` its damping: below 1 it overshoots a little and settles. Stepped finely, so a long frame
 * does not blow it up; at rest it stops exactly, so nothing trembles when the pointer does.
 */
export function stepSpring(s: Spring, target: number, omega: number, zeta: number, dt: number): void {
  const steps = Math.max(1, Math.ceil(dt / 0.006));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    s.v += (omega * omega * (target - s.x) - 2 * zeta * omega * s.v) * h;
    s.x += s.v * h;
  }
  if (Math.abs(target - s.x) < 2e-4 && Math.abs(s.v) < 2e-3) {
    s.x = target;
    s.v = 0;
  }
}

/** Up to this viewport width the text is centred and the narrow poses are used (the CSS breakpoint). */
export const NARROW_WIDTH = 860;

/** A rectangle of the viewport in fractions of its size, y down. */
export interface TextArea {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Where the last scene's text sits: its heading, the publication row under it, and the navigation bar's share of the top. */
export interface TextLayout {
  head: TextArea;
  row: TextArea;
  top: number;
  /** False when the text is taller than the screen and scrolls instead of staying put. */
  pinned: boolean;
}

// The stack's width and height in viewport heights, as posed:
const STACK_SPAN = { narrow: { w: 0.39, h: 0.36 }, wide: { w: 0.7, h: 0.5 } };

/**
 * The last scene's pose, moved into the room its text leaves. That text is large and its size
 * depends on the language and the screen, so the stack is framed there instead of at a fixed place.
 * `width` and `height` are the viewport's, in CSS pixels.
 */
export function fitStackPose(lay: TextLayout, width: number, height: number, out: Pose): Pose {
  const narrow = width <= NARROW_WIDTH;
  const table = narrow ? NARROW : WIDE;
  const base = table[table.length - 1];
  const p = mixPose(base, base, 0, out);
  const aspect = width / height;
  const scale = distanceScale(narrow, aspect);
  const stretch = 1 + shortness(narrow, height); // the frame code widens the scrim by this
  // Narrow: heading and row fill the lower part, the stack goes above them. Wide: the row runs
  // across the screen under the heading, the stack goes beside the heading, above the row.
  const room = narrow
    ? { left: 0, right: 1, top: lay.top, bottom: lay.head.top }
    : { left: lay.head.right + 0.04, right: 1, top: lay.top, bottom: lay.row.top };
  const text = { left: 0, right: 1, top: narrow ? lay.head.top : lay.row.top, bottom: lay.row.bottom };
  const roomWidth = room.right - room.left;
  const roomHeight = room.bottom - room.top;
  p.tight = 0;
  if (lay.pinned && roomWidth > 0.18 && roomHeight > 0.16) {
    p.scrim[0] = (text.left + text.right) / 2;
    p.scrim[1] = (text.top + text.bottom) / 2;
    p.scrim[2] = (text.right - text.left) / 2 + 0.03;
    p.scrim[3] = ((text.bottom - text.top) / 2 + 0.02) / stretch;
    p.ox = (room.left + room.right) / 2 - 0.5;
    p.oy = (room.top + room.bottom) / 2 - 0.5;
    const span = narrow ? STACK_SPAN.narrow : STACK_SPAN.wide;
    const fill = narrow ? { w: 1.1, h: 0.8 } : { w: 0.9, h: 0.85 }; // how much of the room it may take
    p.dist = base.dist * Math.max(1, span.h / scale / (roomHeight * fill.h), span.w / scale / aspect / (roomWidth * fill.w));
  } else {
    // No room beside the text (a phone on its side), or the text scrolls over the subject: the
    // stack stays in the middle, dimmed everywhere.
    p.ox = 0;
    p.oy = 0;
    p.scrim[0] = 0.5;
    p.scrim[1] = 0.5;
    p.scrim[2] = 0.6;
    p.scrim[3] = 0.6 / stretch;
    p.scrim[4] = 0.9;
  }
  return p;
}

/**
 * Link k says where subject k + 1 lives inside subject k: its anchor in k's units, its size there,
 * and how far k falls away (into the fog) once the camera has arrived.
 */
export interface Link {
  anchor: [number, number, number];
  scale: number;
  drop: number;
  /** Portion of the transition over which the parent falls away. */
  dropFrom: number;
}

export function links(arrayScaleInMacro: number): Link[] {
  const chipOnWafer = DIE_SIZE / (2 * CHIP_HALF);
  return [
    {
      anchor: [HERO_DIE.i * DIE_PITCH, WAFER_TOP + CHIP_THICKNESS * chipOnWafer * 0.35, HERO_DIE.j * DIE_PITCH],
      scale: chipOnWafer,
      drop: 7,
      dropFrom: 0.42,
    },
    {
      // the cell array stands inside the large macro, in place of its left array's cells, its top
      // just under the macro's surface
      anchor: [
        (CELL_REGION.x0 + CELL_REGION.x1) / 2,
        macroTop(arrayScaleInMacro) - ARRAY_RISE.features * arrayScaleInMacro - 0.0005,
        (CELL_REGION.z0 + CELL_REGION.z1) / 2,
      ],
      scale: arrayScaleInMacro,
      drop: 7,
      dropFrom: 0.5,
    },
    { anchor: [STACK_ON_ARRAY.x, STACK_ON_ARRAY.y, STACK_ON_ARRAY.z], scale: STACK_ON_ARRAY.scale, drop: 0, dropFrom: 1 },
  ];
}

/** Idle turn of each subject about its vertical axis, radians. Bounded, so scenes can blend it. */
export function idleTurn(index: number, time: number): number {
  switch (index) {
    case 0:
      return 0.5 * Math.sin(time * 0.06) + 0.08 * Math.sin(time * 0.23);
    case 1:
      return 0.07 * Math.sin(time * 0.21);
    default:
      return 0;
  }
}
