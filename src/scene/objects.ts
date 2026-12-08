// The four solid subjects: wafer, die, cell array and metal stack, plus the dust around them.
// Each is built in its own units around its own origin; stage.ts nests and places them.
import * as THREE from 'three';
import { Builder, setInstanceBox, unitBox, unitBoxVisible } from './builder';
import { patchStudio, type StudioUniforms } from './env';
import { accessMaterial, dustMaterial, patchGlow, type GlowUniforms } from './glow';
import * as L from './layout';
import { brushedTexture, cellFloorTexture, chipTextures, regionTexture, waferTextures, type TileKind } from './textures';

/** Geometry and material budget, fixed when the renderer is created. */
export interface Detail {
  /** Clearcoat and thin-film iridescence (MeshPhysicalMaterial); otherwise MeshStandardMaterial. */
  physical: boolean;
  bump: boolean;
  waferTexture: number;
  chipTexture: number;
  /** Size of the tiled patterns on the parts of the memory macros. */
  patternTexture: number;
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
  /** Lid over the open array of the large macro (its cells' top and what crosses it): 1 closed, 0 gone. */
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
  /** The read shown on the large macro: x the selected row's z on the die, y the cycle 0..1, z a seed, w brightness. */
  macroAccess: THREE.Vector4;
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
  const lids: { mesh: THREE.Mesh; material: THREE.MeshStandardMaterial; env: number; roughness: number; coat: number }[] = [];
  const macroAccess = new THREE.Vector4(0, 0, 0, 0);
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
      emissiveIntensity: 0.24,
      metalness: 0.75,
      roughness: 0.5,
      // the bare die shows in wide strips between the macros: a soft coat keeps the key light from
      // lying on them as a streak
      clearcoat: 0.5,
      clearcoatRoughness: 0.34,
      envMapIntensity: 0.9,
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

    // Memory macros: low plateaus whose parts differ in pattern, pitch and the direction of their
    // metal, hardly in height. Every part is a face of its own kind's material.
    const H = L.macroTop(L.arrayExtent(detail.array).scaleInMacro);
    const look: Record<L.RegionKind, { tile: TileKind; color: number; rough: number; coat: number; lift: number }> = {
      array: { tile: 'array', color: 0x606c80, rough: 0.74, coat: 0.3, lift: 0 },
      edge: { tile: 'array', color: 0x3a4150, rough: 0.9, coat: 0.4, lift: 0 },
      tracking: { tile: 'array', color: 0x727277, rough: 0.74, coat: 0.3, lift: 0 },
      strap: { tile: 'strap', color: 0x6e7685, rough: 0.67, coat: 0.3, lift: 0.0012 },
      decoder: { tile: 'decoder', color: 0x424a58, rough: 0.95, coat: 0.35, lift: 0.0045 },
      wldriver: { tile: 'wldriver', color: 0x4b5362, rough: 0.93, coat: 0.35, lift: 0.003 },
      shift: { tile: 'shift', color: 0x393f4b, rough: 0.95, coat: 0.3, lift: 0.001 },
      mux: { tile: 'mux', color: 0x464e62, rough: 0.9, coat: 0.35, lift: 0.002 },
      sense: { tile: 'sense', color: 0x535c6d, rough: 0.8, coat: 0.4, lift: 0.0035 },
      write: { tile: 'write', color: 0x424a57, rough: 0.93, coat: 0.35, lift: 0.002 },
      io: { tile: 'io', color: 0x4a5260, rough: 0.9, coat: 0.35, lift: 0.003 },
      control: { tile: 'control', color: 0x3c424e, rough: 0.95, coat: 0.3, lift: 0.005 },
      pins: { tile: 'pins', color: 0x585e6a, rough: 0.67, coat: 0.2, lift: 0.0015 },
    };
    const kinds = Object.keys(look) as L.RegionKind[];
    const tiles = new Map<TileKind, THREE.CanvasTexture>();
    const tile = (kind: TileKind) => {
      let t = tiles.get(kind);
      if (!t) {
        t = keep(regionTexture(kind, detail.anisotropy, detail.patternTexture));
        tiles.set(kind, t);
      }
      return t;
    };
    // the sides of the plateaus: matt, or every chamfer facing the key light is a white line
    const wallMaterial = pbr({ color: 0x23272f, vertexColors: true, metalness: 0.9, roughness: 0.62, envMapIntensity: 0.9 });
    const topMaterial = (kind: L.RegionKind, extra: PhysicalParams = {}) =>
      pbr({
        color: look[kind].color,
        map: tile(look[kind].tile),
        roughnessMap: tile(look[kind].tile),
        metalness: 0.95,
        roughness: look[kind].rough,
        clearcoat: look[kind].coat,
        // rough under a thin soft coat: anything smoother turns the key light into a patch of glare
        // on whichever array faces it
        clearcoatRoughness: 0.36,
        envMapIntensity: 1,
        ...extra,
      });

    const walls = new Builder();
    const none = new Builder(); // takes the tops that `box` would add: the tops are laid part by part
    const frame = new Builder();
    const tops = Object.fromEntries(kinds.map((k) => [k, new Builder()])) as Record<L.RegionKind, Builder>;
    const lidTops = { array: new Builder(), strap: new Builder() };
    const grid = new Builder();
    const lidGrid = new Builder();
    /** A face seen from above, textured from (ax, az) with one repeat every (ux, uz); canvas top is toward -z. */
    const face = (to: Builder, r: L.Rect, y: number, ax: number, az: number, ux: number, uz: number, shade = 1) => {
      const u = (x: number) => (x - ax) / ux;
      const v = (z: number) => 1 - (z - az) / uz;
      to.quad(
        [r.x0, y, r.z1],
        [r.x1, y, r.z1],
        [r.x1, y, r.z0],
        [r.x0, y, r.z0],
        [
          [u(r.x0), v(r.z1)],
          [u(r.x1), v(r.z1)],
          [u(r.x1), v(r.z0)],
          [u(r.x0), v(r.z0)],
        ],
        [shade, shade, shade, shade],
      );
    };
    const pit = L.CELL_REGION;
    const within = (r: L.Rect, o: L.Rect) => r.x0 >= o.x0 - 1e-9 && r.x1 <= o.x1 + 1e-9 && r.z0 >= o.z0 - 1e-9 && r.z1 <= o.z1 + 1e-9;
    const gridTop = [H + 0.0085, H + 0.0065]; // straps along z lie over those along x
    for (const m of L.MACROS) {
      const hero = m === L.HERO_MACRO;
      const o = m.outline;
      const chamfer = 0.004;
      walls.box(o.x0, o.x1, 0, H, o.z0, o.z1, { chamfer, top: none, footShade: 0.3 });
      // the bare margin around the parts
      const g = L.PERIPHERY.guard;
      const foot = L.PERIPHERY.foot;
      for (const r of [
        { x0: o.x0 + chamfer, x1: o.x1 - chamfer, z0: o.z0 + chamfer, z1: o.z0 + g },
        { x0: o.x0 + chamfer, x1: o.x1 - chamfer, z0: o.z1 - foot, z1: o.z1 - chamfer },
        { x0: o.x0 + chamfer, x1: o.x0 + g, z0: o.z0 + g, z1: o.z1 - foot },
        { x0: o.x1 - g, x1: o.x1 - chamfer, z0: o.z0 + g, z1: o.z1 - foot },
      ]) {
        face(frame, r, H, 0, 0, 1, 1, 0.75);
      }
      const cols = m.spec.mux * L.COL_PITCH;
      for (const r of m.regions) {
        const k = look[r.kind];
        const cells = m.cells[r.bank ?? 0];
        // what one repeat of the tile covers, and where it starts: pitch-matched to the cells
        let ax = cells.x0;
        let az = cells.z0;
        let ux = 2 * L.COL_PITCH;
        let uz = 2 * L.ROW_PITCH;
        if (r.kind === 'strap') {
          az = r.z0;
          uz = r.z1 - r.z0;
        } else if (r.kind === 'decoder' || r.kind === 'wldriver') {
          // one repeat across; a driver's metal runs toward its own array
          const mirrored = r.kind === 'wldriver' && (r.x0 + r.x1) / 2 < (m.spine.x0 + m.spine.x1) / 2 && m.spec.butterfly;
          ax = mirrored ? r.x1 : r.x0;
          ux = mirrored ? -(r.x1 - r.x0) : r.x1 - r.x0;
        } else if (r.kind === 'control') {
          ax = r.x0;
          az = r.z0;
          ux = 0.07;
          uz = 0.07;
        } else if (r.kind !== 'array' && r.kind !== 'edge' && r.kind !== 'tracking') {
          // the column strip and the pins: one repeat to each sense amplifier, one down the band
          if (r.bank === undefined) ax = r.x0;
          ux = cols;
          az = r.z0;
          uz = r.z1 - r.z0;
        }
        const y = H + k.lift;
        const opens = hero && within(r, pit);
        if (opens) {
          // over the cells the camera dives into: these faces are the lid, and fade
          face(lidTops[r.kind === 'strap' ? 'strap' : 'array'], r, y, ax, az, ux, uz);
          continue;
        }
        if (k.lift > 0) walls.box(r.x0, r.x1, H, y, r.z0, r.z1, { top: none });
        face(tops[r.kind], r, y, ax, az, ux, uz);
      }
      // upper-metal power grid, sparse enough to read what lies under it
      const w = m.grid.width / 2;
      const span = { x0: o.x0 + g, x1: o.x1 - g, z0: m.banks[0].z0, z1: m.regions[m.regions.length - 1].z0 };
      const bar = (r: L.Rect, top: number) => {
        // the stretch over the open cells belongs to the lid
        const cuts = hero ? (r.x1 - r.x0 > r.z1 - r.z0 ? [pit.x0, pit.x1] : [pit.z0, pit.z1]) : [];
        const alongX = r.x1 - r.x0 > r.z1 - r.z0;
        const from = alongX ? r.x0 : r.z0;
        const to = alongX ? r.x1 : r.z1;
        const stops = [from, ...cuts.filter((c) => c > from && c < to), to];
        for (let i = 1; i < stops.length; i++) {
          const piece = alongX ? { ...r, x0: stops[i - 1], x1: stops[i] } : { ...r, z0: stops[i - 1], z1: stops[i] };
          const mid = { x0: (piece.x0 + piece.x1) / 2, x1: (piece.x0 + piece.x1) / 2, z0: (piece.z0 + piece.z1) / 2, z1: (piece.z0 + piece.z1) / 2 };
          (hero && within(mid, pit) ? lidGrid : grid).box(piece.x0, piece.x1, H, top, piece.z0, piece.z1, { footShade: 0.6 });
        }
      };
      for (const x of m.grid.xs) bar({ x0: x - w, x1: x + w, z0: span.z0, z1: span.z1 }, gridTop[0]);
      for (const z of m.grid.zs) bar({ x0: span.x0, x1: span.x1, z0: z - w, z1: z + w }, gridTop[1]);
    }
    // the open array's pit: its floor and the four sides the surrounding parts turn to it
    const floorY = 0.0012;
    const dark = [0.35, 0.35, 0.35, 0.35];
    walls.quad([pit.x0, floorY, pit.z1], [pit.x1, floorY, pit.z1], [pit.x1, floorY, pit.z0], [pit.x0, floorY, pit.z0], undefined, [0.2, 0.2, 0.2, 0.2]);
    walls.quad([pit.x0, floorY, pit.z0], [pit.x1, floorY, pit.z0], [pit.x1, H, pit.z0], [pit.x0, H, pit.z0], undefined, dark);
    walls.quad([pit.x1, floorY, pit.z1], [pit.x0, floorY, pit.z1], [pit.x0, H, pit.z1], [pit.x1, H, pit.z1], undefined, dark);
    walls.quad([pit.x0, floorY, pit.z1], [pit.x0, floorY, pit.z0], [pit.x0, H, pit.z0], [pit.x0, H, pit.z1], undefined, dark);
    walls.quad([pit.x1, floorY, pit.z0], [pit.x1, floorY, pit.z1], [pit.x1, H, pit.z1], [pit.x1, H, pit.z0], undefined, dark);
    chip.add(mesh(walls.build(), wallMaterial));
    chip.add(mesh(sub.build(), bodyMaterial));
    chip.add(mesh(frame.build(), bodyMaterial));
    for (const kind of kinds) {
      if (tops[kind].vertexCount > 0) chip.add(mesh(tops[kind].build(), topMaterial(kind)));
    }
    const gridLook: PhysicalParams = { color: 0x666e7c, vertexColors: true, metalness: 1, roughness: 0.7, envMapIntensity: 0.85 };
    chip.add(mesh(grid.build(), pbr(gridLook)));

    // the lid over the open array: its cells, strap rows and the power straps crossing it are the
    // only parts that ever fade
    const lidMesh = (b: Builder, material: THREE.MeshStandardMaterial, order: number) => {
      const m = mesh(b.build(), material);
      m.renderOrder = order;
      chip.add(m);
      lids.push({ mesh: m, material, env: material.envMapIntensity, roughness: material.roughness, coat: material instanceof THREE.MeshPhysicalMaterial ? material.clearcoat : 0 });
    };
    lidMesh(lidTops.array, topMaterial('array', { transparent: true }), 4);
    lidMesh(lidTops.strap, topMaterial('strap', { transparent: true }), 4.1);
    lidMesh(lidGrid, pbr({ ...gridLook, transparent: true }), 4.2);

    // pad ring: flat bond pads, no bumps
    const pads = new Builder();
    const P = L.PADS;
    for (let k = -(P.count - 1) / 2; k <= (P.count - 1) / 2; k++) {
      const t = k * P.pitch;
      const w = P.halfLength;
      const d = P.halfWidth;
      const r = P.at;
      pads.box(t - w, t + w, 0, 0.004, -r - d, -r + d, { chamfer: 0.002 });
      pads.box(t - w, t + w, 0, 0.004, r - d, r + d, { chamfer: 0.002 });
      pads.box(-r - d, -r + d, 0, 0.004, t - w, t + w, { chamfer: 0.002 });
      pads.box(r - d, r + d, 0, 0.004, t - w, t + w, { chamfer: 0.002 });
    }
    const bright = pbr({ color: 0x7a818d, metalness: 1, roughness: 0.5, envMapIntensity: 0.9 });
    chip.add(mesh(pads.build(), bright));

    // fine metal between the pads and the core: a seal ring and corner marks
    const ringBars = new Builder();
    const rr0 = 0.765;
    const rw = 0.004;
    ringBars.box(-rr0, rr0, 0, 0.004, -rr0 - rw, -rr0 + rw, { chamfer: 0.0015 });
    ringBars.box(-rr0, rr0, 0, 0.004, rr0 - rw, rr0 + rw, { chamfer: 0.0015 });
    ringBars.box(-rr0 - rw, -rr0 + rw, 0, 0.004, -rr0, rr0, { chamfer: 0.0015 });
    ringBars.box(rr0 - rw, rr0 + rw, 0, 0.004, -rr0, rr0, { chamfer: 0.0015 });
    for (const cx of [-1, 1]) {
      for (const cz of [-1, 1]) {
        const mx = cx * 0.815;
        const mz = cz * 0.815;
        ringBars.box(mx - 0.02, mx + 0.02, 0, 0.004, mz - 0.004, mz + 0.004, { chamfer: 0.0015 });
        ringBars.box(mx - 0.004, mx + 0.004, 0, 0.004, mz - 0.02, mz + 0.02, { chamfer: 0.0015 });
      }
    }
    chip.add(mesh(ringBars.build(), bright));

    // soft light spilling from under the die, so its outline reads against the dark page
    const under = mesh(new THREE.PlaneGeometry(4.4, 4.4), underglow);
    under.rotation.x = -Math.PI / 2;
    under.position.y = -L.CHIP_THICKNESS - 0.004;
    under.renderOrder = 2;
    chip.add(under);

    // a read on the large macro: one word line out from the spine, bit lines down to the sense amplifiers
    const hm = L.HERO_MACRO;
    const senseBand = hm.regions.filter((r) => r.kind === 'sense')[0];
    const access = keep(
      accessMaterial(
        glow,
        {
          left: [hm.cells[0].x0, hm.cells[0].x1],
          right: [hm.cells[1].x0, hm.cells[1].x1],
          sense: [senseBand.z0, senseBand.z1],
          colPitch: L.COL_PITCH,
          rowPitch: L.ROW_PITCH,
          mux: hm.spec.mux,
        },
        macroAccess,
      ),
    );
    const sheet = new Builder();
    // above every part, below the top of the power straps, which therefore cross over it
    face(sheet, hm.outline, H + 0.0055, 0, 0, 1, 1);
    const accessMesh = mesh(sheet.build(), access);
    accessMesh.renderOrder = 5;
    chip.add(accessMesh);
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
  const setLid = (opacity: number) => {
    const o = Math.min(1, Math.max(0, opacity));
    if (o === lastLid) return;
    lastLid = o;
    for (const lid of lids) {
      lid.mesh.visible = o > 0.002;
      lid.material.opacity = o;
      // A light mirrored in the lid is many times brighter than white, so it would outlast the fade
      // as a pale ghost over the array: the lid turns matt and loses its reflections well before it
      // loses its body.
      lid.material.envMapIntensity = lid.env * o * o * o;
      lid.material.roughness = 1 - (1 - lid.roughness) * o * o * o;
      // (never quite zero: a material with and without a clear coat are two shader programs)
      if (lid.coat > 0) (lid.material as THREE.MeshPhysicalMaterial).clearcoat = lid.coat * Math.max(0.001, o * o * o);
      lid.material.depthWrite = o > 0.98;
    }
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
    macroAccess,
    underglow: underglowLevel,
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
