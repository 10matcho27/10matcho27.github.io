// Three.js renderer for the scroll-story background: four solid, physically shaded subjects (wafer,
// die, cell array, metal stack) nested inside one another, a studio environment, bloom, fog, dust
// and a final grade. The scroll state drives one continuous zoom from the wafer down to the wires.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OcclusionPass } from './ao';
import { studioEnvironment, studioUniforms } from './env';
import { glowUniforms } from './glow';
import { buildWorld, type Detail } from './objects';
import { GradePass, backdrop, gradeUniforms, shadeOverlay } from './post';
import { LEVELS, LEVEL_ZERO, START_LEVEL, pickTier, resolveLevel, sameLevel, softwareGpu, type Quality, type Resolved, type Tier } from './quality';
import { NARROW, NARROW_FOV, NARROW_WIDTH, POINTER, WIDE, WIDE_FOV, blankPose, distanceScale, fitStackPose, idleTurn, lerp, links, mixPose, shortness, stepSpring, type Pose, type TextLayout } from './stage';
import { STACK_ON_ARRAY } from './layout';
import { ease, type SceneState } from './timeline';

export type { Quality, Tier } from './quality';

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
  macroAccess: 0.42, // brightness of the same access drawn on the macro in the die scene
  scanPeriod: 11, // seconds per probe sweep across the wafer
  occlusion: 0.85, // ultra tier: how much of the worked-out occlusion is applied
  occlusionReach: 0.045, // and the radius it looks at, as a share of the camera's distance
  fallbackAccent: '#64d2ff',
};

/**
 * Fixed budgets per tier. Ultra is the high tier's scene with finer textures and curves, under the
 * same studio (a sharper reflection map would make every glint brighter); what it adds on screen (supersampling, occlusion, a smoother lens blur) is in the
 * render levels and the post chain. It has no more light, bloom or dust than high.
 */
const DETAIL: Record<Tier, Detail> = {
  ultra: { physical: true, bump: true, waferTexture: 4096, chipTexture: 2048, patternTexture: 512, anisotropy: 16, array: { cols: 28, rows: 60 }, contacts: 7, lean: false, curveSegments: 256, dust: 620, bokeh: 34, analyticStudio: false },
  high: { physical: true, bump: true, waferTexture: 2048, chipTexture: 1024, patternTexture: 256, anisotropy: 8, array: { cols: 28, rows: 60 }, contacts: 7, lean: false, curveSegments: 128, dust: 620, bokeh: 34, analyticStudio: false },
  medium: { physical: true, bump: false, waferTexture: 1024, chipTexture: 1024, patternTexture: 256, anisotropy: 4, array: { cols: 22, rows: 47 }, contacts: 4, lean: false, curveSegments: 96, dust: 300, bokeh: 18, analyticStudio: false },
  low: { physical: false, bump: false, waferTexture: 1024, chipTexture: 512, patternTexture: 256, anisotropy: 1, array: { cols: 16, rows: 34 }, contacts: 1, lean: true, curveSegments: 64, dust: 140, bokeh: 0, analyticStudio: true },
};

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
  farGone: 0.1, // a window averaging this (10 fps) without post-processing ends it at once
  stalled: 0.08, // seconds: a frame this long is a stalled one
  stalledFrames: 12, // this many of those in a row without post-processing end it too, grace period or not,
  stalledAfter: 2, // once the scene has run this many seconds: the page's own loading is not judged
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

export type { TextArea, TextLayout } from './stage';

export interface SceneRenderer {
  frame(state: SceneState, timeSec: number, view?: FrameView): void;
  resize(width: number, height: number, dpr: number): void;
  /**
   * Where the last scene's text sits. That text is large and its size depends on the language and
   * the screen, so the subject is framed in the room it leaves instead of at a fixed place.
   */
  textLayout(layout: TextLayout | null): void;
  /** Pointer position in -1..1 across the viewport: the camera leans around the subject with it. */
  pointer(x: number, y: number): void;
  /** The pointer has left the window: the camera eases back to rest. */
  pointerGone(): void;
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
  /** Where the subject's origin sat in the last frame: fractions of the viewport, y down. */
  subject: [number, number];
  /** How far the pointer has turned the camera around the subject: degrees to the side and upward. */
  tilt: [number, number];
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

export interface RendererOptions {
  accent: string;
  quality: Quality;
  /** Pins a render level (numbered as in the readout: 0 is the high tier's best), for looking at one in isolation. */
  level?: number;
  /** A GL renderer string to choose the tier by in place of this machine's, for trying the choice out. */
  gpu?: string;
  /**
   * A camera of one's own for looking a subject over, in place of the scene's: azimuth, elevation
   * (radians), distance, and the point looked at on the subject's plane (x, z). The subject holds still.
   */
  look?: number[];
  /** Called once when even the lightest level cannot be drawn at a usable pace. */
  onTooSlow?: () => void;
  /**
   * For taking the frames of the lite scene (lite.ts): no shade behind the text and no film grain.
   * The lite player draws the shade itself, where the text is on the screen it runs on.
   */
  clean?: boolean;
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
  const asked = typeof opts.level === 'number' && Number.isFinite(opts.level) ? Math.floor(opts.level) + LEVEL_ZERO : -1;
  const pinned = asked >= 0 && asked < LEVELS.length ? asked : -1;
  const forced = opts.quality !== 'auto' || pinned >= 0;
  const look = opts.look && opts.look.length === 5 && opts.look.every(Number.isFinite) ? opts.look : null;
  const gpu = gpuName(gl);
  const software = softwareGpu(gpu);
  // a supersampled level is the ultra tier's own
  const lavish = (i: number) => Boolean(LEVELS[i].over);
  const nav = navigator as Navigator & { deviceMemory?: number };
  const tier: Tier =
    opts.quality === 'auto'
      ? pickTier({
          gpu: opts.gpu ?? gpu,
          width: canvas.clientWidth || window.innerWidth,
          coarse: typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches,
          cores: nav.hardwareConcurrency,
          memory: nav.deviceMemory,
        })
      : opts.quality;
  // ultra is the high tier's scene and effects, and more
  const rich = tier === 'high' || tier === 'ultra';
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
  let occlusion: OcclusionPass | null = null;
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
    occlusion?.dispose();
    gradePass?.dispose();
    composer?.dispose(); // disposes both of its targets, including `target`
    target?.dispose();
    composer = null;
    bloom = null;
    occlusion = null;
    gradePass = null;
    target = null;
  };

  const applyLevel = () => {
    const cfg = LEVELS[level];
    resolved = resolveLevel(cfg, width, height, deviceDpr);
    const { pr, scene: scenePr, samples, fxaa } = resolved;
    // the scene's own pixels: point sizes follow them
    pixelRatioUniform.value = scenePr;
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
      // the depth texture feeds the depth of field in the grade pass, and the occlusion
      target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples, ...(full ? { depthTexture: new THREE.DepthTexture(1, 1) } : {}) });
      composer = new EffectComposer(renderer, target);
      composer.addPass(new RenderPass(scene, camera));
      if (full) {
        bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), TUNING.bloomStrength, TUNING.bloomRadius, TUNING.bloomThreshold);
        composer.addPass(bloom);
        if (tier === 'ultra') {
          occlusion = new OcclusionPass(camera, TUNING.occlusionReach);
          composer.addPass(occlusion);
        }
      }
      gradePass = new GradePass(grade, {
        aberration: full && rich ? TUNING.aberration : 0,
        grain: opts.clean ? 0 : TUNING.grain,
        // the blur's taps are turned by a different angle at every pixel: twice as many leave half the noise
        blurTaps: full ? (tier === 'ultra' ? 16 : tier === 'high' ? 8 : 5) : 0,
        streakTaps: full && rich ? 10 : 0,
        fxaa,
        resolve: tier === 'ultra',
        occlusion: occlusion ? occlusion.target.texture : null,
      });
      composer.addPass(gradePass);
    }
    composer.setPixelRatio(scenePr);
    composer.setSize(width, height);
    // the bloom keeps to the canvas's pixels: its blurs are counted in them, and so is its look
    bloom?.setSize(width * pr * cfg.bloomScale, height * pr * cfg.bloomScale);
    grade.uSuper.value.set(scenePr / pr, 0.25 / (width * pr), 0.25 / (height * pr));
    if (occlusion) {
      // half the canvas each way: it is smooth, and the grade pass averages it further
      const w = Math.max(1, Math.round((width * pr) / 2));
      const h = Math.max(1, Math.round((height * pr) / 2));
      occlusion.resize(w, h);
      grade.uOcclusion.value.set(TUNING.occlusion, 1 / w, 1 / h);
    } else {
      grade.uOcclusion.value.x = 0;
    }
  };

  // The last scene's pose, moved into the room its text leaves (see `textLayout`).
  let lastLayout: TextLayout | null = null;
  let lastPose: Pose | null = null;
  const fittedPose = blankPose();
  function fitLastPose(): void {
    lastPose = lastLayout ? fitStackPose(lastLayout, width, height, fittedPose) : null;
  }

  function resize(w: number, h: number, dpr: number): void {
    width = Math.max(1, Math.round(w));
    height = Math.max(1, Math.round(h));
    deviceDpr = dpr || 1;
    narrow = width <= NARROW_WIDTH;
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
  let stalled = 0; // frames in a row that each took far too long
  let age = 0; // seconds of frames since the first one
  let gaveUp = false;
  const giveUp = () => {
    if (gaveUp) return;
    gaveUp = true;
    opts.onTooSlow?.();
  };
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
      stalled = 0;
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
    // Nothing but very long frames since the page opened, with every effect off already: no need
    // to sit through the grace period and three windows of it. A hitch (shaders, textures) is a few
    // such frames, never this many.
    age += dt;
    stalled = dt > GOVERNOR.stalled ? stalled + 1 : 0;
    if (stalled >= GOVERNOR.stalledFrames && age >= GOVERNOR.stalledAfter && at(level).mode === 'bare') {
      giveUp();
      return;
    }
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
    // better served by the lite scene than by a stuttering canvas.
    // (the supersampled levels are not held against it: the scene has not been tried yet)
    dire = average > GOVERNOR.hopeless && !lavish(level) ? dire + 1 : 0;
    const bare = at(level).mode === 'bare';
    if (!gaveUp && (dire >= GOVERNOR.hopelessAnyLevel || (bare && (dire >= GOVERNOR.hopelessWindows || average > GOVERNOR.farGone)))) {
      giveUp();
      return;
    }

    // the supersampled levels are a luxury: they are given up sooner than the rest
    if (average > (LEVELS[level].slow ?? GOVERNOR.slow)) {
      quick = 0;
      // (and one window too slow for any level is enough to leave them)
      if (++strikes < GOVERNOR.strikes && !(lavish(level) && average > GOVERNOR.slow)) return;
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
      // frames too slow for any level: the supersampled ones are all left at once
      while (next >= 0 && lavish(next) && average > GOVERNOR.slow) next = neighbour(next, 1);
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
  let pointerOver = false;
  const follow = { x: { x: 0, v: 0 }, y: { x: 0, v: 0 } };
  const tilt: [number, number] = [0, 0];
  const rimPoint = new THREE.Vector3();
  const rimDir = new THREE.Vector3();
  const subjectAt: [number, number] = [0.5, 0.5];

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
    const [omega, zeta] = pointerOver ? POINTER.follow : POINTER.release;
    const step = Math.min(Math.max(dt, 0), 0.1);
    stepSpring(follow.x, pointerX, omega, zeta, step);
    stepSpring(follow.y, pointerY, omega, zeta, step);
    const parallaxX = follow.x.x;
    const parallaxY = follow.y.x;
    // the pointer above the middle lifts the camera, below it lowers it
    tilt[0] = parallaxX * pose.tilt[0];
    tilt[1] = -parallaxY * pose.tilt[parallaxY < 0 ? 1 : 2];
    let az = pose.az + Math.sin(time * 0.33) * pose.sway + tilt[0] + drift * 0.07;
    let el = Math.max(0.05, pose.el + Math.sin(time * 0.21 + 1) * pose.sway * 0.25 + tilt[1]);
    let dist = pose.dist * distanceScale(narrow, camera.aspect) * (1 - TUNING.drift * drift);
    lookAt.set(0, pose.lookY, 0);
    if (look) {
      [az, el, dist] = look;
      lookAt.set(look[3], pose.lookY, look[4]);
      pose.ox = 0;
      pose.oy = 0;
      pose.tight = 0;
      pose.lens[2] = 0; // and all of it sharp
    }
    camera.position.set(lookAt.x + Math.sin(az) * Math.cos(el) * dist, pose.lookY + Math.sin(el) * dist, lookAt.z + Math.cos(az) * Math.cos(el) * dist);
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
    const turnA = look ? 0 : idleTurn(f, time) + (f === 0 ? Math.min(1, raw) * 0.35 : 0);
    const turnB = look ? 0 : idleTurn(f + 1, time);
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
    // the same read, seen on the macro before the camera is among the cells: it comes up as the die
    // arrives and hands over to the cell array as the lid opens
    const onMacro = f === 0 ? smoothstep(0.75, 1, e) : f === 1 ? 1 - smoothstep(0.22, 0.5, e) : 0;
    // (with no grade pass after it the line would stand out more than it does on the other levels)
    const calm = resolved.mode === 'bare' ? 0.6 : 1;
    world.macroAccess.set(chain[1].anchor[2] + world.rowZ(row) * chain[1].scale, cycleT, cycle % 251, TUNING.macroAccess * onMacro * calm);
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
    grade.uScrimStrength.value = opts.clean ? 0 : pose.scrim[4];
    // the glow far behind the subject goes the way the camera does, as anything distant would
    back.center.set(0.5 + pose.ox + parallaxX * POINTER.backdrop[0], 0.5 - oy - parallaxY * POINTER.backdrop[1]);
    subjectAt[0] = 0.5 + pose.ox;
    subjectAt[1] = 0.5 + oy;
    back.level.value = pose.glow;
    grade.uLens.value.set(dist, pose.lens[0], pose.lens[1], pose.lens[2]);
    grade.uClip.value.set(camera.near, camera.far);
    grade.uStreak.value.set(TUNING.streak * air, TUNING.streakLength);
    const band = view ? view.band : null;
    if (band && band.opacity > 0.01 && !opts.clean) {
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
      pointerOver = true;
    },
    pointerGone() {
      pointerX = 0;
      pointerY = 0;
      pointerOver = false;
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
        level: level - LEVEL_ZERO,
        mode: `${resolved.mode}${resolved.scene > resolved.pr ? ` x${(resolved.scene / resolved.pr).toFixed(2)}` : ''}${resolved.samples ? ` msaa${resolved.samples}` : ''}${resolved.fxaa ? ' fxaa' : ''}${forced ? ' (pinned)' : ''}`,
        pixelRatio: resolved.pr,
        samples: resolved.samples,
        width: size.x,
        height: size.y,
        gpu,
        software,
        frameMs,
        subject: [subjectAt[0], subjectAt[1]],
        tilt: [THREE.MathUtils.radToDeg(tilt[0]), THREE.MathUtils.radToDeg(tilt[1])],
      };
    },
    tier,
  };
}
