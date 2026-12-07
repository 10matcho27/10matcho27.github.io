// The four solid subjects: wafer, die, cell array and metal stack, plus the dust around them.
// Each is built in its own units around its own origin; stage.ts nests and places them.
import * as THREE from 'three';
import { Builder, setInstanceBox, unitBox, unitBoxVisible } from './builder';
import { patchStudio, type StudioUniforms } from './env';
import { dustMaterial, patchGlow, ribbonMaterial, type GlowUniforms } from './glow';
import * as L from './layout';
import { brushedTexture, cellFloorTexture, chipTextures, patternTexture, waferTextures } from './textures';

/** Geometry and material budget, fixed when the renderer is created. */
export interface Detail {
  /** Clearcoat and thin-film iridescence (MeshPhysicalMaterial); otherwise MeshStandardMaterial. */
  physical: boolean;
  bump: boolean;
  waferTexture: number;
  chipTexture: number;
  anisotropy: number;
  array: L.ArraySize;
  /** Contacts drawn per cell: 7 (all) down to 1. */
  contacts: number;
  /**
   * Cheapest geometry for the cell array: only the faces the camera can see, and each gate track
   * as one bar per row instead of two pieces per cell.
   */
  lean: boolean;
  curveSegments: number;
  dust: number;
  /** Large out-of-focus motes close to the lens (0 for none). */
  bokeh: number;
  /** Light the materials from the studio computed in their shaders, with no environment map. */
  analyticStudio: boolean;
}

export interface World {
  wafer: THREE.Group;
  chip: THREE.Group;
  array: THREE.Group;
  stack: THREE.Group;
  dust: THREE.Points;
  bokeh: THREE.Points | null;
  bokehLevel: { value: number };
  /** Lid over the cell array on the hero macro: 1 closed, 0 gone. */
  setLid(opacity: number): void;
  /** Studio light on the cell array, relative to its own scene (it dims under the metal stack). */
  setArrayLight(level: number): void;
  /** Stack assembly, 0 (nothing) to 1 (complete). */
  setStackBuild(build: number): void;
  /** Rows the access animation may select: z of row r, and the row count. */
  rowZ(row: number): number;
  /** Index of the row at array z (clamped). */
  rowAt(z: number): number;
  rows: number;
  arrayExtent: { w: number; d: number; scaleInMacro: number };
  dustUniforms: { uTravel: { value: number }; uLevel: { value: number }; uViewHeight: { value: number } };
  ribbonLevel: THREE.Vector4;
  underglow: { value: number };
  dispose(): void;
}

type PhysicalParams = THREE.MeshPhysicalMaterialParameters;

export function buildWorld(detail: Detail, glow: GlowUniforms, pixelRatio: { value: number }, studio: StudioUniforms | null = null): World {
  const disposables: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T): T => {
    disposables.push(x);
    return x;
  };

  /** Physical where the tier affords it, the same look minus coat and film otherwise. */
  const pbr = (p: PhysicalParams): THREE.MeshStandardMaterial => {
    if (detail.physical) return keep(new THREE.MeshPhysicalMaterial(p));
    const {
      clearcoat: _c,
      clearcoatRoughness: _cr,
      iridescence: _i,
      iridescenceIOR: _ii,
      iridescenceMap: _im,
      iridescenceThicknessMap: _it,
      iridescenceThicknessMinimum: _imin,
      iridescenceThicknessMaximum: _imax,
      ...rest
    } = p as PhysicalParams & { iridescenceThicknessMinimum?: number; iridescenceThicknessMaximum?: number };
    const material = keep(new THREE.MeshStandardMaterial(rest));
    if (detail.analyticStudio && studio) patchStudio(material, studio);
    return material;
  };

  const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[]): THREE.Mesh => {
    const m = new THREE.Mesh(keep(geometry), material);
    m.frustumCulled = false;
    return m;
  };

  // ------------------------------------------------------------------ wafer
  const wafer = new THREE.Group();
  {
    const tex = waferTextures(detail.waferTexture, detail.anisotropy);
    keep(tex.albedo);
    keep(tex.surface);
    keep(tex.film);

    const shape = new THREE.Shape();
    const notch = 0.022;
    const a = L.WAFER_NOTCH_ANGLE;
    shape.absarc(0, 0, 1, a + notch, a - notch + Math.PI * 2, false);
    shape.lineTo(Math.cos(a) * 0.972, Math.sin(a) * 0.972);
    shape.closePath();
    const bevel = 0.0035;
    const disc = new THREE.ExtrudeGeometry(shape, {
      depth: L.WAFER_THICKNESS - bevel * 2,
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelOffset: -bevel,
      bevelSegments: 2,
      curveSegments: detail.curveSegments,
    });
    // shape (x, y) becomes world (x, -z); the extrusion becomes +y
    disc.rotateX(-Math.PI / 2);
    disc.translate(0, bevel, 0);
    // texture space is the wafer seen from above: u = x, v flipped so canvas y = world z
    const pos = disc.getAttribute('position');
    const uv = disc.getAttribute('uv');
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) * 0.5 + 0.5, 0.5 - pos.getZ(i) * 0.5);
    uv.needsUpdate = true;

    const top = pbr({
      map: tex.albedo,
      roughnessMap: tex.surface,
      metalnessMap: tex.surface,
      bumpMap: detail.bump ? tex.surface : null,
      bumpScale: 0.35,
      metalness: 1,
      roughness: 1,
      iridescence: 0.8,
      iridescenceIOR: 1.85,
      iridescenceMap: tex.film,
      iridescenceThicknessMap: tex.film,
      iridescenceThicknessMinimum: 230,
      iridescenceThicknessMaximum: 600,
      envMapIntensity: 1.05,
      emissive: 0xffffff,
      emissiveIntensity: 0, // the probe line adds its own emission in the shader
    } as PhysicalParams);
    patchGlow(top, 'scan', glow, 1);
    const edge = pbr({ color: 0x8b93a3, metalness: 1, roughness: 0.22, envMapIntensity: 1.3 });
    wafer.add(mesh(disc, [top, edge]));
  }

  // ------------------------------------------------------------------ die
  const chip = new THREE.Group();
  let lidMaterial!: THREE.MeshStandardMaterial;
  let lid!: THREE.Mesh;
  const ribbon = keep(ribbonMaterial(glow));
  const underglowLevel = { value: 1 };
  const underglow = keep(
    new THREE.ShaderMaterial({
      uniforms: { uGlow: glow.uGlow, uLevel: underglowLevel, uHalf: { value: L.CHIP_HALF } },
      vertexShader: /* glsl */ `
        varying vec2 vP;
        void main() {
          vP = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uGlow;
        uniform float uLevel;
        uniform float uHalf;
        varying vec2 vP;
        void main() {
          float d = length(max(abs(vP) - uHalf, 0.0));
          // a tight contact glow: almost nothing reaches into the space around the die
          float g = exp(-d * 9.0) * 0.14 + exp(-d * 26.0) * 0.6;
          gl_FragColor = vec4((uGlow * 0.6 + vec3(0.05)) * g * uLevel, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  {
    const tex = chipTextures(detail.chipTexture, detail.anisotropy);
    keep(tex.albedo);
    keep(tex.routes);
    const patterns = {
      sram: keep(patternTexture('sram', detail.anisotropy)),
      logic: keep(patternTexture('logic', detail.anisotropy)),
      analog: keep(patternTexture('analog', detail.anisotropy)),
      cap: keep(patternTexture('cap', detail.anisotropy)),
    };

    // substrate
    const E = L.CHIP_HALF;
    const sub = new Builder();
    const subTop = new Builder();
    sub.box(-E, E, -L.CHIP_THICKNESS, 0, -E, E, { chamfer: 0.012, top: subTop, footShade: 0.5 });
    sub.quad([-E, -L.CHIP_THICKNESS, -E], [E, -L.CHIP_THICKNESS, -E], [E, -L.CHIP_THICKNESS, E], [-E, -L.CHIP_THICKNESS, E]);
    const subTopMaterial = pbr({
      map: tex.albedo,
      emissiveMap: tex.routes,
      emissive: glow.uGlow.value,
      emissiveIntensity: 0.55,
      metalness: 0.75,
      roughness: 0.42,
      clearcoat: 1,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1,
    });
    // the box maps z0 to v = 1; the canvas wants canvas y = world z, which flipY already gives
    chip.add(mesh(subTop.build(), subTopMaterial));
    const bodyMaterial = pbr({
      color: 0x23272f,
      vertexColors: true,
      metalness: 0.9,
      roughness: 0.3,
      clearcoat: 0.6,
      clearcoatRoughness: 0.2,
      envMapIntensity: 1.1,
    });
    chip.add(mesh(sub.build(), bodyMaterial));

    // blocks: walls and chamfers in one mesh, tops per kind
    const walls = new Builder();
    const tops: Record<L.BlockKind, Builder> = {
      sram: new Builder(),
      logic: new Builder(),
      analog: new Builder(),
      cap: new Builder(),
    };
    for (const b of L.BLOCKS) {
      walls.box(b.x0, b.x1, 0, b.h, b.z0, b.z1, {
        chamfer: b.kind === 'cap' ? 0.004 : 0.007,
        top: tops[b.kind],
        uvUnit: b.kind === 'sram' ? 0.22 : 0.3,
        footShade: 0.3,
      });
    }
    chip.add(mesh(walls.build(), bodyMaterial));
    const topLook: Record<L.BlockKind, { color: number; rough: number; coat: number }> = {
      sram: { color: 0x6f7c93, rough: 0.5, coat: 1 },
      logic: { color: 0x596273, rough: 0.7, coat: 0.7 },
      analog: { color: 0x4a515f, rough: 0.6, coat: 1 },
      cap: { color: 0xaab2c2, rough: 0.5, coat: 0.3 },
    };
    const topMaterial = (kind: L.BlockKind, extra: PhysicalParams = {}) =>
      pbr({
        color: topLook[kind].color,
        map: patterns[kind],
        roughnessMap: patterns[kind],
        metalness: 0.95,
        roughness: topLook[kind].rough,
        clearcoat: topLook[kind].coat,
        // a soft coat: a sharper one turns the key light into a pin of glare on every block
        clearcoatRoughness: 0.22,
        envMapIntensity: 1.15,
        ...extra,
      });
    for (const kind of Object.keys(tops) as L.BlockKind[]) {
      if (tops[kind].vertexCount > 0) chip.add(mesh(tops[kind].build(), topMaterial(kind)));
    }

    // lid over the cell array: a shallow cap on the hero macro, the only part that ever fades
    const hb = L.HERO_BLOCK;
    const lidWalls = new Builder();
    // tall enough to cover the array standing on the macro (slab 0.06 + features 0.22, in array units)
    const lidHeight = 0.285 * L.arrayExtent(detail.array).scaleInMacro + 0.003;
    lidWalls.box(hb.x0, hb.x1, hb.h, hb.h + lidHeight, hb.z0, hb.z1, { chamfer: 0.007, uvUnit: 0.22 });
    lidMaterial = topMaterial('sram', { transparent: true });
    lid = mesh(lidWalls.build(), lidMaterial);
    lid.renderOrder = 4;
    chip.add(lid);

    // pad ring
    const pads = new Builder();
    for (let k = -7; k <= 7; k++) {
      const t = k * 0.105;
      const w = 0.03;
      const d = 0.022;
      const r = 0.812;
      pads.box(t - w, t + w, 0, 0.008, -r - d, -r + d, { chamfer: 0.003 });
      pads.box(t - w, t + w, 0, 0.008, r - d, r + d, { chamfer: 0.003 });
      pads.box(-r - d, -r + d, 0, 0.008, t - w, t + w, { chamfer: 0.003 });
      pads.box(r - d, r + d, 0, 0.008, t - w, t + w, { chamfer: 0.003 });
    }
    const bright = pbr({ color: 0xb9c0cc, metalness: 1, roughness: 0.34, envMapIntensity: 1 });
    chip.add(mesh(pads.build(), bright));

    // fine metal between the pads and the core: a seal ring and corner marks
    const ringBars = new Builder();
    const rr0 = 0.765;
    const rw = 0.004;
    ringBars.box(-rr0, rr0, 0, 0.006, -rr0 - rw, -rr0 + rw, { chamfer: 0.002 });
    ringBars.box(-rr0, rr0, 0, 0.006, rr0 - rw, rr0 + rw, { chamfer: 0.002 });
    ringBars.box(-rr0 - rw, -rr0 + rw, 0, 0.006, -rr0, rr0, { chamfer: 0.002 });
    ringBars.box(rr0 - rw, rr0 + rw, 0, 0.006, -rr0, rr0, { chamfer: 0.002 });
    for (const cx of [-1, 1]) {
      for (const cz of [-1, 1]) {
        const mx = cx * 0.815;
        const mz = cz * 0.815;
        ringBars.box(mx - 0.02, mx + 0.02, 0, 0.005, mz - 0.004, mz + 0.004, { chamfer: 0.0015 });
        ringBars.box(mx - 0.004, mx + 0.004, 0, 0.005, mz - 0.02, mz + 0.02, { chamfer: 0.0015 });
      }
    }
    chip.add(mesh(ringBars.build(), bright));

    // a solder bump on every pad: sixty small mirrors for the studio lights
    if (detail.physical) {
      const ball = keep(new THREE.IcosahedronGeometry(0.0125, 2));
      const bumpMaterial = pbr({ color: 0xdfe4ec, metalness: 1, roughness: 0.14, envMapIntensity: 1.3 });
      const bumps = new THREE.InstancedMesh(ball, bumpMaterial, 60);
      bumps.frustumCulled = false;
      const at = new THREE.Matrix4();
      let bi = 0;
      for (let k = -7; k <= 7; k++) {
        const t = k * 0.105;
        const r = 0.812;
        for (const [bx, bz] of [[t, -r], [t, r], [-r, t], [r, t]] as [number, number][]) {
          bumps.setMatrixAt(bi++, at.makeTranslation(bx, 0.013, bz));
        }
      }
      disposables.push(bumps);
      chip.add(bumps);
    }

    // spiral inductor on the clocking block
    const coil = new THREE.Group();
    for (let k = 0; k < 3; k++) {
      const ring = mesh(new THREE.TorusGeometry(L.INDUCTOR.r - k * 0.02, 0.0055, 6, 40), bright);
      ring.rotation.x = Math.PI / 2;
      coil.add(ring);
    }
    coil.position.set(L.INDUCTOR.x, L.INDUCTOR.y + 0.006, L.INDUCTOR.z);
    chip.add(coil);

    // soft light spilling from under the die, so its outline reads against the dark page
    const under = mesh(new THREE.PlaneGeometry(4.4, 4.4), underglow);
    under.rotation.x = -Math.PI / 2;
    under.position.y = -L.CHIP_THICKNESS - 0.004;
    under.renderOrder = 2;
    chip.add(under);

    // signal routes: flat glowing ribbons with travelling pulses
    const rp: number[] = [];
    const rs: number[] = [];
    const rr: number[] = [];
    const ri: number[] = [];
    const y = 0.0025;
    const half = 0.0026;
    const gap = 0.012;
    L.ROUTES.forEach((route, n) => {
      for (let lane = 0; lane < route.lanes; lane++) {
        const o = (lane - (route.lanes - 1) / 2) * gap;
        const pts = route.points.map(([x, z]) => [x + o, z + (route.flip ? -o : o)] as [number, number]);
        let total = 0;
        for (let k = 1; k < pts.length; k++) total += Math.abs(pts[k][0] - pts[k - 1][0]) + Math.abs(pts[k][1] - pts[k - 1][1]);
        const phase = L.hash(n, lane, 7);
        let s = 0;
        for (let k = 1; k < pts.length; k++) {
          const [ax, az] = pts[k - 1];
          const [bx, bz] = pts[k];
          const len = Math.abs(bx - ax) + Math.abs(bz - az);
          const alongX = Math.abs(bx - ax) > Math.abs(bz - az);
          const hx = alongX ? 0 : half;
          const hz = alongX ? half : 0;
          // extend each piece by the half width so corners close
          const ex = alongX ? Math.sign(bx - ax) * half : 0;
          const ez = alongX ? 0 : Math.sign(bz - az) * half;
          const base = rp.length / 3;
          rp.push(ax - ex - hx, y, az - ez - hz, ax - ex + hx, y, az - ez + hz, bx + ex + hx, y, bz + ez + hz, bx + ex - hx, y, bz + ez - hz);
          rs.push(s, s, s + len, s + len);
          for (let q = 0; q < 4; q++) rr.push(phase, total);
          ri.push(base, base + 1, base + 2, base, base + 2, base + 3);
          s += len;
        }
      }
    });
    const routes = new THREE.BufferGeometry();
    routes.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3));
    routes.setAttribute('aS', new THREE.Float32BufferAttribute(rs, 1));
    routes.setAttribute('aRoute', new THREE.Float32BufferAttribute(rr, 2));
    routes.setIndex(ri);
    ribbon.side = THREE.DoubleSide;
    const routeMesh = mesh(routes, ribbon);
    routeMesh.renderOrder = 3;
    chip.add(routeMesh);
  }

  // ------------------------------------------------------------------ cell array
  const array = new THREE.Group();
  const arrayMaterials: THREE.MeshStandardMaterial[] = [];
  const extent = L.arrayExtent(detail.array);
  const cols = detail.array.cols;
  const rows = Math.floor(extent.d / L.CELL_D + 1e-6);
  const W = extent.w;
  const D = rows * L.CELL_D;
  const rowZ = (r: number) => -D / 2 + (r + 0.5) * L.CELL_D;
  {
    const box = keep(detail.lean ? unitBoxVisible() : unitBox(0));
    // `order` is the draw order: the top metals go first and the floor last, and rows are stored
    // nearest first, so the depth test rejects most of what ends up hidden (the array is all overdraw)
    const instanced = (count: number, material: THREE.MeshStandardMaterial, order: number): THREE.InstancedMesh => {
      arrayMaterials.push(material);
      const m = new THREE.InstancedMesh(box, material, count);
      m.renderOrder = order;
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(THREE.StaticDrawUsage);
      disposables.push(m);
      array.add(m);
      return m;
    };

    // floor: one texture repeat per cell, on a slab the size of the macro top
    const floorTex = keep(cellFloorTexture(detail.anisotropy));
    floorTex.repeat.set(cols, rows);
    const slab = new Builder();
    const slabTop = new Builder();
    slab.box(-W / 2, W / 2, -0.06, 0, -extent.d / 2, extent.d / 2, { top: slabTop, footShade: 0.4 });
    const floorMaterial = pbr({ color: 0x454e60, map: floorTex, roughnessMap: floorTex, metalness: 0.85, roughness: 0.75, envMapIntensity: 0.9 });
    patchGlow(floorMaterial, 'cell', glow);
    arrayMaterials.push(floorMaterial);
    const floorMesh = mesh(slabTop.build(), floorMaterial);
    floorMesh.renderOrder = 1.6;
    array.add(floorMesh);
    const slabMesh = mesh(slab.build(), pbr({ color: 0x1b1e25, vertexColors: true, metalness: 0.9, roughness: 0.35 }));
    slabMesh.renderOrder = 1.7;
    array.add(slabMesh);

    // fins: four per column, continuous along the bit-line direction
    const finX = [0.12, 0.38, 0.62, 0.88];
    const finMaterial = pbr({ color: 0x46648c, metalness: 0.75, roughness: 0.32, envMapIntensity: 1.1 });
    patchGlow(finMaterial, 'cell', glow);
    const fins = instanced(cols * 4, finMaterial, 1.5);
    let n = 0;
    for (let c = 0; c < cols; c++) {
      for (const fx of finX) setInstanceBox(fins, n++, -W / 2 + (c + fx) * L.CELL_W, 0, 0, 0.013, 0.036, D);
    }

    // gates: two tracks per cell, each cut into a pass-gate piece and an inverter piece
    const gateMaterial = pbr({ color: 0xa9b3c6, metalness: 1, roughness: 0.3, envMapIntensity: 1.1 });
    patchGlow(gateMaterial, 'row', glow, 0.3);
    const gates = instanced(detail.lean ? rows * 2 : cols * rows * 4, gateMaterial, 1.4);
    n = 0;
    for (let r = rows - 1; r >= 0; r--) {
      const z0 = -D / 2 + r * L.CELL_D;
      if (detail.lean) {
        setInstanceBox(gates, n++, 0, 0, z0 + 0.73 * L.CELL_D, W, 0.052, 0.018);
        setInstanceBox(gates, n++, 0, 0, z0 + 0.27 * L.CELL_D, W, 0.052, 0.018);
        continue;
      }
      for (let c = 0; c < cols; c++) {
        const x0 = -W / 2 + c * L.CELL_W;
        const pieces: [number, number, number][] = [
          [0.03, 0.26, 0.27],
          [0.32, 0.97, 0.27],
          [0.03, 0.68, 0.73],
          [0.74, 0.97, 0.73],
        ];
        for (const [a, b, zf] of pieces) {
          setInstanceBox(gates, n++, x0 + ((a + b) / 2) * L.CELL_W, 0, z0 + zf * L.CELL_D, (b - a) * L.CELL_W, 0.052, 0.018);
        }
      }
    }

    // contacts: posts from the diffusion and the gates up to the first metal
    const M2 = 0.2; // height of the bit lines and rails, a level above the word lines
    const all: [number, number][] = [
      [0.12, 0.5],
      [0.88, 0.5],
      [0.38, 0.5],
      [0.62, 0.5],
      [0.12, 0],
      [0.88, 0],
      [0.5, 0],
    ];
    const used = all.slice(0, Math.max(0, Math.min(all.length, detail.contacts)));
    if (used.length > 0) {
      const contactMaterial = pbr({ color: 0xd4dae4, metalness: 1, roughness: 0.25, envMapIntensity: 1.2 });
      patchGlow(contactMaterial, 'row', glow, 0.7);
      const contacts = instanced(cols * rows * used.length, contactMaterial, 1.3);
      n = 0;
      for (let r = rows - 1; r >= 0; r--) {
        for (let c = 0; c < cols; c++) {
          for (const [fx, fz] of used) {
            // bit-line and rail contacts stand taller: they carry the second metal
            const tall = fz === 0.5 ? (fx === 0.12 || fx === 0.88) : fx === 0.5;
            setInstanceBox(contacts, n++, -W / 2 + (c + fx) * L.CELL_W, 0, -D / 2 + (r + fz) * L.CELL_D, 0.022, tall ? M2 : 0.1, 0.022);
          }
        }
      }
    }

    // word lines: one bar per row
    const wordMaterial = pbr({ color: 0x6f7a90, metalness: 1, roughness: 0.34, clearcoat: 0.4, envMapIntensity: 1.1 });
    patchGlow(wordMaterial, 'row', glow, 1.1);
    const words = instanced(rows, wordMaterial, 1.2);
    for (let r = 0; r < rows; r++) setInstanceBox(words, r, 0, 0.1, rowZ(rows - 1 - r), W, 0.012, 0.016);

    // bit-line pairs and a supply rail per column
    const bitMaterial = pbr({ color: 0xcfd6e2, metalness: 1, roughness: 0.2, clearcoat: 0.6, envMapIntensity: 1 });
    patchGlow(bitMaterial, 'bitline', glow, 0.85);
    const bits = instanced(cols * 2, bitMaterial, 1);
    const railMaterial = pbr({ color: 0x626c80, metalness: 1, roughness: 0.32, envMapIntensity: 1.1 });
    patchGlow(railMaterial, 'cell', glow);
    const rails = instanced(cols, railMaterial, 1.1);
    for (let c = 0; c < cols; c++) {
      const x0 = -W / 2 + c * L.CELL_W;
      setInstanceBox(bits, c * 2, x0 + 0.12 * L.CELL_W, M2, 0, 0.014, 0.014, D);
      setInstanceBox(bits, c * 2 + 1, x0 + 0.88 * L.CELL_W, M2, 0, 0.014, 0.014, D);
      setInstanceBox(rails, c, x0 + 0.5 * L.CELL_W, M2, 0, 0.022, 0.014, D);
    }
  }

  // ------------------------------------------------------------------ metal stack
  const stack = new THREE.Group();
  interface Piece {
    layer: number;
    via: boolean;
    x: number;
    y: number;
    z: number;
    sx: number;
    sy: number;
    sz: number;
    alongX: boolean;
    flip: boolean;
  }
  const wirePieces: Piece[] = [];
  const viaPieces: Piece[] = [];
  let wires!: THREE.InstancedMesh;
  let vias!: THREE.InstancedMesh;
  {
    const layers = L.METAL_LAYERS;
    // wire centre lines per layer (coordinate across the wire direction)
    const tracks = layers.map((m) => {
      const halfSpan = m.alongX ? L.STACK_HALF_Z : L.STACK_HALF_X;
      const count = Math.floor((halfSpan * 2 - m.width) / m.pitch) + 1;
      const first = (-(count - 1) * m.pitch) / 2;
      return Array.from({ length: count }, (_, k) => first + k * m.pitch);
    });
    const wirePulse: number[] = [];
    const wireSpan: number[] = [];
    const viaPulse: number[] = [];
    const viaSpan: number[] = [];

    // nets: a path that climbs from the first metal to the last, one via per layer change
    interface Run {
      from: number;
      to: number;
      s0: number;
      phase: number;
    }
    const runs = new Map<string, Run>(); // "layer:track" → the stretch of that wire a net uses
    const forced = new Map<string, { s: number; phase: number }>(); // "layer:trackLow:trackHigh" → via on a net
    const nets = 22;
    for (let nIdx = 0; nIdx < nets; nIdx++) {
      const phase = L.hash(nIdx, 11) * 6;
      let track = Math.floor(L.hash(nIdx, 1) * tracks[0].length);
      let at = (L.hash(nIdx, 2) - 0.5) * 2 * (layers[0].alongX ? L.STACK_HALF_X : L.STACK_HALF_Z) * 0.9;
      let s = 0;
      for (let li = 0; li < layers.length; li++) {
        const key = `${li}:${track}`;
        if (runs.has(key)) break; // wire already carries a net
        let next = -1;
        let exit = at;
        if (li < layers.length - 1) {
          // leave through a wire of the next layer some distance along this one
          const cand = tracks[li + 1];
          let best = Infinity;
          const want = at + (L.hash(nIdx, li, 5) < 0.5 ? -1 : 1) * (0.25 + 0.5 * L.hash(nIdx, li, 6));
          cand.forEach((c, k) => {
            const d = Math.abs(c - want);
            if (d < best) {
              best = d;
              next = k;
            }
          });
          exit = cand[next];
        } else {
          exit = at + (at > 0 ? -0.7 : 0.7);
        }
        runs.set(key, { from: at, to: exit, s0: s, phase });
        s += Math.abs(exit - at);
        if (next >= 0) {
          forced.set(`${li}:${track}:${next}`, { s, phase });
          s += layers[li + 1].y - (layers[li].y + layers[li].thick);
          // on the next layer we stand where this wire crosses it
          at = tracks[li][track];
          track = next;
        }
      }
    }

    // some wires end early or are cut in two, like real routing; wires on a net stay whole
    const cutsOf = layers.map((m, li) => {
      const halfLen = m.alongX ? L.STACK_HALF_X : L.STACK_HALF_Z;
      return tracks[li].map((_, k): [number, number][] => {
        const h = L.hash(li, k, 21);
        if (runs.has(`${li}:${k}`) || h < 0.5) return [[-halfLen, halfLen]];
        if (h < 0.75) {
          const mid = (L.hash(li, k, 22) - 0.5) * halfLen;
          return [
            [-halfLen, mid - m.pitch * 0.6],
            [mid + m.pitch * 0.6, halfLen],
          ];
        }
        return [[-halfLen + L.hash(li, k, 23) * halfLen * 0.5, halfLen - L.hash(li, k, 24) * halfLen * 0.5]];
      });
    });
    const covers = (li: number, k: number, at: number, margin: number) =>
      cutsOf[li][k].some(([a, b]) => at > a + margin && at < b - margin);

    layers.forEach((m, li) => {
      tracks[li].forEach((c, k) => {
        const run = runs.get(`${li}:${k}`);
        cutsOf[li][k].forEach(([a, b], ci) => {
          const len = b - a;
          const mid = (a + b) / 2;
          wirePieces.push({
            layer: li,
            via: false,
            x: m.alongX ? mid : c,
            y: m.y,
            z: m.alongX ? c : mid,
            sx: len,
            sy: m.thick,
            sz: m.width,
            alongX: m.alongX,
            flip: L.hash(li, k, ci) < 0.5,
          });
          // path coordinate at the two ends of the unit box (local x = -0.5 and +0.5); wires along z
          // are the box turned a quarter, which puts local -x at the far (+z) end
          const lowEnd = m.alongX ? a : b;
          const highEnd = m.alongX ? b : a;
          if (run) {
            const dir = run.to >= run.from ? 1 : -1;
            const sAt = (p: number) => run.s0 + (p - run.from) * dir;
            wirePulse.push(sAt(lowEnd), sAt(highEnd), run.phase, [1, 1, 0.9, 0.65, 0.4, 0.26][li] ?? 0.3);
            wireSpan.push(run.s0 - 0.02, run.s0 + Math.abs(run.to - run.from) + 0.02);
          } else {
            // an idle wire still catches an occasional slow glint
            wirePulse.push(0, len * 0.8, L.hash(li, k, 31) * 6, L.hash(li, k, 32) < 0.25 ? 0.22 : 0);
            wireSpan.push(-1, 100);
          }
        });
      });
      if (li === layers.length - 1) return;
      const up = layers[li + 1];
      const y0 = m.y + m.thick;
      const size = Math.min(m.width, up.width) * 0.82;
      tracks[li].forEach((c, k) => {
        tracks[li + 1].forEach((c2, k2) => {
          const net = forced.get(`${li}:${k}:${k2}`);
          if (!net) {
            if (L.hash(li * 31 + k, k2, 41) > 0.16) return;
            // a via needs metal above and below it
            if (!covers(li, k, c2, size) || !covers(li + 1, k2, c, size)) return;
          }
          viaPieces.push({
            layer: li,
            via: true,
            x: m.alongX ? c2 : c,
            y: y0,
            z: m.alongX ? c : c2,
            sx: size,
            sy: up.y - y0,
            sz: size,
            alongX: true,
            flip: false,
          });
          if (net) {
            viaPulse.push(net.s, net.s, net.phase, 0.9);
            viaSpan.push(net.s - 1, net.s + 1);
          } else {
            viaPulse.push(0, 0, 0, 0);
            viaSpan.push(0, 0);
          }
        });
      });
    });

    const wireGeometry = keep(unitBox(0.16));
    wireGeometry.setAttribute('aPulse', new THREE.InstancedBufferAttribute(new Float32Array(wirePulse), 4));
    wireGeometry.setAttribute('aSpan', new THREE.InstancedBufferAttribute(new Float32Array(wireSpan), 2));
    const brushed = keep(brushedTexture(detail.anisotropy));
    brushed.repeat.set(2, 1);
    const wireMaterial = pbr({ color: 0x8d97a8, roughnessMap: brushed, metalness: 1, roughness: 0.33, clearcoat: 0.25, clearcoatRoughness: 0.3, envMapIntensity: 1.1 });
    patchGlow(wireMaterial, 'pulse', glow, 1);
    wires = new THREE.InstancedMesh(wireGeometry, wireMaterial, wirePieces.length);
    wires.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    wires.frustumCulled = false;
    // lower metals sit darker, the thick top metals catch the light
    const tone = new THREE.Color();
    // and the layers alternate between a cool dark finish and a bright one, so they read apart
    wirePieces.forEach((p, i) => {
      const lift = 0.62 + 0.38 * (p.layer / (layers.length - 1));
      if (p.layer % 2 === 0) tone.setRGB(0.68 * lift, 0.78 * lift, 0.94 * lift);
      else tone.setRGB(lift, 0.98 * lift, 0.95 * lift);
      wires.setColorAt(i, tone);
    });
    disposables.push(wires);
    stack.add(wires);

    const viaGeometry = keep(unitBox(0));
    viaGeometry.setAttribute('aPulse', new THREE.InstancedBufferAttribute(new Float32Array(viaPulse), 4));
    viaGeometry.setAttribute('aSpan', new THREE.InstancedBufferAttribute(new Float32Array(viaSpan), 2));
    const viaMaterial = pbr({ color: 0xc3cad6, metalness: 1, roughness: 0.22, envMapIntensity: 1.25 });
    patchGlow(viaMaterial, 'pulse', glow, 1);
    vias = new THREE.InstancedMesh(viaGeometry, viaMaterial, viaPieces.length);
    vias.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    vias.frustumCulled = false;
    disposables.push(vias);
    stack.add(vias);
  }

  // glass: a pane of dielectric under each metal layer; it mirrors the studio and dims what lies below
  const panes: { mesh: THREE.Mesh; material: THREE.MeshStandardMaterial; layer: number }[] = [];
  if (detail.physical) {
    L.METAL_LAYERS.forEach((m, li) => {
      const b = new Builder();
      const mx = L.STACK_HALF_X + 0.07;
      const mz = L.STACK_HALF_Z + 0.07;
      b.box(-mx, mx, m.y - 0.03, m.y - 0.006, -mz, mz, { chamfer: 0.006 });
      const material = pbr({
        color: 0x070c14,
        metalness: 0,
        roughness: 0.18,
        clearcoat: 1,
        clearcoatRoughness: 0.08,
        envMapIntensity: 1.2,
        transparent: true,
        depthWrite: false,
      });
      const pane = mesh(b.build(), material);
      pane.renderOrder = 5 + li;
      stack.add(pane);
      panes.push({ mesh: pane, material, layer: li });
    });
  }

  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const quarter = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const smooth = (v: number) => {
    const t = Math.min(1, Math.max(0, v));
    return t * t * (3 - 2 * t);
  };
  const PANE_OPACITY = 0.15;
  let lastBuild = -1;
  const setStackBuild = (build: number) => {
    const b = Math.min(1, Math.max(0, build));
    if (Math.abs(b - lastBuild) < 1e-4) return;
    lastBuild = b;
    const count = L.METAL_LAYERS.length;
    // each layer takes its turn: wires slide out along their own direction while settling from above
    const layerProgress = (li: number, lag: number) => smooth((b * (count + 1.6) - li - lag) / 1.6);
    wirePieces.forEach((p, i) => {
      const g = layerProgress(p.layer, 0);
      const len = Math.max(1e-4, p.sx * g);
      const shift = ((p.sx - len) / 2) * (p.flip ? 1 : -1);
      position.set(p.alongX ? p.x + shift : p.x, p.y + (1 - g) * 0.22, p.alongX ? p.z : p.z + shift);
      // the unit box is long in x; z-direction wires turn a quarter
      quat.identity();
      if (!p.alongX) quat.copy(quarter);
      scale.set(len, p.sy * (g > 0 ? 1 : 0), p.sz);
      matrix.compose(position, quat, scale);
      wires.setMatrixAt(i, matrix);
    });
    viaPieces.forEach((p, i) => {
      const g = layerProgress(p.layer, 0.9);
      position.set(p.x, p.y, p.z);
      quat.identity();
      scale.set(p.sx, Math.max(1e-5, p.sy * g), p.sz * (g > 0 ? 1 : 0));
      matrix.compose(position, quat, scale);
      vias.setMatrixAt(i, matrix);
    });
    wires.instanceMatrix.needsUpdate = true;
    vias.instanceMatrix.needsUpdate = true;
    for (const pane of panes) {
      const g = layerProgress(pane.layer, -0.4);
      pane.mesh.visible = g > 0.01;
      pane.material.opacity = g * PANE_OPACITY;
      pane.mesh.position.y = (1 - g) * -0.08;
    }
  };
  setStackBuild(1);

  // ------------------------------------------------------------------ dust
  const seeds = new Float32Array(detail.dust * 4);
  for (let i = 0; i < detail.dust; i++) {
    seeds[i * 4] = L.hash(i, 1);
    seeds[i * 4 + 1] = L.hash(i, 2);
    seeds[i * 4 + 2] = L.hash(i, 3);
    seeds[i * 4 + 3] = L.hash(i, 4);
  }
  const dustGeometry = keep(new THREE.BufferGeometry());
  dustGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(detail.dust * 3), 3));
  dustGeometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  const dustShared = { uTravel: { value: 0 }, uViewHeight: { value: 800 } };
  const dustMat = keep(dustMaterial(glow, pixelRatio, dustShared));
  const dust = new THREE.Points(dustGeometry, dustMat);
  dust.frustumCulled = false;
  dust.renderOrder = 10;

  let bokeh: THREE.Points | null = null;
  const bokehLevel = { value: 1 };
  if (detail.bokeh > 0) {
    const bs = new Float32Array(detail.bokeh * 4);
    for (let i = 0; i < detail.bokeh; i++) for (let k = 0; k < 4; k++) bs[i * 4 + k] = L.hash(i, 11 + k, 5);
    const bg = keep(new THREE.BufferGeometry());
    bg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(detail.bokeh * 3), 3));
    bg.setAttribute('aSeed', new THREE.BufferAttribute(bs, 4));
    const bm = keep(dustMaterial(glow, pixelRatio, dustShared, true));
    bm.uniforms.uLevel = bokehLevel;
    bokeh = new THREE.Points(bg, bm);
    bokeh.frustumCulled = false;
    bokeh.renderOrder = 11;
  }

  let lastLid = -1;
  const lidEnv = lidMaterial.envMapIntensity;
  const lidRoughness = lidMaterial.roughness;
  const lidCoated = lidMaterial instanceof THREE.MeshPhysicalMaterial && lidMaterial.clearcoat > 0 ? lidMaterial : null;
  const lidCoat = lidCoated ? lidCoated.clearcoat : 0;
  const setLid = (opacity: number) => {
    const o = Math.min(1, Math.max(0, opacity));
    if (o === lastLid) return;
    lastLid = o;
    lid.visible = o > 0.002;
    lidMaterial.opacity = o;
    // A light mirrored in the lid is many times brighter than white, so it would outlast the fade
    // as a pale ghost over the array: the lid turns matt and loses its reflections well before it
    // loses its body.
    lidMaterial.envMapIntensity = lidEnv * o * o * o;
    lidMaterial.roughness = 1 - (1 - lidRoughness) * o * o * o;
    // (never quite zero: a material with and without a clear coat are two shader programs)
    if (lidCoated) lidCoated.clearcoat = lidCoat * Math.max(0.001, o * o * o);
    lidMaterial.depthWrite = o > 0.98;
  };
  setLid(1);

  const arrayEnv = arrayMaterials.map((m) => m.envMapIntensity);
  let lastArrayLight = 1;
  const setArrayLight = (level: number) => {
    if (Math.abs(level - lastArrayLight) < 1e-3) return;
    lastArrayLight = level;
    arrayMaterials.forEach((m, i) => {
      m.envMapIntensity = arrayEnv[i] * level;
    });
  };

  return {
    wafer,
    chip,
    array,
    stack,
    dust,
    bokeh,
    bokehLevel,
    setLid,
    setStackBuild,
    setArrayLight,
    rowZ,
    rowAt: (z: number) => Math.min(rows - 1, Math.max(0, Math.floor((z + D / 2) / L.CELL_D))),
    rows,
    arrayExtent: extent,
    dustUniforms: { uTravel: dustShared.uTravel, uViewHeight: dustShared.uViewHeight, uLevel: dustMat.uniforms.uLevel },
    ribbonLevel: ribbon.uniforms.uLevel.value as THREE.Vector4,
    underglow: underglowLevel,
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
