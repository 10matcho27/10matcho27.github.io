// Wires the scroll story: measures the scenes, fades the scene text and drives the renderer.
// Without WebGL, with reduced motion, or on any error it switches to the build-time still drawings.
import type { FrameView, Quality, SceneRenderer } from './renderer';
import { sceneState, textOpacity } from './timeline';

const HOLD = 0.2; // fraction of each scene spent settled before the morph starts (mockup)
const TEXT_SHIFT = 26; // px the text drifts while fading (mockup)
const STILL_CLASS = 'is-still';
const LIVE_CLASS = 'is-live'; // set once the first frame is drawn; the canvas fades in on it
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

/**
 * `?debug=1` shows what the scene is doing in a corner of the page: quality tier, render level,
 * pixel ratio, drawing-buffer size, the GL renderer string and the frame time.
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

// three.js is loaded only when the animated scene can actually run.
export async function initScrollStory(root: HTMLElement): Promise<void> {
  const canvas = root.querySelector<HTMLCanvasElement>('#scene-canvas');
  const scenes = Array.from(root.querySelectorAll<HTMLElement>('.scene[data-scene]'));
  const pins = scenes.map((scene) => scene.querySelector<HTMLElement>('.pin'));
  const cleanups: (() => void)[] = [];
  let renderer: SceneRenderer | null = null;
  let rafId = 0;
  let stopped = false;
  const debug = debugReadout();
  let debugTimer = 0;

  const listen = (target: EventTarget, type: string, fn: EventListener, options?: AddEventListenerOptions) => {
    target.addEventListener(type, fn, options);
    cleanups.push(() => target.removeEventListener(type, fn, options));
  };

  const setWillChange = (on: boolean) => {
    for (const pin of pins) pin?.style.setProperty('will-change', on ? 'opacity, transform' : 'auto');
  };

  // Text is fully visible unless this script is animating it; the still mode restores that.
  const fallback = (reason: string) => {
    if (stopped) return;
    stopped = true;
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
    root.classList.remove(LIVE_CLASS);
    root.classList.add(STILL_CLASS);
    try {
      renderer?.dispose();
    } catch {
      // nothing left to clean up
    }
    renderer = null;
  };

  if (!canvas || scenes.length === 0) return;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (reducedMotion.matches) {
    fallback('reduced motion is on');
    return;
  }
  if (!hasWebGL2()) {
    fallback('no WebGL2');
    return;
  }

  try {
    const { createRenderer } = await import('./renderer');
    // The renderer picks its own quality tier and adapts it to the measured frame time.
    // `?quality=high|medium|low` pins a tier, for comparing them by eye.
    const params = new URLSearchParams(window.location.search);
    const asked = params.get('quality');
    const quality: Quality = asked === 'high' || asked === 'medium' || asked === 'low' ? asked : 'auto';
    // with the debug readout on, `&level=N` pins one render level
    const level = debug && params.has('level') ? Number(params.get('level')) : undefined;
    const accent =
      getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || DEFAULT_ACCENT;
    // Listen before the (asynchronous) set-up, so a context lost while shaders compile still falls back.
    listen(canvas, 'webglcontextlost', () => fallback('the GL context was lost'));
    listen(reducedMotion, 'change', () => reducedMotion.matches && fallback('reduced motion is on'));
    const created = await createRenderer(canvas, {
      accent,
      quality,
      level,
      // deferred: the renderer is inside its own frame when it reports this
      onTooSlow: () => setTimeout(() => fallback('frames are too slow'), 0),
    });
    if (stopped) {
      created?.dispose();
      return;
    }
    if (!created) {
      fallback('the renderer could not start');
      return;
    }
    renderer = created;
    const active = created;

    let tops: number[] = [];
    let heights: number[] = [];
    let viewWidth = window.innerWidth;
    let lastProgress: number | null = null; // taken each frame, before any resize can move the layout
    let layoutVersion = 0; // bumped by measure()
    let pinKey = ''; // scroll position, viewport height and layout the pin styles were last written for
    let inView = true;
    let running = false;
    let live = false;

    // The last scene's text is large (a heading, then the publication row across the screen): the
    // renderer frames its subject in the room that text leaves.
    const lastPin = pins[pins.length - 1];
    const lastHead = lastPin ? Array.from(lastPin.querySelectorAll<HTMLElement>('h2 .fixed-lines, .lead .fixed-lines')) : [];
    const lastRow = lastPin?.querySelector<HTMLElement>('[data-pubs]') ?? null;
    const nav = document.querySelector<HTMLElement>('.nav');
    const measureText = () => {
      if (!lastPin || !lastRow || lastHead.length === 0) return;
      // Fractions of the canvas, which is what the renderer draws into. Like the pins it is 100vh
      // tall; on a phone that is the viewport with the browser's toolbar away, and it does not
      // change when the toolbar shows or hides, as window.innerHeight does.
      const vw = canvas.clientWidth || window.innerWidth || 1;
      const vh = canvas.clientHeight || lastPin.offsetHeight || window.innerHeight || 1;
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
      active.textLayout({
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
      active.resize(
        canvas.clientWidth || window.innerWidth,
        canvas.clientHeight || window.innerHeight,
        window.devicePixelRatio || 1,
      );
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

    // A width change (rotation, window resize) moves every scene because they are sized in vh.
    // Keep the reader on the same scene and fraction so the text and background stay paired.
    // Height-only changes (mobile URL bar) leave the scroll position alone.
    const onResize = () => {
      if (stopped) return;
      try {
        const progress = window.innerWidth !== viewWidth ? lastProgress : null;
        measure();
        sizeCanvas();
        if (progress !== null) {
          const i = Math.min(Math.floor(progress), tops.length - 1);
          const target = Math.round(tops[i] + (progress - i) * heights[i]);
          if (Math.abs(window.scrollY - target) > 1) window.scrollTo({ top: target, behavior: 'instant' });
        }
      } catch {
        fallback('resizing failed');
      }
    };

    const frame = (now: number) => {
      rafId = 0;
      if (stopped || !running) return;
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
        // text that is fading in is still travelling up the screen; tell the renderer where it is
        let band: FrameView['band'] = null;
        for (let i = 0; i < scenes.length; i++) {
          const d = (y - tops[i]) / vh;
          if (d >= 0 || d <= -1) continue;
          const o = textOpacity(d, i === scenes.length - 1);
          if (o > 0) band = { scene: i, y: 0.5 - d, opacity: o * Math.min(1, -d / 0.1) };
        }
        active.frame(sceneState(y, tops, HOLD), now / 1000, { scroll: lastProgress, hold: HOLD, band });
        if (!live) {
          live = true;
          root.classList.add(LIVE_CLASS);
        }
      } catch {
        fallback('a frame failed');
        return;
      }
      rafId = requestAnimationFrame(frame);
    };

    // Render only while the story is on screen and the tab is visible.
    const updateRunning = () => {
      const should = !stopped && inView && !document.hidden;
      if (should === running) return;
      running = should;
      // will-change stays on for as long as the story is on screen: any scroll can start a fade, and
      // toggling it per scroll would rebuild the compositing layers mid-fade.
      setWillChange(should);
      if (should) {
        if (!rafId) rafId = requestAnimationFrame(frame);
      } else if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    measure();
    sizeCanvas();

    listen(window, 'resize', onResize);
    listen(window, 'orientationchange', () => requestAnimationFrame(() => !stopped && onResize()));
    listen(window, 'load', onResize);
    listen(document, 'visibilitychange', updateRunning);
    // Pointer parallax, for devices that have a pointer that hovers.
    if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      listen(
        window,
        'pointermove',
        (event) => {
          const e = event as PointerEvent;
          active.pointer((e.clientX / (window.innerWidth || 1)) * 2 - 1, (e.clientY / (window.innerHeight || 1)) * 2 - 1);
        },
        { passive: true },
      );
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
      const show = () => {
        const s = active.stats();
        debug(
          [
            `tier ${s.tier}  level ${s.level} ${s.mode}`,
            `pixel ratio ${s.pixelRatio.toFixed(2)} of ${(window.devicePixelRatio || 1).toFixed(2)}  canvas ${s.width}x${s.height}`,
            `frame ${s.frameMs ? s.frameMs.toFixed(1) + ' ms' : 'measuring'}`,
            `gl ${s.gpu || 'unknown'}${s.software ? ' (software)' : ''}`,
          ].join('\n'),
        );
      };
      show();
      debugTimer = window.setInterval(show, 500);
    }
  } catch {
    fallback('the scene failed to start');
  }
}
