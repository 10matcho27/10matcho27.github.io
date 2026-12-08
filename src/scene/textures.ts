// Procedural canvas textures. Everything is drawn from the shared floorplan in layout.ts.
import * as THREE from 'three';
import { CHIP_HALF, DIE_PITCH, DIE_SIZE, HERO_DIE, MACROS, ROUTES, hash, type Rect, type RegionKind } from './layout';

type Ctx = CanvasRenderingContext2D;

function canvas(size: number): { el: HTMLCanvasElement; ctx: Ctx } {
  const el = document.createElement('canvas');
  el.width = size;
  el.height = size;
  const ctx = el.getContext('2d');
  if (!ctx) throw new Error('2d canvas unavailable');
  return { el, ctx };
}

function grey(v: number): string {
  const n = Math.round(Math.min(1, Math.max(0, v)) * 255);
  return `rgb(${n},${n},${n})`;
}

function rgb(r: number, g: number, b: number): string {
  const c = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
  return `rgb(${c(r)},${c(g)},${c(b)})`;
}

function finish(tex: THREE.CanvasTexture, srgb: boolean, anisotropy: number, repeat = false): THREE.CanvasTexture {
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.needsUpdate = true;
  // Once the pixels are on the GPU the canvas is dead weight (16 MB for a 2048 px one). Nothing
  // uploads it again: a lost context ends the scene instead of restoring it.
  tex.onUpdate = () => {
    const source = tex.image as HTMLCanvasElement;
    source.width = 0;
    source.height = 0;
    tex.onUpdate = null;
  };
  return tex;
}

export interface WaferTextures {
  albedo: THREE.CanvasTexture;
  /** R: bump height, G: roughness, B: metalness. */
  surface: THREE.CanvasTexture;
  /** R: iridescence strength, G: film thickness. */
  film: THREE.CanvasTexture;
}

interface KindLook {
  albedo: [number, number, number];
  rough: number;
  height: number;
  film: number;
  sheen: number;
}

/** What shows of a macro at the size of a die on the wafer: its arrays, the circuits around them, its outline. */
const WAFER_LOOK = {
  array: { albedo: [0.51, 0.55, 0.63], rough: 0.28, height: 0.72, film: 0.78, sheen: 0.46 },
  periphery: { albedo: [0.4, 0.44, 0.52], rough: 0.4, height: 0.66, film: 0.46, sheen: 0.38 },
  body: { albedo: [0.3, 0.33, 0.39], rough: 0.3, height: 0.62, film: 0.22, sheen: 0.32 },
} satisfies Record<string, KindLook>;

/** The die's floorplan reduced to what a wafer map shows, largest parts first. */
function waferParts(): { r: Rect; look: KindLook }[] {
  const parts: { r: Rect; look: KindLook }[] = [];
  for (const m of MACROS) {
    parts.push({ r: m.outline, look: WAFER_LOOK.body });
    const below = m.regions.filter((r) => r.kind === 'control')[0];
    parts.push({ r: { x0: m.outline.x0, x1: m.outline.x1, z0: below.z0, z1: m.outline.z1 }, look: WAFER_LOOK.periphery });
    parts.push({ r: m.spine, look: WAFER_LOOK.periphery });
    for (const b of m.banks) parts.push({ r: b, look: WAFER_LOOK.array });
  }
  return parts;
}

/**
 * Top face of the wafer, seen from above with canvas y = world z: every die is a miniature of the
 * floorplan the next scene shows, with a little variation from die to die.
 */
export function waferTextures(size: number, anisotropy: number): WaferTextures {
  const A = canvas(size);
  // Only the colours are ever looked at closely: the other two maps stop at 2048 px, drawn in the
  // same coordinates (a 4096 px map is 90 MB on the GPU with its mipmaps).
  const lesser = Math.min(size, 2048);
  const S = canvas(lesser);
  const F = canvas(lesser);
  for (const c of [S.ctx, F.ctx]) c.scale(lesser / size, lesser / size);
  const half = size / 2;
  const px = (v: number) => half + v * half;

  // bare silicon outside the dies
  A.ctx.fillStyle = rgb(0.4, 0.42, 0.47);
  A.ctx.fillRect(0, 0, size, size);
  S.ctx.fillStyle = rgb(0.5, 0.16, 1);
  S.ctx.fillRect(0, 0, size, size);
  F.ctx.fillStyle = rgb(0.55, 0.3, 0);
  F.ctx.fillRect(0, 0, size, size);

  for (const c of [A.ctx, S.ctx, F.ctx]) {
    c.save();
    c.beginPath();
    c.arc(half, half, 0.972 * half, 0, Math.PI * 2);
    c.clip();
  }

  const n = Math.ceil(1 / DIE_PITCH) + 1;
  const dieHalf = (DIE_SIZE / 2) * half;
  const parts = waferParts();
  for (let j = -n; j <= n; j++) {
    for (let i = -n; i <= n; i++) {
      const cx = i * DIE_PITCH;
      const cz = j * DIE_PITCH;
      if (Math.hypot(Math.abs(cx) - DIE_SIZE / 2, Math.abs(cz) - DIE_SIZE / 2) > 1.02) continue;
      const v = hash(i, j) - 0.5; // per-die variation
      const v2 = hash(j, i, 3) - 0.5;
      const x = px(cx) - dieHalf;
      const y = px(cz) - dieHalf;
      const d = dieHalf * 2;
      A.ctx.fillStyle = rgb(0.2 + v * 0.03, 0.215 + v * 0.03, 0.25 + v * 0.03);
      A.ctx.fillRect(x, y, d, d);
      S.ctx.fillStyle = rgb(0.5, 0.36 + v2 * 0.08, 1);
      S.ctx.fillRect(x, y, d, d);
      F.ctx.fillStyle = rgb(0.3, 0.5 + v * 0.16, 0);
      F.ctx.fillRect(x, y, d, d);
      const hero = i === HERO_DIE.i && j === HERO_DIE.j;
      for (const { r: b, look } of parts) {
        const bx = px(cx) + (b.x0 / CHIP_HALF) * dieHalf;
        const by = px(cz) + (b.z0 / CHIP_HALF) * dieHalf;
        const bw = ((b.x1 - b.x0) / CHIP_HALF) * dieHalf;
        const bh = ((b.z1 - b.z0) / CHIP_HALF) * dieHalf;
        const k = 1 + v * 0.12 + (hero ? 0.05 : 0);
        A.ctx.fillStyle = rgb(look.albedo[0] * k, look.albedo[1] * k, look.albedo[2] * k);
        A.ctx.fillRect(bx, by, bw, bh);
        S.ctx.fillStyle = rgb(look.height, look.rough + v2 * 0.1, 1);
        S.ctx.fillRect(bx, by, bw, bh);
        F.ctx.fillStyle = rgb(look.sheen, look.film + v * 0.18 + v2 * 0.06, 0);
        F.ctx.fillRect(bx, by, bw, bh);
      }
    }
  }

  // film thickness drifts from the centre to the edge, as deposition does
  const radial = F.ctx.createRadialGradient(half, half, 0, half, half, half);
  radial.addColorStop(0, 'rgba(0,0,0,0)');
  radial.addColorStop(0.6, 'rgba(0,40,0,0.5)');
  radial.addColorStop(1, 'rgba(0,110,0,1)');
  F.ctx.globalCompositeOperation = 'lighter';
  F.ctx.fillStyle = radial;
  F.ctx.fillRect(0, 0, size, size);
  F.ctx.globalCompositeOperation = 'source-over';

  for (const c of [A.ctx, S.ctx, F.ctx]) c.restore();

  return {
    albedo: finish(new THREE.CanvasTexture(A.el), true, anisotropy),
    surface: finish(new THREE.CanvasTexture(S.el), false, anisotropy),
    film: finish(new THREE.CanvasTexture(F.el), false, anisotropy),
  };
}

function rectPx(b: Rect, size: number, grow: number): [number, number, number, number] {
  const s = size / (2 * CHIP_HALF);
  return [
    (b.x0 + CHIP_HALF) * s - grow,
    (b.z0 + CHIP_HALF) * s - grow,
    (b.x1 - b.x0) * s + grow * 2,
    (b.z1 - b.z0) * s + grow * 2,
  ];
}

export interface ChipTextures {
  /** Substrate albedo with soft contact shadows under the blocks. */
  albedo: THREE.CanvasTexture;
  /** Faint static routing drawn in white, used as the emissive mask. */
  routes: THREE.CanvasTexture;
}

/** Top of the die substrate, canvas y = world z. */
export function chipTextures(size: number, anisotropy: number): ChipTextures {
  const A = canvas(size);
  const E = canvas(size);
  const s = size / (2 * CHIP_HALF);
  const px = (v: number) => (v + CHIP_HALF) * s;

  A.ctx.fillStyle = rgb(0.105, 0.115, 0.135);
  A.ctx.fillRect(0, 0, size, size);

  // routing grid: a fine weave of tracks on the bare substrate
  A.ctx.lineWidth = 1;
  for (let i = 0; i < size; i += 6) {
    const a = 0.03 + 0.05 * hash(i, 1);
    A.ctx.strokeStyle = `rgba(190,205,230,${a.toFixed(3)})`;
    A.ctx.beginPath();
    if ((i / 6) % 2 === 0) {
      A.ctx.moveTo(0, i + 0.5);
      A.ctx.lineTo(size, i + 0.5);
    } else {
      A.ctx.moveTo(i + 0.5, 0);
      A.ctx.lineTo(i + 0.5, size);
    }
    A.ctx.stroke();
  }

  // seal ring
  A.ctx.strokeStyle = 'rgba(200,210,230,0.28)';
  A.ctx.lineWidth = Math.max(1, size / 340);
  const ring = px(-0.835);
  A.ctx.strokeRect(ring, ring, size - ring * 2, size - ring * 2);

  // contact shadows under each macro: they are low, so the shadow is close
  A.ctx.save();
  A.ctx.shadowColor = 'rgba(0,0,0,0.9)';
  A.ctx.shadowBlur = size / 90;
  A.ctx.fillStyle = 'rgba(0,0,0,0.85)';
  for (const m of MACROS) {
    const [x, y, w, h] = rectPx(m.outline, size, size / 500);
    A.ctx.fillRect(x, y, w, h);
  }
  A.ctx.restore();

  // emissive mask: the signal routes, dim, plus pad stubs
  E.ctx.fillStyle = '#000';
  E.ctx.fillRect(0, 0, size, size);
  E.ctx.lineCap = 'square';
  E.ctx.lineJoin = 'miter';
  const gap = 0.012 * s;
  for (const r of ROUTES) {
    for (let lane = 0; lane < r.lanes; lane++) {
      const o = (lane - (r.lanes - 1) / 2) * gap;
      E.ctx.strokeStyle = grey(0.55);
      E.ctx.lineWidth = Math.max(1, size / 680);
      E.ctx.beginPath();
      r.points.forEach(([x, z], k) => {
        const X = px(x) + o;
        const Y = px(z) + (r.flip ? -o : o);
        if (k === 0) E.ctx.moveTo(X, Y);
        else E.ctx.lineTo(X, Y);
      });
      E.ctx.stroke();
    }
  }
  // fine stubs from the pad ring inward
  E.ctx.strokeStyle = grey(0.3);
  E.ctx.lineWidth = Math.max(1, size / 1024);
  for (let k = -7; k <= 7; k++) {
    const t = px(k * 0.105);
    for (const [x0, y0, x1, y1] of [
      [t, px(-0.84), t, px(-0.785)],
      [t, px(0.84), t, px(0.785)],
      [px(-0.84), t, px(-0.785), t],
      [px(0.84), t, px(0.785), t],
    ]) {
      E.ctx.beginPath();
      E.ctx.moveTo(x0, y0);
      E.ctx.lineTo(x1, y1);
      E.ctx.stroke();
    }
  }

  return {
    albedo: finish(new THREE.CanvasTexture(A.el), true, anisotropy),
    routes: finish(new THREE.CanvasTexture(E.el), false, anisotropy),
  };
}

/** The region kinds that have a tile of their own (edge cells and the tracking column wear the array's). */
export type TileKind = Exclude<RegionKind, 'edge' | 'tracking'>;

/**
 * Tileable top-face pattern of one part of a memory macro, drawn with the array side up. RGB is the
 * albedo, and the same texture is the roughness map (green), so brighter metal is also rougher.
 * What one repeat covers is the builder's business: two cells of the array, one row of the
 * decoder, one sense amplifier's worth of columns in the column strip.
 */
export function regionTexture(kind: TileKind, anisotropy: number, pixels = 256): THREE.CanvasTexture {
  // drawn in units of a 256 px tile, whatever its real size
  const size = 256;
  const { el, ctx } = canvas(pixels);
  ctx.scale(pixels / size, pixels / size);
  const fill = (v: number, x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = grey(v);
    ctx.fillRect(x, y, w, h);
  };
  fill(0.25, 0, 0, size, size);
  switch (kind) {
    case 'array': {
      // two columns by two rows. Bit lines run down the tile: a pair to each cell with the supply
      // between them and ground shared with the next cell; one word line crosses each row.
      fill(0.29, 0, 0, size, size);
      for (let c = 0; c < 2; c++) {
        const x = c * 128;
        fill(0.66, x + 22, 0, 12, size); // bit line
        fill(0.66, x + 94, 0, 12, size); // its complement
        fill(0.46, x + 59, 0, 10, size); // supply
        fill(0.5, x - 5, 0, 10, size); // ground, shared
      }
      fill(0.5, 251, 0, 5, size);
      for (let r = 0; r < 2; r++) {
        const y = r * 128;
        ctx.fillStyle = 'rgba(215,222,235,0.42)';
        ctx.fillRect(0, y + 58, size, 12); // word line, a level above
        fill(0.16, 0, y - 2, size, 4); // cell boundary
      }
      fill(0.16, 0, 254, size, 2);
      break;
    }
    case 'strap': {
      // a row of well taps under a supply strap, two columns wide
      fill(0.62, 0, 0, size, size);
      fill(0.2, 0, 0, size, 26);
      fill(0.2, 0, 230, size, 26);
      for (const x of [34, 162]) fill(0.24, x, 92, 60, 72);
      break;
    }
    case 'decoder': {
      // two rows: a gate and a buffer to each, address lines running through
      for (let r = 0; r < 2; r++) {
        const y = r * 128;
        fill(0.4, 44, y + 16, 72, 96);
        fill(0.3, 52, y + 44, 56, 12);
        fill(0.3, 52, y + 72, 56, 12);
        fill(0.48, 136, y + 22, 84, 36);
        fill(0.44, 136, y + 70, 84, 36);
        fill(0.14, 0, y - 2, size, 4);
      }
      for (const x of [8, 20, 32, 232, 244]) fill(0.6, x, 0, 5, size);
      break;
    }
    case 'wldriver': {
      // two rows: wide fingers of the last driver stage, their metal running out toward the array
      for (let r = 0; r < 2; r++) {
        const y = r * 128;
        fill(0.58, 28, y + 16, 228, 38);
        fill(0.52, 28, y + 74, 228, 38);
        fill(0.36, 10, y + 16, 12, 96);
        fill(0.14, 0, y - 2, size, 4);
      }
      break;
    }
    case 'shift': {
      // level shifters: a small cell to each column
      for (let c = 0; c < 4; c++) fill(0.46, c * 64 + 12, 56, 40, 144);
      fill(0.14, 0, 0, size, 20);
      break;
    }
    case 'mux': {
      // four columns come down through their pass gates and join toward one sense amplifier
      for (let c = 0; c < 4; c++) {
        const x = c * 64 + 26;
        fill(0.6, x, 0, 12, 170);
        fill(0.4, x - 10, 56, 32, 60);
      }
      fill(0.6, 26, 168, 204, 12);
      fill(0.6, 122, 168, 12, 88);
      break;
    }
    case 'sense': {
      // a cross-coupled pair either side of the middle, and the footer that fires it
      fill(0.5, 34, 44, 78, 130);
      fill(0.5, 144, 44, 78, 130);
      fill(0.32, 46, 78, 54, 16);
      fill(0.32, 156, 78, 54, 16);
      fill(0.32, 46, 124, 54, 16);
      fill(0.32, 156, 124, 54, 16);
      fill(0.62, 122, 0, 12, 200);
      fill(0.42, 86, 198, 84, 34);
      fill(0.13, 0, 0, 6, size);
      fill(0.13, 250, 0, 6, size);
      fill(0.13, 0, 0, size, 10);
      break;
    }
    case 'write': {
      // write drivers: two pairs of wide fingers
      for (const x of [30, 78, 146, 194]) fill(0.5, x, 30, 32, 196);
      fill(0.6, 122, 0, 12, size);
      fill(0.13, 0, 0, size, 10);
      break;
    }
    case 'io': {
      // a latch in, a latch out
      fill(0.42, 36, 26, 184, 88);
      fill(0.42, 36, 142, 184, 88);
      fill(0.56, 52, 58, 152, 14);
      fill(0.56, 52, 174, 152, 14);
      fill(0.13, 0, 0, size, 10);
      fill(0.13, 0, 0, 6, size);
      fill(0.13, 250, 0, 6, size);
      break;
    }
    case 'control': {
      // rows of standard cells, as random as synthesis leaves them
      for (let y = 0; y < size; y += 16) {
        let x = 0;
        let k = 0;
        while (x < size) {
          const w = 10 + Math.floor(hash(y, k, 5) * 34);
          fill(0.3 + 0.28 * hash(k, y, 9), x, y + 2, Math.min(w - 2, size - x), 12);
          x += w;
          k++;
        }
      }
      break;
    }
    default: {
      // pins: data in and data out for each sense amplifier
      fill(0.2, 0, 0, size, size);
      fill(0.78, 50, 60, 56, 136);
      fill(0.78, 150, 60, 56, 136);
      break;
    }
  }
  return finish(new THREE.CanvasTexture(el), false, anisotropy, true);
}

/** Ground texture under the cell array: one cell per repeat, diffusion stripes and isolation. */
export function cellFloorTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 128;
  const { el, ctx } = canvas(size);
  ctx.fillStyle = grey(0.2);
  ctx.fillRect(0, 0, size, size);
  // active stripes under the fins
  for (const f of [0.12, 0.38, 0.62, 0.88]) {
    ctx.fillStyle = grey(0.36);
    ctx.fillRect(Math.round(f * size) - 7, 0, 14, size);
  }
  ctx.fillStyle = grey(0.12);
  ctx.fillRect(0, 0, size, 3);
  ctx.fillRect(0, 0, 2, size);
  return finish(new THREE.CanvasTexture(el), false, anisotropy, true);
}

/** Brushed metal: fine streaks along u. RGB is the albedo; green doubles as roughness. */
export function brushedTexture(anisotropy: number): THREE.CanvasTexture {
  const w = 256;
  const h = 64;
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  const ctx = el.getContext('2d');
  if (!ctx) throw new Error('2d canvas unavailable');
  ctx.fillStyle = grey(0.78);
  ctx.fillRect(0, 0, w, h);
  for (let k = 0; k < 420; k++) {
    const y = Math.floor(hash(k, 61) * h);
    const x = Math.floor(hash(k, 62) * w);
    const len = 30 + Math.floor(hash(k, 63) * 220);
    const v = 0.55 + 0.45 * hash(k, 64);
    ctx.fillStyle = `rgba(${Math.round(v * 255)},${Math.round(v * 255)},${Math.round(v * 255)},0.5)`;
    ctx.fillRect(x, y, len, 1);
    if (x + len > w) ctx.fillRect(0, y, x + len - w, 1);
  }
  return finish(new THREE.CanvasTexture(el), false, anisotropy, true);
}
