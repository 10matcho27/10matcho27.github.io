// Small flat-shaded mesh builder: chamfered boxes and ribbons merged into one geometry per material.
import * as THREE from 'three';

type V3 = [number, number, number];

export interface BoxOptions {
  /** Width of the 45° chamfer around the top edge. */
  chamfer?: number;
  /** Builder that receives the top face (defaults to this one). */
  top?: Builder | null;
  /** World units per texture repeat on the top face; 0 maps the face to 0..1. */
  uvUnit?: number;
  /** Vertex shade at the foot of the side walls (1 = none), a cheap ambient occlusion. */
  footShade?: number;
  /** Extra per-vertex value stored in `aux` (for example a route or block id). */
  aux?: number;
}

export class Builder {
  private pos: number[] = [];
  private nor: number[] = [];
  private uv: number[] = [];
  private col: number[] = [];
  private aux: number[] = [];
  private idx: number[] = [];

  get vertexCount(): number {
    return this.pos.length / 3;
  }

  /** Quad a-b-c-d, counter-clockwise seen from its front; the normal comes from the winding. */
  quad(a: V3, b: V3, c: V3, d: V3, uvs?: [number, number][], shades?: number[], aux = 0): void {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = d[0] - a[0];
    const vy = d[1] - a[1];
    const vz = d[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    const base = this.vertexCount;
    const verts = [a, b, c, d];
    for (let i = 0; i < 4; i++) {
      this.pos.push(verts[i][0], verts[i][1], verts[i][2]);
      this.nor.push(nx, ny, nz);
      const t = uvs ? uvs[i] : [0, 0];
      this.uv.push(t[0], t[1]);
      const s = shades ? shades[i] : 1;
      this.col.push(s, s, s);
      this.aux.push(aux);
    }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** Box standing on y0 with footprint [x0, x1] × [z0, z1]; no bottom face. */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, opt: BoxOptions = {}): void {
    const c = Math.min(opt.chamfer ?? 0, (x1 - x0) / 2.01, (z1 - z0) / 2.01, y1 - y0);
    const top = opt.top === undefined || opt.top === null ? this : opt.top;
    const f = opt.footShade ?? 1;
    const aux = opt.aux ?? 0;
    const ys = y1 - c;
    const unit = opt.uvUnit ?? 0;
    const tu = (x: number) => (unit > 0 ? (x - x0) / unit : (x - x0) / (x1 - x0));
    const tv = (z: number) => (unit > 0 ? (z - z0) / unit : 1 - (z - z0) / (z1 - z0));
    top.quad(
      [x0 + c, y1, z1 - c],
      [x1 - c, y1, z1 - c],
      [x1 - c, y1, z0 + c],
      [x0 + c, y1, z0 + c],
      [
        [tu(x0 + c), tv(z1 - c)],
        [tu(x1 - c), tv(z1 - c)],
        [tu(x1 - c), tv(z0 + c)],
        [tu(x0 + c), tv(z0 + c)],
      ],
      undefined,
      aux,
    );
    const wall = [f, f, 1, 1];
    const lenX = x1 - x0;
    const lenZ = z1 - z0;
    const h = ys - y0;
    const wuv = (len: number): [number, number][] => [
      [0, 0],
      [len, 0],
      [len, h],
      [0, h],
    ];
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, ys, z1], [x0, ys, z1], wuv(lenX), wall, aux);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, ys, z0], [x1, ys, z0], wuv(lenX), wall, aux);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, ys, z0], [x1, ys, z1], wuv(lenZ), wall, aux);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, ys, z1], [x0, ys, z0], wuv(lenZ), wall, aux);
    if (c > 0) {
      this.quad([x0, ys, z1], [x1, ys, z1], [x1 - c, y1, z1 - c], [x0 + c, y1, z1 - c], undefined, undefined, aux);
      this.quad([x1, ys, z0], [x0, ys, z0], [x0 + c, y1, z0 + c], [x1 - c, y1, z0 + c], undefined, undefined, aux);
      this.quad([x1, ys, z1], [x1, ys, z0], [x1 - c, y1, z0 + c], [x1 - c, y1, z1 - c], undefined, undefined, aux);
      this.quad([x0, ys, z0], [x0, ys, z1], [x0 + c, y1, z1 - c], [x0 + c, y1, z0 + c], undefined, undefined, aux);
    }
  }

  /** Horizontal quad facing up at height y. */
  plate(x0: number, x1: number, z0: number, z1: number, y: number, uvRect?: [number, number, number, number]): void {
    const r = uvRect ?? [0, 0, 1, 1];
    this.quad(
      [x0, y, z1],
      [x1, y, z1],
      [x1, y, z0],
      [x0, y, z0],
      [
        [r[0], r[1]],
        [r[2], r[1]],
        [r[2], r[3]],
        [r[0], r[3]],
      ],
    );
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aux', new THREE.Float32BufferAttribute(this.aux, 1));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

/** Unit box (1 × 1 × 1, centred, standing from y = 0 to 1) with a chamfered top, for instancing. */
export function unitBox(chamfer = 0): THREE.BufferGeometry {
  const b = new Builder();
  b.box(-0.5, 0.5, 0, 1, -0.5, 0.5, { chamfer });
  // close the bottom so wires seen from below are solid
  b.quad([-0.5, 0, -0.5], [0.5, 0, -0.5], [0.5, 0, 0.5], [-0.5, 0, 0.5]);
  const g = b.build();
  g.deleteAttribute('color');
  g.deleteAttribute('aux');
  return g;
}

/**
 * The three faces of a unit box a camera on the +x, +z side above can see (top, front, right):
 * half the triangles, for arrays of small parts in the cheapest tier.
 */
export function unitBoxVisible(): THREE.BufferGeometry {
  const b = new Builder();
  b.quad([-0.5, 1, 0.5], [0.5, 1, 0.5], [0.5, 1, -0.5], [-0.5, 1, -0.5]);
  b.quad([-0.5, 0, 0.5], [0.5, 0, 0.5], [0.5, 1, 0.5], [-0.5, 1, 0.5]);
  b.quad([0.5, 0, 0.5], [0.5, 0, -0.5], [0.5, 1, -0.5], [0.5, 1, 0.5]);
  const g = b.build();
  g.deleteAttribute('color');
  g.deleteAttribute('aux');
  return g;
}

/** Writes an axis-aligned box transform (centre x/z, base y, size) into instance i. */
export function setInstanceBox(
  mesh: THREE.InstancedMesh,
  i: number,
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
): void {
  const m = mesh.instanceMatrix.array as Float32Array;
  const o = i * 16;
  m[o] = sx;
  m[o + 1] = 0;
  m[o + 2] = 0;
  m[o + 3] = 0;
  m[o + 4] = 0;
  m[o + 5] = sy;
  m[o + 6] = 0;
  m[o + 7] = 0;
  m[o + 8] = 0;
  m[o + 9] = 0;
  m[o + 10] = sz;
  m[o + 11] = 0;
  m[o + 12] = x;
  m[o + 13] = y;
  m[o + 14] = z;
  m[o + 15] = 1;
}
