// Which quality tier a machine starts on, the render levels the governor walks, and what each level
// comes to on a given screen within the memory budget. No Three.js in here: the renderer applies it.

export type Tier = 'ultra' | 'high' | 'medium' | 'low';
export type Quality = Tier | 'auto';

// ------------------------------------------------------------------ tiers

/** True when the renderer string names a CPU rasteriser (SwiftShader, llvmpipe, WARP). */
export function softwareGpu(name: string): boolean {
  return /swiftshader|llvmpipe|softpipe|software rasterizer|software renderer|basic render driver/i.test(name);
}

/**
 * True only when the unmasked renderer string names a GPU that is evidently strong: a discrete
 * desktop-class card or the larger Apple chips. Everything else is false, including strings that
 * are masked ("Apple GPU"), rounded to a family by the browser ("..., or similar"), or simply not
 * known here: the ultra tier is a bonus, and a wrong guess costs a visitor their first seconds.
 *
 *  - NVIDIA: GeForce RTX xx60 and up of any generation (laptop variants included), GTX 1070/1080,
 *    Titan, and the workstation cards Quadro RTX, RTX A4000 and up, RTX 4000 Ada and up
 *  - AMD: Radeon RX 5700, 6600 to 7900, and 9060 up
 *  - Intel: discrete Arc A5xx/A7xx and B5xx/B7xx (not the integrated "Arc Graphics" or 140V)
 *  - Apple: M-series Pro, Max and Ultra (the base chips drive the same screens with half the GPU)
 */
export function strongGpu(name: string): boolean {
  const s = name.toLowerCase();
  if (!s || softwareGpu(s) || s.includes('or similar')) return false;
  if (/adreno|mali|powervr|tegra|videocore|apple a\d/.test(s)) return false;
  if (/quadro rtx|\brtx\s*a[4-9]\d{3}\b|\brtx\s*[4-9]\d{3}\s*ada\b/.test(s)) return true;
  const rtx = /\brtx\s*(?:\(tm\)\s*)?(\d{4})/.exec(s);
  if (rtx) return Number(rtx[1]) % 100 >= 60;
  if (/\bgtx\s*10[78]0\b/.test(s) || /\btitan\b/.test(s)) return true;
  const rx = /\bradeon(?:\(tm\))?\s*rx\s*(\d{4})\b/.exec(s);
  if (rx) {
    const model = Number(rx[1]);
    if (model >= 9000) return model % 100 >= 60;
    return model >= 5700 && model % 1000 >= 600;
  }
  const arc = /\barc(?:\(tm\))?\s*(?:pro\s*)?[ab](\d{3})\b/.exec(s);
  if (arc) return Number(arc[1]) >= 500;
  return /\bapple m\d+\s*(?:pro|max|ultra)\b/.test(s);
}

/** What the page can tell about the machine before drawing anything. */
export interface Machine {
  /** The unmasked GL renderer string, or '' when the browser hides it. */
  gpu: string;
  /** CSS width of the canvas. */
  width: number;
  /** The main pointer is a finger. */
  coarse: boolean;
  /** navigator.hardwareConcurrency and navigator.deviceMemory, where the browser gives them. */
  cores?: number;
  memory?: number;
}

/** Widths up to this take the narrow composition (phones, upright tablets). */
const NARROW = 860;

export function pickTier(m: Machine): Tier {
  // a CPU rasteriser gets the lean scene
  if (softwareGpu(m.gpu)) return 'low';
  if (m.width <= NARROW || m.coarse || (m.cores || 8) <= 4 || (m.memory || 8) <= 4) return 'medium';
  return strongGpu(m.gpu) ? 'ultra' : 'high';
}

// ------------------------------------------------------------------ render levels

/**
 * Render levels, best first. The governor walks down this list when frames run long, and back up
 * when they stop doing so. Effects go before pixels: nothing renders below the screen's CSS
 * resolution except the last level, which is kept for frames that crawl.
 */
export interface Level {
  /**
   * `full` renders to an HDR target with bloom, the lens and the grade; `plain` keeps the target and
   * the grade only; `bare` draws straight to the canvas with tone mapping in the material shaders.
   */
  mode: 'full' | 'plain' | 'bare';
  /** Upper bound on the device pixel ratio; below 1 the canvas is rendered small and scaled up. */
  dpr: number;
  msaa: number;
  /** Smooth edges in the grade pass instead, where multisampling costs too much. */
  fxaa: boolean;
  bloomScale: number;
  /**
   * Supersampling (the ultra tier's levels): the scene is rendered at this many times the screen's
   * own density, up to `top` pixels per CSS pixel, and brought down to the canvas in the grade pass.
   */
  over?: number;
  top?: number;
  /** Average seconds per frame that this level may take; the governor's own limit where absent. */
  slow?: number;
}

/**
 * The two levels above the first are the ultra tier's. Levels are numbered from the high tier's
 * best one, so those two are -2 and -1 in the readout and in `?level=`.
 */
export const LEVEL_ZERO = 2;
export const LEVELS: Level[] = [
  { mode: 'full', dpr: 2, msaa: 4, fxaa: false, bloomScale: 1, over: 2, top: 2.5, slow: 0.022 },
  { mode: 'full', dpr: 2, msaa: 4, fxaa: false, bloomScale: 1, over: 1.5, top: 1.75, slow: 0.022 },
  { mode: 'full', dpr: 2, msaa: 4, fxaa: false, bloomScale: 1 },
  { mode: 'full', dpr: 1.5, msaa: 4, fxaa: false, bloomScale: 0.75 },
  { mode: 'plain', dpr: 1.5, msaa: 4, fxaa: false, bloomScale: 0 },
  { mode: 'plain', dpr: 1, msaa: 4, fxaa: false, bloomScale: 0 },
  { mode: 'plain', dpr: 1, msaa: 0, fxaa: true, bloomScale: 0 },
  { mode: 'bare', dpr: 1, msaa: 0, fxaa: false, bloomScale: 0 },
  { mode: 'bare', dpr: 0.85, msaa: 0, fxaa: false, bloomScale: 0 },
];
/** Where each tier starts (an index into LEVELS), which is also the best level it ever uses. */
export const START_LEVEL: Record<Tier, number> = { ultra: 0, high: LEVEL_ZERO, medium: LEVEL_ZERO + 1, low: LEVEL_ZERO + 5 };

/**
 * Memory limits of the HDR levels. The target takes 8 bytes a pixel plus 4 of depth, and every
 * sample of multisampling adds 12 more, so a large high-density screen would otherwise ask for
 * well over a gigabyte. The supersampled levels get twice the pixels and some more bytes, which
 * is still a fixed ceiling whatever the screen (see `postMemory`).
 */
export const POST_BUDGET = {
  pixels: 8e6, // most pixels an HDR level renders; the pixel ratio comes down to fit
  bytes: 230e6, // most the target may take; multisampling comes down to fit
  dense: 2, // from this pixel ratio up the density does the antialiasing
  fine: 1.25, // and from this one up it will do when multisampling does not fit
  superPixels: 16e6, // the same two limits for a supersampled level
  superBytes: 320e6,
  superLeast: 1.1, // less supersampling than this is not worth a second resolution
};

export interface Resolved {
  mode: Level['mode'];
  /** Pixel ratio of the canvas. */
  pr: number;
  /** Pixel ratio the scene is rendered at: the canvas's, or more when supersampled. */
  scene: number;
  samples: number;
  fxaa: boolean;
}

/** What a level comes to on this screen. Levels that differ on paper can come out the same. */
export function resolveLevel(cfg: Level, width: number, height: number, deviceDpr: number): Resolved {
  let pr = cfg.dpr >= 1 ? Math.min(Math.max(deviceDpr, 1), cfg.dpr) : cfg.dpr;
  const out = (ratio: number, samples: number, scene = ratio): Resolved => ({ mode: cfg.mode, pr: ratio, scene, samples, fxaa: cfg.fxaa && samples === 0 });
  if (cfg.mode === 'bare') return out(pr, 0);
  const area = Math.max(1, width * height);
  if (cfg.over) {
    const most = Math.sqrt(POST_BUDGET.superPixels / area);
    pr = Math.min(pr, most);
    let scene = Math.min(Math.max(pr, Math.min(Math.max(deviceDpr, 1) * cfg.over, cfg.top ?? Infinity)), most);
    if (scene < pr * POST_BUDGET.superLeast) scene = pr;
    for (const samples of [4, 2]) {
      if (samples <= cfg.msaa && area * scene * scene * (12 * samples + 12) <= POST_BUDGET.superBytes) return out(pr, samples, scene);
    }
    // four or more rendered pixels to each one shown are antialiasing enough
    if (scene >= POST_BUDGET.dense) return out(pr, 0, scene);
    // fewer are not: the edges gain more from two samples than from the last of the extra pixels
    const fits = Math.sqrt(POST_BUDGET.superBytes / 36 / area);
    if (cfg.msaa >= 2 && fits >= pr) return out(pr, 2, fits < pr * POST_BUDGET.superLeast ? pr : fits);
    if (scene >= POST_BUDGET.fine) return out(pr, 0, scene);
    // a screen too large for any of that takes the level as if it were not supersampled
    pr = cfg.dpr >= 1 ? Math.min(Math.max(deviceDpr, 1), cfg.dpr) : cfg.dpr;
  }
  pr = Math.min(pr, Math.sqrt(POST_BUDGET.pixels / area));
  if (pr >= POST_BUDGET.dense || cfg.msaa < 2) return out(pr, 0);
  for (const samples of [4, 2]) {
    if (samples <= cfg.msaa && area * pr * pr * (12 * samples + 12) <= POST_BUDGET.bytes) return out(pr, samples);
  }
  if (pr >= POST_BUDGET.fine) return out(pr, 0);
  // a large screen at low density: its edges need the multisampling more than the last few pixels
  return out(Math.sqrt(POST_BUDGET.bytes / 36 / area), 2);
}

export function sameLevel(a: Resolved, b: Resolved): boolean {
  return a.mode === b.mode && a.samples === b.samples && a.fxaa === b.fxaa && Math.abs(a.pr - b.pr) <= 0.01 && Math.abs(a.scene - b.scene) <= 0.01;
}

/**
 * Bytes of GPU memory a level's render targets and the canvas take on a screen: the HDR target
 * with its depth and samples, the bloom chain (a bright pass at half the canvas's size and five
 * halving pairs of blur targets, 8 bytes a pixel), the occlusion target of the ultra tier (half the canvas each
 * way, 8 bytes a pixel) and the canvas's own colour and depth. Textures and geometry come on top
 * and do not depend on the screen.
 */
export function postMemory(cfg: Level, width: number, height: number, deviceDpr: number, occlusion: boolean): number {
  const r = resolveLevel(cfg, width, height, deviceDpr);
  const area = Math.max(1, width * height);
  const canvas = area * r.pr * r.pr;
  let bytes = canvas * 8;
  if (r.mode === 'bare') return bytes;
  const scene = area * r.scene * r.scene;
  bytes += scene * (12 * r.samples + 12);
  if (r.mode === 'full') {
    const bloom = canvas * cfg.bloomScale * cfg.bloomScale;
    bytes += bloom * 8 * (1 / 4 + (2 * (1 / 4)) / (1 - 1 / 4));
    if (occlusion) bytes += (canvas / 4) * 8;
  }
  return bytes;
}
