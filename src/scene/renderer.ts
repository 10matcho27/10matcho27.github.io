// Three.js renderer for the scroll-story background: four solid, physically shaded subjects (wafer,
// die, cell array, metal stack) nested inside one another, a studio environment, bloom, fog, dust
// and a final grade. The scroll state drives one continuous zoom from the wafer down to the wires.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { studioEnvironment, studioUniforms } from './env';
import { glowUniforms } from './glow';
import { buildWorld, type Detail } from './objects';
import { GradePass, backdrop, gradeUniforms, shadeOverlay } from './post';
import { NARROW, NARROW_FOV, WIDE, WIDE_FOV, blankPose, distanceScale, idleTurn, lerp, links, mixPose, shortness, type Pose } from './stage';
import { STACK_ON_ARRAY } from './layout';
import { ease, type SceneState } from './timeline';

export type Tier = 'high' | 'medium' | 'low';
export type Quality = Tier | 'auto';

/** Every look constant that is not composition (stage.ts) or geometry (layout.ts). */
const TUNING = {
  bloomStrength: 0.18,
  bloomRadius: 0.6,
  bloomThreshold: 1.2,
  aberration: 0.004,
  grain: 0.028,
  vignette: 0.55,
  keyLight: 1.5,
  rimLight: 1, // scale on each pose's `rim`
  streak: 0.16, // anamorphic streak strength (high tier)
  streakLength: 0.17, // half length in viewport widths
  drift: 0.07, // share of the camera distance travelled while a scene is held
  grating: 0.16, // strength of the wafer's diffraction streak, per unit of rim light
  waferRest: [3.0, 5.0], // how far below the lifted die the wafer comes to rest: wide, narrow
  accentLight: 1.15,
  probe: 0.62, // brightness of the probe line sweeping the wafer
  underglow: 0.24, // light spilling from under the die
  arrayLight: 0.5, // studio light on the cell array: its polished lines mirror every strip at once
  accessPeriod: 2.6, // seconds per word-line access in the cell array
  scanPeriod: 11, // seconds per probe sweep across the wafer
  parallaxAz: 0.07, // radians of camera azimuth at the pointer's far left/right
  parallaxEl: 0.035,
  narrowWidth: 860, // matches the CSS breakpoint that centres the text
  fallbackAccent: '#64d2ff',
};

/** Fixed budgets per tier. */
const DETAIL: Record<Tier, Detail> = {
  high: { physical: true, bump: true, waferTexture: 2048, chipTexture: 1024, anisotropy: 8, array: { cols: 28, rows: 60 }, contacts: 7, lean: false, curveSegments: 128, dust: 620, bokeh: 34, analyticStudio: false },
  medium: { physical: true, bump: false, waferTexture: 1024, chipTexture: 1024, anisotropy: 4, array: { cols: 22, rows: 47 }, contacts: 4, lean: false, curveSegments: 96, dust: 300, bokeh: 18, analyticStudio: false },
  low: { physical: false, bump: false, waferTexture: 1024, chipTexture: 512, anisotropy: 1, array: { cols: 16, rows: 34 }, contacts: 1, lean: true, curveSegments: 64, dust: 140, bokeh: 0, analyticStudio: true },
};

/**
 * Render levels, best first. The governor walks down this list when frames run long, and back up
 * when they stop doing so. Effects go before pixels: nothing renders below the screen's CSS
 * resolution except the last level, which is kept for frames that crawl.
 */
interface Level {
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
}
const LEVELS: Level[] = [
  { mode: 'full', dpr: 2, msaa: 4, fxaa: false, bloomScale: 1 },
  { mode: 'full', dpr: 1.5, msaa: 4, fxaa: false, bloomScale: 0.75 },
  { mode: 'plain', dpr: 1.5, msaa: 4, fxaa: false, bloomScale: 0 },
  { mode: 'plain', dpr: 1, msaa: 4, fxaa: false, bloomScale: 0 },
  { mode: 'plain', dpr: 1, msaa: 0, fxaa: true, bloomScale: 0 },
  { mode: 'bare', dpr: 1, msaa: 0, fxaa: false, bloomScale: 0 },
  { mode: 'bare', dpr: 0.85, msaa: 0, fxaa: false, bloomScale: 0 },
];
/** Where each tier starts, which is also the best level it ever uses. */
const START_LEVEL: Record<Tier, number> = { high: 0, medium: 1, low: 5 };

/**
 * Memory limits of the HDR levels. The target takes 8 bytes a pixel plus 4 of depth, and every
 * sample of multisampling adds 12 more, so a large high-density screen would otherwise ask for
 * well over a gigabyte.
 */
const POST_BUDGET = {
  pixels: 8e6, // most pixels an HDR level renders; the pixel ratio comes down to fit
  bytes: 230e6, // most the target may take; multisampling comes down to fit
  dense: 2, // from this pixel ratio up the density does the antialiasing
  fine: 1.25, // and from this one up it will do when multisampling does not fit
};

interface Resolved {
  mode: Level['mode'];
  pr: number;
  samples: number;
  fxaa: boolean;
}

/** What a level comes to on this screen. Levels that differ on paper can come out the same. */
function resolveLevel(cfg: Level, width: number, height: number, deviceDpr: number): Resolved {
  let pr = cfg.dpr >= 1 ? Math.min(Math.max(deviceDpr, 1), cfg.dpr) : cfg.dpr;
  const out = (ratio: number, samples: number): Resolved => ({ mode: cfg.mode, pr: ratio, samples, fxaa: cfg.fxaa && samples === 0 });
  if (cfg.mode === 'bare') return out(pr, 0);
  const area = Math.max(1, width * height);
  pr = Math.min(pr, Math.sqrt(POST_BUDGET.pixels / area));
  if (pr >= POST_BUDGET.dense || cfg.msaa < 2) return out(pr, 0);
  for (const samples of [4, 2]) {
    if (samples <= cfg.msaa && area * pr * pr * (12 * samples + 12) <= POST_BUDGET.bytes) return out(pr, samples);
  }
  if (pr >= POST_BUDGET.fine) return out(pr, 0);
  // a large screen at low density: its edges need the multisampling more than the last few pixels
  return out(Math.sqrt(POST_BUDGET.bytes / 36 / area), 2);
}

function sameLevel(a: Resolved, b: Resolved): boolean {
  return a.mode === b.mode && a.samples === b.samples && a.fxaa === b.fxaa && Math.abs(a.pr - b.pr) <= 0.01;
}

const GOVERNOR = {
  grace: 3, // seconds after the first frame that are not judged: shaders and textures are still arriving
  window: 1, // seconds averaged per decision
  frames: 6, // and at least this many frames
  settle: 0.5, // seconds ignored after a change
  slow: 0.03, // average seconds per frame that counts as too slow (about 33 fps)
  strikes: 2, // slow windows in a row before a step down: one bad second changes nothing
  crawl: 0.045, // only frames this long justify a pixel ratio below 1
  fast: 0.0185, // windows this quick are headroom (a 60 Hz screen cannot show more)
  climb: 6, // quick windows in a row before a better level is tried again
  backoff: 4, // a climb that fails multiplies that wait
  gain: 0.88, // steps down must cut the frame time to this share, or the canvas is not the limit
  cooldown: 60, // seconds the level is left alone after finding that out
  pause: 1, // longer gaps are tab switches, not slow frames
  hopeless: 0.05, // average seconds per frame (20 fps) that no level can be allowed to keep
  hopelessWindows: 3, // such windows in a row without post-processing before the scene gives up
  hopelessAnyLevel: 8, // and in a row at any level, in case the steps down stall
};

/** What the page knows beyond the scene state. */
export interface FrameView {
  /** Scroll position as scene index + fraction of that scene, or null outside the story. */
  scroll: number | null;
  /** Fraction of each scene spent settled before its transition starts. */
  hold: number;
  /** Scene text that is still on its way to its place: its scene, centre (viewport fraction, y down) and opacity. */
  band: { scene: number; y: number; opacity: number } | null;
}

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

export interface SceneRenderer {
  frame(state: SceneState, timeSec: number, view?: FrameView): void;
  resize(width: number, height: number, dpr: number): void;
  /**
   * Where the last scene's text sits. That text is large and its size depends on the language and
   * the screen, so the subject is framed in the room it leaves instead of at a fixed place.
   */
  textLayout(layout: TextLayout | null): void;
  /** Pointer position in -1..1 across the viewport, for the parallax. */
  pointer(x: number, y: number): void;
  dispose(): void;
  /** What the renderer is doing right now, for the `?debug=1` readout. */
  stats(): SceneStats;
  readonly tier: Tier;
}

export interface SceneStats {
  tier: Tier;
  level: number;
  mode: string;
  pixelRatio: number;
  samples: number;
  /** Drawing buffer size in pixels. */
  width: number;
  height: number;
  /** The GL renderer string as the browser reports it. */
  gpu: string;
  software: boolean;
  /** Average time between frames over the last second, in milliseconds. */
  frameMs: number;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstep(a: number, b: number, v: number): number {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
}

function accentColor(value: string): THREE.Color {
  const ok = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value.trim());
  return new THREE.Color(ok ? value.trim() : TUNING.fallbackAccent);
}

/** The GL renderer string. Browsers may mask it or round it to a family; it is only ever a hint. */
function gpuName(gl: WebGLRenderingContext | WebGL2RenderingContext): string {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return String((ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || '');
  } catch {
    return '';
  }
}

/**
 * True only when the renderer string names a CPU rasteriser (SwiftShader, llvmpipe, WARP). A masked
 * or unknown string says nothing, and is treated as a GPU: the governor sorts out the rest.
 */
function softwareRendering(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  return /swiftshader|llvmpipe|softpipe|software rasterizer|software renderer|basic render driver/i.test(gpuName(gl));
}

function pickTier(software: boolean, width: number): Tier {
  // a CPU rasteriser gets the lean scene
  if (software) return 'low';
  const nav = navigator as Navigator & { deviceMemory?: number };
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  if (width <= TUNING.narrowWidth || coarse || (nav.hardwareConcurrency || 8) <= 4 || (nav.deviceMemory || 8) <= 4) return 'medium';
  return 'high';
}

export interface RendererOptions {
  accent: string;
  quality: Quality;
  /** Pins a render level (index into the list above), for looking at one in isolation. */
  level?: number;
  /** Called once when even the lightest level cannot be drawn at a usable pace. */
  onTooSlow?: () => void;
}

export async function createRenderer(
  canvas: HTMLCanvasElement,
  opts: RendererOptions,
): Promise<SceneRenderer | null> {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false, // the post levels multisample their own target
      alpha: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
  } catch {
    return null;
  }
  try {
    return await build(renderer, opts);
  } catch {
    renderer.dispose();
    return null;
  }
}

async function build(renderer: THREE.WebGLRenderer, opts: RendererOptions): Promise<SceneRenderer> {
  const canvas = renderer.domElement;
  const gl = renderer.getContext();
  // The studio environment (every tier) and the post levels render to half-float targets. Without
  // either extension those framebuffers are incomplete and the canvas stays black, so give up here
  // and let the page show its still drawings.
  if (!renderer.extensions.has('EXT_color_buffer_float') && !renderer.extensions.has('EXT_color_buffer_half_float')) {
    throw new Error('no float render targets');
  }
  // three only logs a program that fails to link and goes on drawing without it; note it, so the
  // next frame throws and the page falls back
  let shaderFailed = false;
  renderer.debug.onShaderError = (context, program) => {
    shaderFailed = true;
    console.error('scene: a shader program failed to link:', context.getProgramInfoLog(program));
  };
  const pinned = typeof opts.level === 'number' && opts.level >= 0 && opts.level < LEVELS.length ? Math.floor(opts.level) : -1;
  const forced = opts.quality !== 'auto' || pinned >= 0;
  const gpu = gpuName(gl);
  const software = softwareRendering(gl);
  const tier: Tier = opts.quality === 'auto' ? pickTier(software, canvas.clientWidth || window.innerWidth) : opts.quality;
  const detail = { ...DETAIL[tier] };
  detail.anisotropy = Math.min(detail.anisotropy, renderer.capabilities.getMaxAnisotropy());
  const accent = accentColor(opts.accent);

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.setClearColor(0x000000, 1);

  const scene = new THREE.Scene();
  const overlayScene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(WIDE_FOV, 1, 0.04, 90);
  const fog = new THREE.Fog(0x000000, 5, 12);
  scene.fog = fog;

  // GPUs light the scene from a prefiltered environment map; the lean tier computes the same studio
  // in its material shaders, which a CPU rasteriser does in half the time
  const environment = detail.analyticStudio ? null : studioEnvironment(renderer, accent);
  if (environment) scene.environment = environment.texture;
  const studio = detail.analyticStudio ? studioUniforms(accent) : null;

  const key = new THREE.DirectionalLight(0xffffff, TUNING.keyLight);
  key.position.set(2.2, 4.5, 2.4);
  scene.add(key);
  // a second, accent-coloured light circles the subject so highlights keep moving
  const orbit = tier === 'low' ? null : new THREE.PointLight(accent, TUNING.accentLight, 0, 1.4);
  if (orbit) scene.add(orbit);
  // a low back light: its long reflection toward the camera is the streak across the wafer
  const rim = tier === 'low' ? null : new THREE.DirectionalLight(0xd6e8ff, 0);
  if (rim) scene.add(rim);

  const glow = glowUniforms(accent, tier !== 'low');
  const pixelRatioUniform = { value: 1 };
  const world = buildWorld(detail, glow, pixelRatioUniform, studio);
  const subjects = [world.wafer, world.chip, world.array, world.stack];
  for (const s of subjects) scene.add(s);
  scene.add(world.dust);
  if (world.bokeh) scene.add(world.bokeh);

  const grade = gradeUniforms();
  grade.uVignette.value = TUNING.vignette;
  const back = backdrop(accent);
  scene.add(back.mesh);
  const overlay = shadeOverlay(grade);
  overlayScene.add(overlay);

  const chain = links(world.arrayExtent.scaleInMacro);

  // ---------------------------------------------------------------- render levels
  let composer: EffectComposer | null = null;
  let bloom: UnrealBloomPass | null = null;
  let gradePass: GradePass | null = null;
  let target: THREE.WebGLRenderTarget | null = null;
  let level = pinned >= 0 ? pinned : START_LEVEL[tier];
  let resolved: Resolved = resolveLevel(LEVELS[level], 1, 1, 1);
  let chainKey = '';
  let width = 1;
  let height = 1;
  let deviceDpr = 1;
  let narrow = false;

  const dropComposer = () => {
    bloom?.dispose();
    gradePass?.dispose();
    composer?.dispose(); // disposes both of its targets, including `target`
    target?.dispose();
    composer = null;
    bloom = null;
    gradePass = null;
    target = null;
  };

  const applyLevel = () => {
    const cfg = LEVELS[level];
    resolved = resolveLevel(cfg, width, height, deviceDpr);
    const { pr, samples, fxaa } = resolved;
    pixelRatioUniform.value = pr;
    renderer.setPixelRatio(pr);
    renderer.setSize(width, height, false);
    if (cfg.mode === 'bare') {
      dropComposer();
      chainKey = '';
      return;
    }
    const full = cfg.mode === 'full';
    const key = `${cfg.mode}|${samples}|${fxaa}`;
    if (!composer || key !== chainKey) {
      dropComposer();
      chainKey = key;
      // the depth texture feeds the depth of field in the grade pass
      target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples, ...(full ? { depthTexture: new THREE.DepthTexture(1, 1) } : {}) });
      composer = new EffectComposer(renderer, target);
      composer.addPass(new RenderPass(scene, camera));
      if (full) {
        bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), TUNING.bloomStrength, TUNING.bloomRadius, TUNING.bloomThreshold);
        composer.addPass(bloom);
      }
      gradePass = new GradePass(grade, {
        aberration: full && tier === 'high' ? TUNING.aberration : 0,
        grain: TUNING.grain,
        blurTaps: full ? (tier === 'high' ? 8 : 5) : 0,
        streakTaps: full && tier === 'high' ? 10 : 0,
        fxaa,
      });
      composer.addPass(gradePass);
    }
    composer.setPixelRatio(pr);
    composer.setSize(width, height);
    bloom?.setSize(width * pr * cfg.bloomScale, height * pr * cfg.bloomScale);
  };

  // The last scene's pose, moved into the room its text leaves (see `textLayout`).
  // The stack's width and height in viewport heights, as posed:
  const STACK_SPAN = { narrow: { w: 0.39, h: 0.36 }, wide: { w: 0.7, h: 0.5 } };
  let lastLayout: TextLayout | null = null;
  let lastPose: Pose | null = null;
  const fittedPose = blankPose();
  function fitLastPose(): void {
    lastPose = null;
    const lay = lastLayout;
    if (!lay) return;
    const base = (narrow ? NARROW : WIDE)[subjects.length - 1];
    const p = mixPose(base, base, 0, fittedPose);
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
    lastPose = p;
  }

  function resize(w: number, h: number, dpr: number): void {
    width = Math.max(1, Math.round(w));
    height = Math.max(1, Math.round(h));
    deviceDpr = dpr || 1;
    narrow = width <= TUNING.narrowWidth;
    camera.aspect = width / height;
    camera.fov = narrow ? NARROW_FOV : WIDE_FOV;
    fitLastPose();
    world.dustUniforms.uViewHeight.value = height;
    back.aspect.value = width / height;
    grade.uAspect.value = width / height;
    applyLevel();
  }

  // ---------------------------------------------------------------- governor
  let lastTime = -1;
  let frames = 0;
  let total = 0;
  let longest = 0;
  let frameMs = 0;
  const shown = { frames: 0, total: 0 }; // the readout's own second, which never pauses
  let wait = GOVERNOR.grace; // seconds still to ignore
  let strikes = 0;
  let quick = 0;
  let climbAfter = GOVERNOR.climb;
  let probing = 0; // windows left in which a slow one counts against the last climb
  let cooldown = GOVERNOR.cooldown;
  let dire = 0; // windows in a row far too slow to show
  let gaveUp = false;
  // a run of steps down without a good window in between
  const run = { from: 0, first: 0, steps: 0 };
  const startLevel = level;

  const at = (i: number) => resolveLevel(LEVELS[i], width, height, deviceDpr);
  /** The next level down (1) or up (-1) that is really different on this screen, or -1. */
  const neighbour = (from: number, dir: 1 | -1): number => {
    const now = at(from);
    for (let i = from + dir; i >= startLevel && i < LEVELS.length; i += dir) if (!sameLevel(at(i), now)) return i;
    return -1;
  };
  const moveTo = (to: number, settle: number) => {
    level = to;
    wait = settle;
    applyLevel();
  };

  const govern = (dt: number) => {
    if (dt <= 0) return;
    if (dt > GOVERNOR.pause) {
      // the tab was away: begin again
      frames = 0;
      total = 0;
      longest = 0;
      strikes = 0;
      quick = 0;
      wait = Math.max(wait, GOVERNOR.settle);
      return;
    }
    shown.frames++;
    shown.total += dt;
    if (shown.total >= 1) {
      frameMs = (shown.total / shown.frames) * 1000;
      shown.frames = 0;
      shown.total = 0;
    }
    if (forced) return;
    if (wait > 0) {
      wait -= dt;
      return;
    }
    frames++;
    total += dt;
    longest = Math.max(longest, dt);
    if (total < GOVERNOR.window || frames < GOVERNOR.frames) return;
    // one long frame is a hitch (a texture upload, the loop resuming), not the pace
    const average = (total - longest) / (frames - 1);
    frames = 0;
    total = 0;
    longest = 0;

    // A machine that cannot hold 20 fps with every effect off (software GL on a slow CPU) is
    // better served by the still drawings than by a stuttering canvas.
    dire = average > GOVERNOR.hopeless ? dire + 1 : 0;
    if (!gaveUp && (dire >= GOVERNOR.hopelessAnyLevel || (dire >= GOVERNOR.hopelessWindows && at(level).mode === 'bare'))) {
      gaveUp = true;
      opts.onTooSlow?.();
      return;
    }

    if (average > GOVERNOR.slow) {
      quick = 0;
      if (++strikes < GOVERNOR.strikes) return;
      strikes = 0;
      if (probing > 0) {
        // the level just tried is too much: wait longer before trying it again
        probing = 0;
        climbAfter = Math.min(600, climbAfter * GOVERNOR.backoff);
      }
      if (run.steps === 0) {
        run.from = level;
        run.first = average;
      }
      let next = neighbour(level, 1);
      // effects go first; resolution only when the frames crawl
      if (next >= 0 && at(next).pr < 1 && average < GOVERNOR.crawl) next = -1;
      const gained = average <= run.first * GOVERNOR.gain;
      if (run.steps > 0 && !gained && (run.steps >= 2 || next < 0)) {
        // The steps bought nothing, so the display or the page sets the pace, not this canvas:
        // go back to where the run started and leave it there for a while.
        run.steps = 0;
        moveTo(run.from, cooldown);
        cooldown *= 4;
        return;
      }
      if (next < 0) return;
      run.steps++;
      // the level being left has just proved too much: do not hurry back into it
      climbAfter = Math.max(climbAfter, GOVERNOR.climb * GOVERNOR.backoff);
      moveTo(next, GOVERNOR.settle);
      return;
    }

    strikes = 0;
    run.steps = 0;
    if (probing > 0) probing--;
    if (average < GOVERNOR.fast && level > startLevel) {
      // sustained headroom: a level given up during a bad spell is tried again
      if (++quick >= climbAfter) {
        quick = 0;
        const up = neighbour(level, -1);
        if (up >= 0) {
          probing = 4;
          moveTo(up, GOVERNOR.settle);
        }
      }
    } else {
      quick = 0;
    }
  };

  // ---------------------------------------------------------------- frame
  const pose = blankPose();
  const anchor = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const lookAt = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  let pointerX = 0;
  let pointerY = 0;
  let parallaxX = 0;
  let parallaxY = 0;
  const rimPoint = new THREE.Vector3();
  const rimDir = new THREE.Vector3();

  function place(index: number, turn: number, scale: number, x: number, y: number, z: number): void {
    const s = subjects[index];
    s.visible = true;
    s.rotation.set(0, turn, 0);
    s.scale.setScalar(scale);
    s.position.set(x, y, z);
  }

  function frame(state: SceneState, time: number, view?: FrameView): void {
    if (shaderFailed) throw new Error('shader program failed');
    const dt = lastTime < 0 ? 0 : time - lastTime;
    lastTime = time;
    govern(dt);

    const last = subjects.length - 1;
    const from = Math.min(last, Math.max(0, Math.round(state.from) || 0));
    const to = Math.min(last, Math.max(0, Math.round(state.to) || 0));
    const eased = from === to ? 0 : ease(clamp01(state.t));
    // progress 0..3 across the four scenes; `f` is the link being travelled, `e` how far along it
    const progress = from + eased;
    const f = Math.min(last - 1, Math.floor(progress));
    const e = clamp01(progress - f);

    // camera
    // while a scene is held the camera keeps creeping in and around with the scroll; the creep is
    // handed back as the transition takes over
    let drift = 0;
    let raw = progress;
    if (view && view.scroll !== null) {
      raw = Math.min(last + 1, Math.max(0, view.scroll));
      const frac = raw - Math.floor(raw);
      const held = raw >= last ? Math.min(1, raw - last) : clamp01(frac / Math.max(0.01, view.hold));
      drift = held * (1 - smoothstep(0, 0.5, clamp01(state.t)));
    }
    const poses = narrow ? NARROW : WIDE;
    mixPose(poses[f], (f + 1 === last && lastPose) || poses[f + 1], e, pose);
    const k = 1 - Math.exp(-Math.min(dt, 0.1) * 3.5);
    parallaxX += (pointerX - parallaxX) * k;
    parallaxY += (pointerY - parallaxY) * k;
    const az = pose.az + Math.sin(time * 0.33) * pose.sway + parallaxX * TUNING.parallaxAz + drift * 0.07;
    const el = Math.max(0.05, pose.el + Math.sin(time * 0.21 + 1) * pose.sway * 0.25 - parallaxY * TUNING.parallaxEl);
    const dist = pose.dist * distanceScale(narrow, camera.aspect) * (1 - TUNING.drift * drift);
    lookAt.set(0, pose.lookY, 0);
    camera.position.set(Math.sin(az) * Math.cos(el) * dist, pose.lookY + Math.sin(el) * dist, Math.cos(az) * Math.cos(el) * dist);
    camera.up.copy(up);
    camera.lookAt(lookAt);
    const short = shortness(narrow, height);
    const oy = pose.oy + pose.tight * short;
    camera.setViewOffset(width, height, -pose.ox * width, -oy * height, width, height);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    fog.near = Math.max(0.01, dist + pose.fogNear);
    fog.far = dist + pose.fogFar;
    renderer.toneMappingExposure = pose.exposure;

    // subjects: the pair on link f, nested; everything else hidden
    for (const s of subjects) s.visible = false;
    const link = chain[f];
    // the wafer also turns with the scroll
    const turnA = idleTurn(f, time) + (f === 0 ? Math.min(1, raw) * 0.35 : 0);
    const turnB = idleTurn(f + 1, time);
    const turn = lerp(turnA, turnB, e);
    const childScale = Math.pow(link.scale, 1 - e);
    const parentScale = childScale / link.scale;
    // the child's origin travels from its anchor on the parent to the centre of the stage
    anchor.set(link.anchor[0], link.anchor[1], link.anchor[2]).applyAxisAngle(up, turnA).multiplyScalar(1 - e);
    offset.set(link.anchor[0], link.anchor[1], link.anchor[2]).applyAxisAngle(up, turn).multiplyScalar(parentScale);
    const rest = tier === 'low' ? 0 : TUNING.waferRest[narrow ? 1 : 0];
    // the wafer does not fall out of sight: it comes to rest below the lifted die, deep in the fog,
    // and only leaves when the camera dives into the die
    const drop = f === 0 && rest > 0 ? rest : link.drop;
    const fall = link.drop > 0 ? drop * Math.pow(smoothstep(link.dropFrom, 1, e), 1.6) : 0;
    const parentGone = link.drop > 0 && e >= 1 && drop === link.drop;
    if (!parentGone) place(f, turn, parentScale, anchor.x - offset.x, anchor.y - offset.y - fall, anchor.z - offset.z);
    if (f === 1 && rest > 0 && e < 0.5) {
      const first = chain[0];
      const ws = parentScale / first.scale;
      const sink = (rest + (first.drop - rest) * Math.pow(smoothstep(0, 0.5, e), 1.5)) * parentScale;
      rimPoint.set(first.anchor[0], first.anchor[1], first.anchor[2]).applyAxisAngle(up, turn).multiplyScalar(ws);
      place(0, turn, ws, anchor.x - offset.x - rimPoint.x, anchor.y - offset.y - fall - rimPoint.y - sink, anchor.z - offset.z - rimPoint.z);
    }
    // the die always rides on the wafer; the array and the stack appear once their link is under way
    if (f === 0 || e > 0) place(f + 1, turn, childScale, anchor.x, anchor.y, anchor.z);

    world.setLid(f < 1 ? 1 : f > 1 ? 0 : 1 - smoothstep(0.34, 0.66, e));
    if (f === 2) world.setStackBuild(smoothstep(0.08, 0.98, e));
    world.setArrayLight(TUNING.arrayLight * (f === 2 ? lerp(1, 0.4, e) : 1));

    // activity
    glow.uTime.value = time;
    const scanT = (time % TUNING.scanPeriod) / TUNING.scanPeriod;
    glow.uScan.value.set(lerp(-1.3, 1.3, scanT), f === 0 ? TUNING.probe * (1 - smoothstep(0.1, 0.6, e)) : 0, 0.97, 0.243);
    const cycle = Math.floor(time / TUNING.accessPeriod);
    const cycleT = time / TUNING.accessPeriod - cycle;
    // rows are picked from the band of the floor that shows below the text
    const lo = world.rowAt(-0.85);
    const span = Math.max(1, world.rowAt(0.55) - lo);
    const row = lo + (Math.floor(Math.abs(Math.sin(cycle * 12.9898) * 43758.5453)) % span);
    // the selected row comes up softly and dies away
    const envelope = smoothstep(0, 0.16, cycleT) * Math.exp(-cycleT * 3.2);
    const arrayLevel = f === 1 ? smoothstep(0.5, 0.9, e) : f === 2 ? lerp(1, 0.3, e) : 0;
    glow.uAccess.value.set(world.rowZ(row), cycleT, cycle % 251, envelope * arrayLevel);
    world.ribbonLevel.w = f === 0 ? lerp(1.5, 1, e) : 1;
    world.underglow.value = f === 0 ? smoothstep(0.55, 1, e) * TUNING.underglow : f === 1 ? TUNING.underglow * (1 - smoothstep(0, 0.4, e)) : 0;
    // the lit island of the cell array: everything while it sits in the macro, a wide pool in its own
    // scene, a small one under the metal stack
    const pool = STACK_ON_ARRAY;
    if (f <= 1) glow.uSpot.value.set(0, 0.3, lerp(8, 1.9, smoothstep(0.55, 1, e)), 1.5);
    else glow.uSpot.value.set(lerp(0, pool.x, e), lerp(0.3, pool.z, e), lerp(1.9, 0.5, e), lerp(1.5, 0.7, e));

    // the studio follows the scene's own camera azimuth (not the sway), so each scene keeps its lighting
    // design while the idle sway, the pointer and the slow swing keep the reflections moving
    const studioTurn = pose.az + pose.envTurn + pose.envSwing * Math.sin(time * 0.17) + parallaxX * 0.4;
    scene.environmentRotation.y = studioTurn;
    studio?.uStudioTurn.value.set(Math.cos(studioTurn), Math.sin(studioTurn));
    // the key light leans with the pointer
    const keyAz = 0.74 + parallaxX * 0.9;
    key.position.set(Math.sin(keyAz) * 3.26, 4.5 - parallaxY * 1.4, Math.cos(keyAz) * 3.26);
    // the back light sits off to one side and leans toward the pointer; its mirror image in the
    // subject's plane is where the glint shows
    const rimAz = pose.az + 0.24 + 0.1 * Math.sin(time * 0.13) - parallaxX * 0.3;
    const rimEl = Math.max(0.1, pose.el);
    rimDir.set(-Math.sin(rimAz) * Math.cos(rimEl), Math.sin(rimEl), -Math.cos(rimAz) * Math.cos(rimEl));
    if (rim) {
      // the real light sits lower than the glint's, so its own mirror image stays off the subject
      const low = rimEl * 0.7;
      rim.position.set(-Math.sin(rimAz) * Math.cos(low) * 8, Math.sin(low) * 8, -Math.cos(rimAz) * Math.cos(low) * 8);
      rim.intensity = pose.rim * TUNING.rimLight;
    }
    if (orbit) {
      orbit.position.set(Math.cos(time * 0.27) * 3.3, 1.6 + 0.5 * Math.sin(time * 0.19), Math.sin(time * 0.27) * 3.3);
      // the polished lines of the cell array and every level of the stack mirror it at once, so it is
      // turned down there
      orbit.intensity = TUNING.accentLight * (f === 1 ? lerp(1, 0.6, e) : f === 2 ? lerp(0.6, 0.4, e) : 1);
    }
    glow.uRim.value.set(rimDir.x, rimDir.y, rimDir.z, 0);
    rimPoint.copy(rimDir).transformDirection(camera.matrixWorldInverse);
    glow.uRim.value.set(rimPoint.x, rimPoint.y, rimPoint.z, f === 0 ? TUNING.grating * pose.grating * (1 - smoothstep(0.5, 0.95, e)) : 0);
    world.dustUniforms.uTravel.value = progress * 0.5;
    // Over the wafer the air stays dark: only faint dust, no out-of-focus motes, and (below) no
    // bloom or streak, which would carry the wafer's light past its rim.
    const air = f === 0 ? smoothstep(0.3, 0.9, e) : 1;
    world.dustUniforms.uLevel.value = lerp(0.16, 0.3, air);
    world.bokehLevel.value = 0.35 * air;
    if (bloom) bloom.strength = TUNING.bloomStrength * air;

    // screen-space helpers
    grade.uTime.value = time;
    grade.uScrim.value.set(pose.scrim[0], 1 - pose.scrim[1], pose.scrim[2], pose.scrim[3] * (1 + short));
    grade.uScrimStrength.value = pose.scrim[4];
    back.center.set(0.5 + pose.ox, 0.5 - oy);
    back.level.value = pose.glow;
    grade.uLens.value.set(dist, pose.lens[0], pose.lens[1], pose.lens[2]);
    grade.uClip.value.set(camera.near, camera.far);
    grade.uStreak.value.set(TUNING.streak * air, TUNING.streakLength);
    const band = view ? view.band : null;
    if (band && band.opacity > 0.01) {
      const p = (band.scene >= last && lastPose) || (narrow ? NARROW : WIDE)[Math.min(last, Math.max(0, band.scene))];
      // `band.y` is the middle of the pin; the text may sit above or below it
      grade.uBand.value.set(p.scrim[0], 1 - (band.y + p.scrim[1] - 0.5), p.scrim[2], p.scrim[3] * (1 + short));
      grade.uBandStrength.value = Math.min(1, band.opacity) * Math.max(0.65, p.scrim[4]);
    } else {
      grade.uBandStrength.value = 0;
    }

    if (composer) {
      composer.render();
    } else {
      renderer.setRenderTarget(null);
      renderer.autoClear = true;
      renderer.render(scene, camera);
      renderer.autoClear = false;
      renderer.render(overlayScene, camera);
      renderer.autoClear = true;
    }
  }

  let disposed = false;
  function dispose(): void {
    disposed = true;
    dropComposer();
    world.dispose();
    environment?.dispose();
    studio?.dispose();
    for (const m of [back.mesh, overlay]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    renderer.dispose();
    renderer.forceContextLoss();
  }

  // ---------------------------------------------------------------- warm-up
  resize(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight, window.devicePixelRatio || 1);
  // compile every program now, with all four subjects in the scene, so no scene hitches on entry
  for (const s of subjects) s.visible = true;
  world.setLid(0.5);
  camera.updateProjectionMatrix();
  // compileAsync needs KHR_parallel_shader_compile; without it compile on the spot
  const parallel = renderer.extensions.has('KHR_parallel_shader_compile');
  const warm = async (s: THREE.Scene) => {
    if (parallel) await renderer.compileAsync(s, camera);
    else renderer.compile(s, camera);
  };
  // materials compile one program for the HDR target and another for the canvas
  const post = composer as EffectComposer | null;
  if (post) renderer.setRenderTarget(post.readBuffer);
  await warm(scene);
  renderer.setRenderTarget(null);
  if (!post) {
    await warm(overlayScene);
  } else {
    // The governor may leave the post levels later. Have the canvas programs ready by then, or
    // that step stalls on compiling every material in one frame.
    if (parallel) {
      // these compile off the main thread, behind the first frames
      renderer.compile(scene, camera);
      renderer.compile(overlayScene, camera);
    } else {
      // here compiling blocks: do it one object at a time, between frames
      const queue: Array<[THREE.Object3D, THREE.Scene]> = [];
      for (const s of [scene, overlayScene]) {
        s.traverse((o) => {
          if ((o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints) queue.push([o, s]);
        });
      }
      const next = () => {
        const item = queue.pop();
        if (!item || disposed) return;
        // between frames the canvas is the render target, so this compiles the canvas programs
        if (LEVELS[level].mode !== 'bare') renderer.compile(item[0], camera, item[1]);
        setTimeout(next, 30);
      };
      setTimeout(next, 30);
    }
  }
  if (shaderFailed) throw new Error('shader program failed');

  return {
    frame,
    resize,
    pointer(x: number, y: number) {
      pointerX = Math.max(-1, Math.min(1, x));
      pointerY = Math.max(-1, Math.min(1, y));
    },
    textLayout(layout: TextLayout | null) {
      lastLayout = layout;
      fitLastPose();
    },
    dispose,
    stats() {
      const size = renderer.getDrawingBufferSize(new THREE.Vector2());
      return {
        tier,
        level,
        mode: `${resolved.mode}${resolved.samples ? ` msaa${resolved.samples}` : ''}${resolved.fxaa ? ' fxaa' : ''}${forced ? ' (pinned)' : ''}`,
        pixelRatio: resolved.pr,
        samples: resolved.samples,
        width: size.x,
        height: size.y,
        gpu,
        software,
        frameMs,
      };
    },
    tier,
  };
}
