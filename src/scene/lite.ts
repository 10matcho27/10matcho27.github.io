// The lite scene: the scroll story played back from frames that were taken of the 3D renderer
// (public/scene-lite, see liteManifest.ts), for machines that cannot draw the real thing at a usable
// pace. A 2D canvas of the frames' own size shows the two frames either side of the scroll position,
// cross-faded, and the page's compositor fits it to the screen; the shade behind the text is a
// second, small canvas over it. Both are drawn only when something changes: there is no idle loop,
// and nothing is decoded or scaled on the main thread. No Three.js in here.
import { LITE, type LiteSet } from './liteManifest';
import type { FrameView } from './renderer';
import { NARROW, NARROW_WIDTH, WIDE, blankPose, distanceScale, fitStackPose, lerp, mixPose, shortness, type Pose, type TextLayout } from './stage';
import { ease, type SceneState } from './timeline';

const FEATHER = 0.16; // the text shade fades out over this many viewport heights, as in post.ts
const NEAR = 3; // frames either side of the current one that are fetched at once
const KEEP = 12; // decoded frames held at a time (each is some 3 MB): the ones around the scroll position
const DECODING = 3; // frames being decoded at once
// How far each scene's subject reaches from its own centre toward the text in the tall frames, in
// frame heights (the wafer's rim, the chip's lower edge, the array's far end, the foot of the stack).
const TALL_REACH = [0.135, 0.15, 0.25, 0.135];
const GIVE_UP = 15000; // ms without a single frame before the page falls back to its still drawings
// Once the scroll rests between two frames, the picture settles on the nearer one: a half-way blend
// of two camera positions is a double image.
const SETTLE = { after: 140, over: 260, release: 110 }; // ms

type SetName = 'wide' | 'tall';

const enum Load {
  None,
  Asked,
  Ready,
  Failed,
}

interface Frames {
  name: SetName;
  set: LiteSet;
  /** The files as they came, which is all that is kept of most frames. */
  files: (Blob | undefined)[];
  state: Uint8Array;
  loading: number;
  ready: number;
  /** The frames that are decoded, ready to be drawn at once. */
  decoded: Map<number, ImageBitmap>;
  decoding: Set<number>;
}

export interface LiteOptions {
  /** The site's base path, with its trailing slash. */
  base: string;
  /** Asks the page for a frame: something that is on screen has changed. */
  invalidate: () => void;
}

export interface LitePlayer {
  /**
   * Draws the picture for this scroll state if it differs from the one on the canvas. Returns true
   * while it wants to be called again on the next animation frame (the scroll has only just
   * stopped and the picture is still settling).
   */
  frame(state: SceneState, view: FrameView, nowMs: number): boolean;
  resize(width: number, height: number): void;
  /** Where the last scene's text sits (see the renderer's method of the same name). */
  textLayout(layout: TextLayout | null): void;
  dispose(): void;
  /** One line for the `?debug=1` readout. */
  stats(): string;
  /** Resolves once a frame is on the canvas; rejects if the frames cannot be loaded. */
  readonly ready: Promise<void>;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Place of scroll position `p` in the sorted list `at`: index plus fraction toward the next entry. */
export function locate(p: number, at: number[]): number {
  const n = at.length;
  if (n === 0 || p <= at[0]) return 0;
  if (p >= at[n - 1]) return n - 1;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (at[mid] <= p) lo = mid;
    else hi = mid;
  }
  return lo + (p - at[lo]) / (at[hi] - at[lo] || 1);
}

/**
 * Where a frame goes on the screen: it covers the viewport, and the point of the frame where the
 * subject sits lands where the live scene would put the subject on this viewport. Returns the
 * frame's left, top, width and height in viewport pixels.
 */
export function placeFrame(
  frame: { width: number; height: number },
  inFrame: [number, number],
  onScreen: [number, number],
  width: number,
  height: number,
  maxZoom = 1.2,
): [number, number, number, number] {
  const cover = Math.max(width / frame.width, height / frame.height);
  // A viewport of the frame's own shape leaves the frame no room to move up or down, yet a short
  // window moves the subject (out of the way of the text, which keeps its size in pixels): the
  // frame is enlarged a little, as far as it takes for the subject to get there.
  const ty = onScreen[1] * height;
  const iy = clamp(inFrame[1], 0.05, 0.95);
  const reach = Math.max(ty / iy, (height - ty) / (1 - iy)) / frame.height;
  const scale = clamp(reach, cover, cover * maxZoom);
  const w = frame.width * scale;
  const h = frame.height * scale;
  // never short of an edge: the frame has nothing beyond its own
  const x = clamp(onScreen[0] * width - inFrame[0] * w, width - w, 0);
  const y = clamp(onScreen[1] * height - inFrame[1] * h, height - h, 0);
  return [x, y, w, h];
}

/**
 * Puts the lite scene's two canvases into `view`, an element that covers the viewport and cuts off
 * what lies beyond it.
 */
export function createLite(view: HTMLElement, opts: LiteOptions): LitePlayer {
  if (typeof createImageBitmap !== 'function') throw new Error('no ImageBitmap');
  const canvas = document.createElement('canvas');
  canvas.id = 'scene-lite';
  const mask = document.createElement('canvas');
  mask.id = 'scene-lite-shade';
  const context = canvas.getContext('2d', { alpha: false });
  const maskContext = mask.getContext('2d');
  if (!context || !maskContext) throw new Error('no 2D canvas');
  const ctx = context;
  canvas.dataset.frame = '';
  view.append(canvas, mask);

  let width = 1;
  let height = 1;
  let narrow = false;
  let disposed = false;
  let version = 0; // bumped by anything that changes the picture without a scroll
  let layout: TextLayout | null = null;
  let lastPose: Pose | null = null;
  const fitted = blankPose();
  const pose = blankPose();

  const sets: Partial<Record<SetName, Frames>> = {};
  const framesOf = (name: SetName): Frames => {
    const set = LITE[name];
    return (sets[name] ??= {
      name,
      set,
      files: [],
      state: new Uint8Array(set.at.length),
      loading: 0,
      ready: 0,
      decoded: new Map(),
      decoding: new Set(),
    });
  };
  let frames = framesOf('wide');
  let position = 0; // place in the current set's frames: index plus fraction
  let drawn = false;

  let settled!: () => void;
  let failed!: (reason: Error) => void;
  const ready = new Promise<void>((resolve, reject) => {
    settled = resolve;
    failed = reject;
  });
  ready.catch(() => {}); // the page listens too; this one keeps an early failure from going unhandled
  let giveUp = 0; // runs from the first frame that is asked for: a story that is off screen asks for none

  // ---------------------------------------------------------------- loading
  // The files of the frames around the scroll position first, four at a time; then the rest of the
  // story, two at a time and only when the browser has nothing else to do.
  const idle = (fn: () => void) => {
    if ('requestIdleCallback' in window) window.requestIdleCallback(fn, { timeout: 500 });
    else setTimeout(fn, 80);
  };
  let waiting = false;

  const nearestUnasked = (f: Frames): number => {
    const n = f.set.at.length;
    const centre = clamp(Math.round(position), 0, n - 1);
    for (let d = 0; d < n; d++) {
      // the frame ahead before the one behind
      if (centre + d < n && f.state[centre + d] === Load.None) return centre + d;
      if (centre - d >= 0 && f.state[centre - d] === Load.None) return centre - d;
    }
    return -1;
  };

  /** A frame is lost. With nothing to show at all the still drawings take over; later on its neighbour stands in. */
  const lose = (f: Frames, k: number, why: string) => {
    f.state[k] = Load.Failed;
    if (!disposed && !drawn && f.ready === 0 && f.decoded.size === 0) failed(new Error(why));
  };

  const start = (f: Frames, k: number) => {
    f.state[k] = Load.Asked;
    f.loading++;
    fetch(`${opts.base}scene-lite/${f.name}/${String(k).padStart(3, '0')}.webp?v=${LITE.version}`)
      .then((response) => {
        if (!response.ok) throw new Error(String(response.status));
        return response.blob();
      })
      .then(
        (file) => {
          f.loading--;
          f.state[k] = Load.Ready;
          f.files[k] = file;
          f.ready++;
          if (disposed) return;
          // one the picture is waiting for: the next frame has it decoded
          if (f === frames && Math.abs(k - position) <= NEAR + 1) opts.invalidate();
          pump();
        },
        () => {
          f.loading--;
          lose(f, k, 'a frame could not be loaded');
          if (!disposed) pump();
        },
      );
  };

  function pump(): void {
    if (disposed) return;
    const f = frames;
    for (;;) {
      const k = nearestUnasked(f);
      if (k < 0) return;
      if (Math.abs(k - position) <= NEAR) {
        if (f.loading >= 4) return;
        start(f, k);
        continue;
      }
      if (f.loading >= 2 || waiting) return;
      waiting = true;
      idle(() => {
        waiting = false;
        if (disposed) return;
        const next = nearestUnasked(frames);
        if (next >= 0 && frames.loading < 2) start(frames, next);
        pump();
      });
      return;
    }
  }

  // ---------------------------------------------------------------- decoding
  // Away from the main thread, and only for the frames around the scroll position: the picture never
  // waits for one, it shows the nearest frame that is decoded until the right one is.
  const release = (f: Frames) => {
    for (const bitmap of f.decoded.values()) bitmap.close();
    f.decoded.clear();
  };

  const trim = (f: Frames) => {
    while (f.decoded.size > KEEP) {
      let far = -1;
      let distance = -1;
      for (const k of f.decoded.keys()) {
        const d = Math.abs(k - position);
        if (d > distance) {
          distance = d;
          far = k;
        }
      }
      f.decoded.get(far)?.close();
      f.decoded.delete(far);
    }
  };

  const want = (f: Frames, k: number) => {
    if (k < 0 || k >= f.set.at.length || f.state[k] !== Load.Ready) return;
    if (f.decoded.has(k) || f.decoding.has(k) || f.decoding.size >= DECODING) return;
    f.decoding.add(k);
    createImageBitmap(f.files[k] as Blob).then(
      (bitmap) => {
        f.decoding.delete(k);
        if (disposed || f !== frames) {
          bitmap.close();
          return;
        }
        f.decoded.set(k, bitmap);
        trim(f);
        opts.invalidate();
      },
      () => {
        f.decoding.delete(k);
        f.ready--;
        f.files[k] = undefined;
        lose(f, k, 'a frame could not be decoded');
        if (!disposed) opts.invalidate();
      },
    );
  };

  /** The decoded frame nearest to `index`, or -1. */
  const nearestDecoded = (f: Frames, index: number): number => {
    let near = -1;
    let distance = Infinity;
    for (const k of f.decoded.keys()) {
      const d = Math.abs(k - index);
      if (d < distance) {
        distance = d;
        near = k;
      }
    }
    return near;
  };

  // ---------------------------------------------------------------- drawing
  /**
   * The shade behind the text, as the renderer's grade pass draws it (post.ts): each box (centre and
   * half size as fractions of the viewport, y down, then its strength) dims the picture, fading out
   * over FEATHER beyond its edges, and where two overlap the stronger one counts. It is worked out
   * on a small canvas that the page stretches over the viewport, which is as smooth as the shade
   * itself.
   */
  let maskData: ImageData | null = null;
  const boxes: number[] = [];
  let shaded = '';
  function shade(): void {
    if (!maskContext || !maskData) return;
    const key = boxes.map((v) => v.toFixed(4)).join(' ');
    if (key === shaded) return;
    shaded = key;
    const { width: mw, height: mh, data } = maskData;
    const aspect = width / height;
    for (let j = 0; j < mh; j++) {
      const v = (j + 0.5) / mh;
      for (let i = 0; i < mw; i++) {
        const u = (i + 0.5) / mw;
        let alpha = 0;
        for (let b = 0; b < boxes.length; b += 5) {
          // distance outside the box, in viewport heights
          const qx = Math.max(Math.abs(u - boxes[b]) - boxes[b + 2], 0) * aspect;
          const qy = Math.max(Math.abs(v - boxes[b + 1]) - boxes[b + 3], 0);
          const t = clamp(Math.hypot(qx, qy) / FEATHER, 0, 1);
          alpha = Math.max(alpha, boxes[b + 4] * (1 - t * t * (3 - 2 * t)));
        }
        data[(j * mw + i) * 4 + 3] = Math.round(alpha * 255);
      }
    }
    maskContext.putImageData(maskData, 0, 0);
  }

  let lastP = Number.NaN;
  let heading = 1; // which way the scroll last went
  let movedAt = -1e9;
  let lastNow = 0;
  let settle = 1; // 0 while the scroll moves, 1 once the picture has settled on one frame
  let shown = '';
  let placed = '';
  const inFrame: [number, number] = [0.5, 0.5];
  const onScreen: [number, number] = [0.5, 0.5];

  function frame(state: SceneState, view: FrameView, nowMs: number): boolean {
    if (disposed) return false;
    if (!drawn && !giveUp) {
      giveUp = window.setTimeout(() => {
        if (!drawn) failed(new Error('the frames did not arrive'));
      }, GIVE_UP);
    }
    const poses = narrow ? NARROW : WIDE;
    const last = poses.length - 1;
    const at = frames.set.at;
    const p = view.scroll === null ? (Number.isNaN(lastP) ? 0 : lastP) : clamp(view.scroll, 0, last + 1);
    if (p !== lastP) {
      if (!Number.isNaN(lastP)) heading = p > lastP ? 1 : -1;
      lastP = p;
      movedAt = nowMs;
    }
    const dt = clamp(nowMs - lastNow, 0, 100);
    lastNow = nowMs;
    const resting = nowMs - movedAt > SETTLE.after;
    settle = clamp(settle + (resting ? dt / SETTLE.over : -dt / SETTLE.release), 0, 1);
    const again = !resting || settle < 1;

    const was = Math.round(position);
    position = locate(p, at);
    if (Math.round(position) !== was || frames.ready === 0) pump();

    // the two frames either side of the position, and how far toward the second
    let a = Math.min(at.length - 1, Math.floor(position));
    let b = -1;
    let mix = position - a;
    // decoded before they are needed: these two, then the ones the scroll is heading for
    want(frames, a);
    want(frames, a + 1);
    for (let d = 1; d <= 3; d++) want(frames, heading > 0 ? a + 1 + d : a - d);
    want(frames, heading > 0 ? a - 1 : a + 2);

    const s = settle * settle * (3 - 2 * settle);
    mix += (Math.round(mix) - mix) * s;
    if (mix > 0.996) {
      a = Math.min(at.length - 1, a + 1);
      mix = 0;
    } else if (mix >= 0.004) {
      b = a + 1;
    } else {
      mix = 0;
    }
    if (!frames.decoded.has(a) || (b >= 0 && !frames.decoded.has(b))) {
      // not here yet: the nearest frame that is stands in
      a = nearestDecoded(frames, position);
      b = -1;
      mix = 0;
      if (a < 0) return again;
    }

    // Where the scene's own camera work puts the subject, on this screen and in the frames.
    const from = clamp(Math.round(state.from) || 0, 0, last);
    const to = clamp(Math.round(state.to) || 0, 0, last);
    const progress = from + (from === to ? 0 : ease(clamp(state.t, 0, 1)));
    const f = Math.min(last - 1, Math.floor(progress));
    const e = clamp(progress - f, 0, 1);
    mixPose(poses[f], (f + 1 === last && lastPose) || poses[f + 1], e, pose);
    const short = shortness(narrow, height);
    onScreen[0] = 0.5 + pose.ox;
    onScreen[1] = 0.5 + pose.oy + pose.tight * short;
    const set = frames.set;
    if (narrow) {
      // A narrow screen squarer than the frames shows them enlarged, the subject with them, where
      // the live scene keeps the subject's size. It sits above or below the text there, so it is
      // moved away from the text by what it has grown on that side.
      const live =
        (height / set.height) *
        (distanceScale(true, set.width / set.height) / distanceScale(true, width / height)) *
        (lerp(poses[f].dist, poses[f + 1].dist, e) / pose.dist);
      const grown = Math.max(0, Math.max(width / set.width, height / set.height) - live) * set.height * lerp(TALL_REACH[f], TALL_REACH[f + 1], e);
      onScreen[1] += (clamp((onScreen[1] - 0.5) / 0.2, -1, 1) * grown) / height;
    }
    const stack = set.stack;
    const next = f + 1 === last;
    inFrame[0] = lerp(0.5 + poses[f].ox, next ? stack[0] : 0.5 + poses[f + 1].ox, e);
    inFrame[1] = lerp(0.5 + poses[f].oy, next ? stack[1] : 0.5 + poses[f + 1].oy, e);
    const [x, y, w] = placeFrame(set, inFrame, onScreen, width, height);
    const place = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(${(w / set.width).toFixed(5)})`;
    if (place !== placed) {
      placed = place;
      canvas.style.transform = place;
    }

    const key = `${frames.name}|${a}|${b}|${mix.toFixed(3)}|${version}`;
    if (key !== shown) {
      shown = key;
      const first = frames.decoded.get(a) as ImageBitmap;
      if (canvas.width !== first.width || canvas.height !== first.height) {
        // the frames' own size: they are drawn as they are
        canvas.width = first.width;
        canvas.height = first.height;
      }
      ctx.globalAlpha = 1;
      ctx.drawImage(first, 0, 0);
      if (b >= 0) {
        ctx.globalAlpha = mix;
        ctx.drawImage(frames.decoded.get(b) as ImageBitmap, 0, 0);
        ctx.globalAlpha = 1;
      }
      canvas.dataset.frame = b >= 0 ? `${a}+${b}` : String(a);
    }

    boxes.length = 0;
    if (pose.scrim[4] > 0.004) boxes.push(pose.scrim[0], pose.scrim[1], pose.scrim[2], pose.scrim[3] * (1 + short), pose.scrim[4]);
    const band = view.band && view.band.opacity > 0.01 ? view.band : null;
    if (band) {
      // text that is still travelling to its place (see the renderer)
      const q = (band.scene >= last && lastPose) || poses[clamp(band.scene, 0, last)];
      boxes.push(q.scrim[0], band.y + q.scrim[1] - 0.5, q.scrim[2], q.scrim[3] * (1 + short), Math.min(1, band.opacity) * Math.max(0.65, q.scrim[4]));
    }
    shade();

    if (!drawn) {
      drawn = true;
      window.clearTimeout(giveUp);
      settled();
    }
    return again;
  }

  function fit(): void {
    lastPose = layout ? fitStackPose(layout, width, height, fitted) : null;
    version++;
  }

  return {
    frame,
    resize(w: number, h: number) {
      width = Math.max(1, Math.round(w));
      height = Math.max(1, Math.round(h));
      narrow = width <= NARROW_WIDTH;
      const before = frames;
      frames = framesOf(narrow ? 'tall' : 'wide');
      if (frames !== before) release(before);
      // laid out at the size the frames were taken at; the transform fits it to this viewport
      canvas.style.width = `${frames.set.width}px`;
      canvas.style.height = `${frames.set.height}px`;
      canvas.dataset.set = frames.name;
      // the shade's canvas: about a tenth of a feather per pixel
      mask.width = narrow ? 56 : 112;
      mask.height = clamp(Math.round((mask.width * height) / width), 8, 160);
      maskData = maskContext.createImageData(mask.width, mask.height);
      shaded = '';
      shown = '';
      fit();
      // before the first frame the scroll position is not known yet: that frame starts the loading
      if (!Number.isNaN(lastP)) pump();
    },
    textLayout(next: TextLayout | null) {
      layout = next;
      fit();
    },
    dispose() {
      disposed = true;
      window.clearTimeout(giveUp);
      for (const f of Object.values(sets)) {
        release(f);
        f.files.length = 0;
      }
      canvas.remove();
      mask.remove();
    },
    stats() {
      return `frames ${frames.name}  showing ${canvas.dataset.frame || 'none'} of ${frames.set.at.length}  loaded ${frames.ready}  decoded ${frames.decoded.size}`;
    },
    ready,
  };
}
