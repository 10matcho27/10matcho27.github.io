// Wires the scroll story: measures the scenes, fades the scene text and drives the background.
// The background is the live 3D renderer where the machine can draw it; the lite scene (frames taken
// of that renderer, see lite.ts) where it cannot, or could not on an earlier visit; and the
// build-time still drawings with reduced motion, or when the lite frames do not load either.
import { createLite, type LitePlayer } from './lite';
import type { FrameView, Quality, SceneRenderer } from './renderer';
import { sceneState, textOpacity } from './timeline';

const HOLD = 0.2; // fraction of each scene spent settled before the morph starts (mockup)
const TEXT_SHIFT = 26; // px the text drifts while fading (mockup)
const STILL_CLASS = 'is-still';
const LIVE_CLASS = 'is-live'; // set once the first frame is drawn; the canvas fades in on it
const LITE_CLASS = 'is-lite'; // the same for the lite scene's canvas
const CROSS_FADE = 900; // ms the live canvas stays under the lite one while that fades in
// A machine that proved too slow for the 3D scene starts in the lite one on its next visits, with
// no stutter first. The note expires, so the machine gets another try now and then.
const MEMORY = { key: 'scene-too-slow', days: 7 };
const DEFAULT_ACCENT = '#64d2ff';

function hasWebGL2(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    // hand the probe's context back at once: browsers allow only a few live ones per page
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return gl !== null;
  } catch {
    return false;
  }
}

function tooSlowBefore(): boolean {
  try {
    const at = Number(window.localStorage.getItem(MEMORY.key));
    if (!(at > 0)) return false;
    const age = Date.now() - at;
    if (age >= 0 && age < MEMORY.days * 864e5) return true;
    window.localStorage.removeItem(MEMORY.key);
  } catch {
    // no storage (private mode, blocked): every visit measures for itself
  }
  return false;
}

function rememberTooSlow(): void {
  try {
    window.localStorage.setItem(MEMORY.key, String(Date.now()));
  } catch {
    // see above
  }
}

/**
 * `?debug=1` shows what the scene is doing in a corner of the page: quality tier, render level,
 * pixel ratio, drawing-buffer size, the GL renderer string and the frame time; or that the lite
 * scene or the still drawings are on, and why.
 */
function debugReadout(): ((text: string) => void) | null {
  if (new URLSearchParams(window.location.search).get('debug') !== '1') return null;
  const el = document.createElement('pre');
  el.dataset.sceneDebug = '';
  el.style.cssText =
    'position:fixed;left:8px;bottom:8px;z-index:1000;margin:0;padding:6px 8px;background:rgba(0,0,0,.78);color:#e8e8e8;font:11px/1.45 ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap;max-width:calc(100vw - 16px);pointer-events:none';
  el.textContent = 'scene: starting';
  document.body.append(el);
  return (text) => {
    el.textContent = text;
  };
}

// three.js is loaded only when the live scene can actually run.
export async function initScrollStory(root: HTMLElement): Promise<void> {
  const canvas = root.querySelector<HTMLCanvasElement>('#scene-canvas');
  const scenes = Array.from(root.querySelectorAll<HTMLElement>('.scene[data-scene]'));
  const pins = scenes.map((scene) => scene.querySelector<HTMLElement>('.pin'));
  const cleanups: (() => void)[] = [];
  let mode: 'starting' | 'live' | 'lite' | 'still' = 'starting';
  let live: SceneRenderer | null = null;
  let lite: LitePlayer | null = null;
  let liteView: HTMLElement | null = null;
  let liteReason = '';
  let rafId = 0;
  const debug = debugReadout();
  let debugTimer = 0;

  const listen = (target: EventTarget, type: string, fn: EventListener, options?: AddEventListenerOptions) => {
    target.addEventListener(type, fn, options);
    cleanups.push(() => target.removeEventListener(type, fn, options));
  };

  const setWillChange = (on: boolean) => {
    for (const pin of pins) pin?.style.setProperty('will-change', on ? 'opacity, transform' : 'auto');
  };

  // The still drawings. Text is fully visible unless this script is animating it; this restores that.
  const still = (reason: string) => {
    if (mode === 'still') return;
    mode = 'still';
    if (debugTimer) clearInterval(debugTimer);
    debug?.(`scene: still drawings (${reason})`);
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    for (const fn of cleanups.splice(0)) fn();
    for (const pin of pins) {
      if (!pin) continue;
      pin.style.removeProperty('opacity');
      pin.style.removeProperty('transform');
      pin.style.removeProperty('pointer-events');
    }
    setWillChange(false);
    root.classList.remove(LIVE_CLASS, LITE_CLASS);
    root.classList.add(STILL_CLASS);
    for (const painter of [live, lite]) {
      try {
        painter?.dispose();
      } catch {
        // nothing left to clean up
      }
    }
    live = null;
    lite = null;
    liteView?.remove();
    liteView = null;
  };

  if (!canvas || scenes.length === 0) return;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (reducedMotion.matches) {
    still('reduced motion is on');
    return;
  }
  listen(reducedMotion, 'change', () => reducedMotion.matches && still('reduced motion is on'));

  // ---------------------------------------------------------------- the story, whoever paints it
  let tops: number[] = [];
  let heights: number[] = [];
  let viewWidth = window.innerWidth;
  let lastProgress: number | null = null; // taken each frame, before any resize can move the layout
  let layoutVersion = 0; // bumped by measure()
  let pinKey = ''; // scroll position, viewport height and layout the pin styles were last written for
  let inView = true;
  let running = false;
  let started = false;
  // the lite scene once it exists: the live one may still be there, frozen under it, for the cross-fade
  const painter = () => lite ?? live;

  // The last scene's text is large (a heading, then the publication row across the screen): the
  // background frames its subject in the room that text leaves.
  const lastPin = pins[pins.length - 1];
  const lastHead = lastPin ? Array.from(lastPin.querySelectorAll<HTMLElement>('h2 .fixed-lines, .lead .fixed-lines')) : [];
  const lastRow = lastPin?.querySelector<HTMLElement>('[data-pubs]') ?? null;
  const nav = document.querySelector<HTMLElement>('.nav');
  const viewSize = () => ({
    // The background canvases, like the pins, are 100vh tall; on a phone that is the viewport with
    // the browser's toolbar away, and it does not change when the toolbar shows or hides, as
    // window.innerHeight does.
    width: canvas.clientWidth || liteView?.clientWidth || window.innerWidth || 1,
    height: canvas.clientHeight || liteView?.clientHeight || lastPin?.offsetHeight || window.innerHeight || 1,
  });
  const measureText = () => {
    if (!lastPin || !lastRow || lastHead.length === 0) return;
    // fractions of the canvas, which is what the background is drawn into
    const { width: vw, height: vh } = viewSize();
    const pin = lastPin.getBoundingClientRect();
    const within = (rects: DOMRect[]) => ({
      left: Math.min(...rects.map((r) => r.left)) / vw,
      top: (Math.min(...rects.map((r) => r.top)) - pin.top) / vh,
      right: Math.max(...rects.map((r) => r.right)) / vw,
      bottom: (Math.max(...rects.map((r) => r.bottom)) - pin.top) / vh,
    });
    // the heading's lines themselves, not their full-width blocks
    const lines = lastHead.map((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getBoundingClientRect();
    });
    painter()?.textLayout({
      head: within(lines),
      row: within([lastRow.getBoundingClientRect()]),
      top: (nav?.offsetHeight ?? 0) / vh,
      // a pin taller than the screen is not pinned: its text scrolls past the subject
      pinned: lastPin.offsetHeight <= vh + 1,
    });
  };

  const measure = () => {
    const y = window.scrollY;
    tops = scenes.map((el) => el.getBoundingClientRect().top + y);
    heights = scenes.map((el) => el.offsetHeight);
    layoutVersion++;
    measureText();
  };

  const sizeCanvas = () => {
    viewWidth = window.innerWidth;
    const { width, height } = viewSize();
    if (lite) lite.resize(width, height);
    else live?.resize(width, height, window.devicePixelRatio || 1);
  };

  // Scroll position as scene index + fraction of that scene, or null outside the story.
  const progressAt = (y: number): number | null => {
    for (let i = tops.length - 1; i >= 0; i--) {
      if (y >= tops[i]) {
        const f = (y - tops[i]) / Math.max(1, heights[i]);
        return f <= 1 ? i + f : null;
      }
    }
    return null;
  };

  // The live scene draws every frame. The lite one draws when something changes: this asks for it.
  const invalidate = () => {
    if (running && !rafId) rafId = requestAnimationFrame(frame);
  };

  // A width change (rotation, window resize) moves every scene because they are sized in vh.
  // Keep the reader on the same scene and fraction so the text and background stay paired.
  // Height-only changes (mobile URL bar) leave the scroll position alone.
  const onResize = () => {
    if (mode === 'still') return;
    try {
      const progress = window.innerWidth !== viewWidth ? lastProgress : null;
      measure();
      sizeCanvas();
      if (progress !== null) {
        const i = Math.min(Math.floor(progress), tops.length - 1);
        const target = Math.round(tops[i] + (progress - i) * heights[i]);
        if (Math.abs(window.scrollY - target) > 1) window.scrollTo({ top: target, behavior: 'instant' });
      }
      invalidate();
    } catch {
      worse('resizing failed');
    }
  };

  function frame(now: number): void {
    rafId = 0;
    if (mode === 'still' || !running) return;
    let again = false;
    try {
      const y = window.scrollY;
      const vh = window.innerHeight || 1;
      lastProgress = progressAt(y);
      const key = `${y}|${vh}|${layoutVersion}`;
      if (key !== pinKey) {
        pinKey = key;
        for (let i = 0; i < scenes.length; i++) {
          const pin = pins[i];
          if (!pin) continue;
          const d = (y - tops[i]) / vh;
          const o = textOpacity(d, i === scenes.length - 1);
          pin.style.opacity = o.toFixed(3);
          pin.style.transform = `translateY(${((1 - o) * (d < 0 ? TEXT_SHIFT : -TEXT_SHIFT)).toFixed(1)}px)`;
          pin.style.pointerEvents = o > 0.5 ? '' : 'none';
        }
      }
      // text that is fading in is still travelling up the screen; tell the painter where it is
      let band: FrameView['band'] = null;
      for (let i = 0; i < scenes.length; i++) {
        const d = (y - tops[i]) / vh;
        if (d >= 0 || d <= -1) continue;
        const o = textOpacity(d, i === scenes.length - 1);
        if (o > 0) band = { scene: i, y: 0.5 - d, opacity: o * Math.min(1, -d / 0.1) };
      }
      const state = sceneState(y, tops, HOLD);
      const view: FrameView = { scroll: lastProgress, hold: HOLD, band };
      if (lite) {
        again = lite.frame(state, view, now);
      } else if (live) {
        live.frame(state, now / 1000, view);
        root.classList.add(LIVE_CLASS);
        again = true;
      }
    } catch {
      worse('a frame failed');
      return;
    }
    if (again && !rafId) rafId = requestAnimationFrame(frame);
  }

  // Draw only while the story is on screen and the tab is visible.
  const updateRunning = () => {
    const should = mode !== 'still' && inView && !document.hidden;
    if (should === running) return;
    running = should;
    // will-change stays on for as long as the story is on screen: any scroll can start a fade, and
    // toggling it per scroll would rebuild the compositing layers mid-fade.
    setWillChange(should);
    if (should) {
      invalidate();
    } else if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  const showDebug = () => {
    if (!debug) return;
    if (lite) {
      debug(`scene: lite (${liteReason})\n${lite.stats()}`);
    } else if (live) {
      const s = live.stats();
      debug(
        [
          `tier ${s.tier}  level ${s.level} ${s.mode}`,
          `pixel ratio ${s.pixelRatio.toFixed(2)} of ${(window.devicePixelRatio || 1).toFixed(2)}  canvas ${s.width}x${s.height}`,
          `frame ${s.frameMs ? s.frameMs.toFixed(1) + ' ms' : 'measuring'}`,
          `gl ${s.gpu || 'unknown'}${s.software ? ' (software)' : ''}`,
          `subject at ${s.subject[0].toFixed(4)}, ${s.subject[1].toFixed(4)}`,
          `tilt ${s.tilt[0].toFixed(1)}, ${s.tilt[1].toFixed(1)} deg`,
        ].join('\n'),
      );
    }
  };

  const startStory = () => {
    started = true;
    measure();
    sizeCanvas();

    listen(window, 'resize', onResize);
    listen(window, 'orientationchange', () => requestAnimationFrame(() => mode !== 'still' && onResize()));
    listen(window, 'load', onResize);
    listen(window, 'scroll', invalidate, { passive: true });
    listen(document, 'visibilitychange', updateRunning);
    // Pointer parallax (live scene only), for devices that have a pointer that hovers.
    if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      listen(
        window,
        'pointermove',
        (event) => {
          if (lite || !live) return;
          const e = event as PointerEvent;
          live.pointer((e.clientX / (window.innerWidth || 1)) * 2 - 1, (e.clientY / (window.innerHeight || 1)) * 2 - 1);
        },
        { passive: true },
      );
      // the pointer out of the window (or the window out of use): the camera comes back to rest
      const gone = () => live?.pointerGone();
      listen(document.documentElement, 'mouseleave', gone);
      listen(window, 'blur', gone);
    }

    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver((entries) => {
        inView = entries[entries.length - 1].isIntersecting;
        updateRunning();
      });
      observer.observe(root);
      cleanups.push(() => observer.disconnect());
    }

    updateRunning();
    if (debug) {
      showDebug();
      debugTimer = window.setInterval(showDebug, 500);
    }
  };

  // ---------------------------------------------------------------- the lite scene
  // From the start, or over a live scene that has failed or is too slow: the story goes on at the
  // same scroll position, and the lite canvas fades in over the live one's last frame.
  const toLite = (reason: string) => {
    if (mode === 'lite' || mode === 'still') return;
    const old = live;
    mode = 'lite';
    liteReason = reason;
    try {
      const el = document.createElement('div');
      el.id = 'scene-lite-view';
      el.setAttribute('aria-hidden', 'true');
      canvas.after(el);
      liteView = el;
      const player = createLite(el, { base: import.meta.env.BASE_URL, invalidate });
      lite = player;
      if (started) {
        measure();
        sizeCanvas();
        invalidate();
      } else {
        startStory();
      }
      showDebug();
      player.ready.then(
        () => {
          if (lite !== player) return;
          root.classList.add(LITE_CLASS);
          window.setTimeout(
            () => {
              if (lite !== player) return;
              root.classList.remove(LIVE_CLASS);
              live = null;
              try {
                old?.dispose();
              } catch {
                // nothing left to clean up
              }
            },
            old ? CROSS_FADE : 0,
          );
        },
        () => lite === player && still('the lite frames could not be loaded'),
      );
    } catch {
      still('the lite scene could not start');
    }
  };

  /** One step down from whatever is drawing now. */
  function worse(reason: string): void {
    if (mode === 'lite') still(reason);
    else toLite(reason);
  }

  // ---------------------------------------------------------------- start
  // `?quality=ultra|high|medium|low` pins a tier of the live scene, for comparing them by eye;
  // `?quality=lite` asks for the lite scene.
  const params = new URLSearchParams(window.location.search);
  const asked = params.get('quality');
  const tier = asked === 'ultra' || asked === 'high' || asked === 'medium' || asked === 'low' ? asked : null;
  if (asked === 'lite') {
    toLite('asked for with ?quality=lite');
    return;
  }
  if (!tier && tooSlowBefore()) {
    toLite('the 3D scene was too slow here on an earlier visit');
    return;
  }
  if (!hasWebGL2()) {
    toLite('no WebGL2');
    return;
  }

  try {
    const { createRenderer } = await import('./renderer');
    if (mode !== 'starting') return;
    // The renderer picks its own quality tier and adapts it to the measured frame time.
    const quality: Quality = tier ?? 'auto';
    // with the debug readout on, `&level=N` pins one render level
    const level = debug && params.has('level') ? Number(params.get('level')) : undefined;
    const accent =
      getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || DEFAULT_ACCENT;
    // Listen before the (asynchronous) set-up, so a context lost while shaders compile still counts.
    listen(canvas, 'webglcontextlost', () => toLite('the GL context was lost'));
    const created = await createRenderer(canvas, {
      accent,
      quality,
      level,
      // `&look=az,el,distance,x,z` puts the camera where asked, to look a subject over
      look: debug && params.has('look') ? (params.get('look') ?? '').split(',').map(Number) : undefined,
      // and `&gpu=NAME` chooses the tier as if the machine had reported that GL renderer
      gpu: debug && params.has('gpu') ? (params.get('gpu') ?? undefined) : undefined,
      // and `&clean=1` leaves out the text shade and the grain: how the lite scene's frames are taken
      clean: debug !== null && params.get('clean') === '1',
      // deferred: the renderer is inside its own frame when it reports this
      onTooSlow: () =>
        setTimeout(() => {
          if (mode !== 'live') return;
          rememberTooSlow();
          toLite('frames are too slow');
        }, 0),
    });
    if (mode !== 'starting') {
      created?.dispose();
      return;
    }
    if (!created) {
      toLite('the renderer could not start');
      return;
    }
    live = created;
    mode = 'live';
    startStory();
  } catch {
    toLite('the scene failed to start');
  }
}
