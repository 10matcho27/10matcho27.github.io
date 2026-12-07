// Emissive activity layered onto the PBR materials (and two small custom materials): the probe line
// on the wafer, word-line and bit-line activity in the cell array, pulses along wires and routes.
import * as THREE from 'three';
import { CELL_D, CELL_W } from './layout';

export interface GlowUniforms {
  uTime: { value: number };
  /** Accent colour, linear. */
  uGlow: { value: THREE.Color };
  /** Wafer probe line: x position across the wafer (-1..1), y intensity, zw sweep direction. */
  uScan: { value: THREE.Vector4 };
  /** Cell array access: x row z, y cycle 0..1, z seed, w word-line envelope. */
  uAccess: { value: THREE.Vector4 };
  /** Pulses along wires: x speed, y period, z intensity, w tail falloff. */
  uPulse: { value: THREE.Vector4 };
  /** Lit island of the cell array: xy centre (array x, z), z radius, w feather. */
  uSpot: { value: THREE.Vector4 };
  /** Back light for the wafer's diffraction streak: xyz direction toward the light in view space, w strength. */
  uRim: { value: THREE.Vector4 };
  /** Whether the selected word line lights its surroundings (left out of the cheapest tier). */
  spill: boolean;
}

export function glowUniforms(accent: THREE.Color, spill = true): GlowUniforms {
  return {
    uTime: { value: 0 },
    uGlow: { value: accent.clone() },
    uScan: { value: new THREE.Vector4(0, 0, 1, 0) },
    uAccess: { value: new THREE.Vector4(0, 0, 0, 0) },
    uPulse: { value: new THREE.Vector4(0.8, 6, 1.35, 4.2) },
    uSpot: { value: new THREE.Vector4(0, 0, 100, 1) },
    uRim: { value: new THREE.Vector4(0, 1, 0, 0) },
    spill,
  };
}

export type GlowMode = 'scan' | 'cell' | 'row' | 'bitline' | 'pulse';

const f = (n: number) => n.toFixed(5);

const VERT_PARS: Record<GlowMode, string> = {
  scan: 'varying vec3 vGratingX;\nvarying vec3 vGratingZ;',
  cell: 'varying vec3 vCell;',
  row: 'varying vec3 vCell;',
  bitline: 'varying vec3 vCell;',
  pulse: 'attribute vec4 aPulse;\nattribute vec2 aSpan;\nvarying float vS;\nvarying vec4 vPulse;',
};

const CELL_POSITION = /* glsl */ `
#ifdef USE_INSTANCING
  vCell = (instanceMatrix * vec4(transformed, 1.0)).xyz;
#else
  vCell = transformed;
#endif`;

const VERT_MAIN: Record<GlowMode, string> = {
  // the die grid runs along the wafer's own x and z
  scan: 'vGratingX = normalize(normalMatrix * vec3(1.0, 0.0, 0.0));\nvGratingZ = normalize(normalMatrix * vec3(0.0, 0.0, 1.0));',
  cell: CELL_POSITION,
  row: CELL_POSITION,
  bitline: CELL_POSITION,
  pulse: /* glsl */ `
  vS = mix(aPulse.x, aPulse.y, position.x + 0.5);
  vPulse = vec4(aPulse.z, aPulse.w, aSpan);`,
};

const FRAG_PARS: Record<GlowMode, string> = {
  scan: /* glsl */ `uniform vec3 uGlow;
uniform vec4 uScan;
uniform vec4 uRim;
uniform float uGain;
varying vec3 vGratingX;
varying vec3 vGratingZ;
// the fine repeating pattern on a wafer is a diffraction grating: along the line toward a light it
// splits the reflection into its colours
vec3 gratingOrders(float u, float across) {
  vec3 sum = vec3(0.0);
  for (int m = 1; m <= 2; m++) {
    float w = abs(u) * 4.2 / float(m) - 0.3; // 0..1 across the visible band
    vec3 c = clamp(vec3(1.5 - abs(4.0 * w - 3.0), 1.5 - abs(4.0 * w - 2.0), 1.5 - abs(4.0 * w - 1.0)), 0.0, 1.0);
    sum += c * smoothstep(0.0, 0.12, w) * smoothstep(1.0, 0.88, w) * (m == 1 ? 1.0 : 0.3);
  }
  return sum * exp(-across * across * 200.0);
}`,
  cell: 'uniform vec3 uGlow;\nuniform vec4 uAccess;\nuniform vec4 uSpot;\nvarying vec3 vCell;',
  row: 'uniform vec3 uGlow;\nuniform vec4 uAccess;\nuniform vec4 uSpot;\nuniform float uGain;\nvarying vec3 vCell;',
  bitline: 'uniform vec3 uGlow;\nuniform vec4 uAccess;\nuniform vec4 uSpot;\nuniform float uGain;\nvarying vec3 vCell;',
  pulse:
    'uniform vec3 uGlow;\nuniform vec4 uPulse;\nuniform float uTime;\nuniform float uGain;\nvarying float vS;\nvarying vec4 vPulse;',
};

// light from the selected word line spills onto whatever stands near it
const SPILL = /* glsl */ `
  {
    float sz = vCell.z - uAccess.x;
    totalEmissiveRadiance += uGlow * (exp(-sz * sz * 9.0) * uAccess.w * 0.07);
  }`;

const FRAG_MAIN: Record<GlowMode, string> = {
  // a bright line crossing the wafer with a wash trailing behind it; the dies answer by brightness
  scan: /* glsl */ `
  {
    float sd = dot(vMapUv - 0.5, uScan.zw) * 2.0 - uScan.x;
    float band = exp(-sd * sd * 1400.0) + 0.3 * exp(-sd * sd * 30.0) * step(sd, 0.0);
    float lum = dot(diffuseColor.rgb, vec3(0.3333));
    totalEmissiveRadiance += uGlow * (band * uScan.y * uGain * (0.12 + lum * 2.6));
    if (uRim.w > 0.0) {
      vec3 h = normalize(vViewPosition) + uRim.xyz;
      float hx = dot(h, vGratingX);
      float hz = dot(h, vGratingZ);
      totalEmissiveRadiance += (gratingOrders(hx, hz) + gratingOrders(hz, hx)) * (uRim.w * (0.25 + lum * 1.4));
      // and the light's own mirror image: a small glint
      totalEmissiveRadiance += vec3(0.85, 0.93, 1.0) * (exp(-(hx * hx + hz * hz) * 2200.0) * uRim.w * 1.0);
    }
  }`,
  cell: SPILL,
  // everything on the selected row lights with the word line: a hot flash that dies away quickly
  row: /* glsl */ `
  {
    float dz = abs(vCell.z - uAccess.x);
    float on = (1.0 - smoothstep(${f(CELL_D * 0.4)}, ${f(CELL_D * 0.5)}, dz)) * uAccess.w * uGain;
    totalEmissiveRadiance += uGlow * on + vec3(on * on * 0.06);
  }${SPILL}`,
  // about half the bit lines discharge: a head runs from the selected row toward the sense
  // amplifiers at +z, leaving a short tail
  bitline: /* glsl */ `
  {
    float lane = floor(vCell.x / ${f(CELL_W * 0.5)} + 256.0);
    float pick = step(0.76, fract(sin(lane * 12.9898 + uAccess.z * 78.233) * 43758.5453));
    float head = uAccess.x + max(0.0, uAccess.y - 0.05) * 7.0;
    float behind = head - vCell.z;
    float live = step(uAccess.x, vCell.z) * step(0.0, behind);
    float trail = live * exp(-behind * 3.6);
    float fade = 1.0 - smoothstep(0.6, 0.95, uAccess.y);
    float on = pick * trail * fade * uGain;
    totalEmissiveRadiance += uGlow * on + vec3(on * on * 0.075);
  }${SPILL}`,
  // a white-hot head with a short tail running along the wire's own path coordinate
  pulse: /* glsl */ `
  {
    float head = mod(uTime * uPulse.x + vPulse.x, uPulse.y);
    float behind = head - vS;
    float inside = step(vPulse.z, vS) * step(vS, vPulse.w);
    float trail = behind > 0.0 ? exp(-behind * uPulse.w) : exp(behind * 30.0);
    float on = trail * inside * vPulse.y * uPulse.z * uGain;
    totalEmissiveRadiance += uGlow * on + vec3(on * trail * trail * 0.19);
  }`,
};

type Shader = Parameters<THREE.Material['onBeforeCompile']>[0];

/** Adds a shader patch to a material; several can stack, each with its own part of the program key. */
export function addShaderHook(material: THREE.Material, key: string, patch: (shader: Shader) => void): void {
  const hooks = (material.userData.shaderHooks ??= []) as { key: string; patch: (shader: Shader) => void }[];
  hooks.push({ key, patch });
  material.onBeforeCompile = (shader) => {
    for (const hook of hooks) hook.patch(shader);
  };
  material.customProgramCacheKey = () => hooks.map((hook) => hook.key).join('|');
}

/** Adds one of the activity effects to a MeshStandardMaterial / MeshPhysicalMaterial. */
export function patchGlow(material: THREE.Material, mode: GlowMode, u: GlowUniforms, gain = 1): void {
  const uGain = { value: gain };
  addShaderHook(material, `glow-${mode}-${u.spill}`, (shader) => {
    shader.uniforms.uTime = u.uTime;
    shader.uniforms.uGlow = u.uGlow;
    shader.uniforms.uScan = u.uScan;
    shader.uniforms.uAccess = u.uAccess;
    shader.uniforms.uPulse = u.uPulse;
    shader.uniforms.uSpot = u.uSpot;
    shader.uniforms.uRim = u.uRim;
    shader.uniforms.uGain = uGain;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_PARS[mode]}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERT_MAIN[mode]}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_PARS[mode]}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${u.spill ? FRAG_MAIN[mode] : FRAG_MAIN[mode].replace(SPILL, '')}`);
    // the cell array is lit as an island that melts into the dark, instead of ending at hard edges
    if (mode === 'cell' || mode === 'row' || mode === 'bitline') {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>
        gl_FragColor.rgb *= 1.0 - smoothstep(uSpot.z, uSpot.z + uSpot.w, length(vCell.xz - uSpot.xy));`,
      );
    }
  });
  material.userData.glowGain = uGain;
}

/** Flat additive ribbons with travelling pulses: the signal routes on the die. */
export function ribbonMaterial(u: GlowUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uTime: u.uTime,
      uGlow: u.uGlow,
      uLevel: { value: new THREE.Vector4(0.14, 1.8, 0.5, 1) }, // base, pulse, speed, master
    },
    vertexShader: /* glsl */ `
      attribute float aS;
      attribute vec2 aRoute; // x: phase 0..1, y: path length
      varying float vS;
      varying vec2 vRoute;
      #include <fog_pars_vertex>
      void main() {
        vS = aS;
        vRoute = aRoute;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uGlow;
      uniform vec4 uLevel;
      uniform float uTime;
      varying float vS;
      varying vec2 vRoute;
      #include <fog_pars_fragment>
      void main() {
        float period = vRoute.y + 1.6;
        float head = mod(uTime * uLevel.z + vRoute.x * period, period);
        float behind = head - vS;
        float trail = behind > 0.0 ? exp(-behind * 7.0) : exp(behind * 60.0);
        vec3 c = uGlow * (uLevel.x + trail * uLevel.y) + vec3(trail * trail * uLevel.y * 0.35);
        gl_FragColor = vec4(c * uLevel.w, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

export interface DustShared {
  uTravel: { value: number };
  uViewHeight: { value: number };
}

/**
 * Fine dust: soft additive points drifting in a box around the stage. With `bokeh` the points are
 * the few motes close to the lens instead: large, faint, out-of-focus discs.
 */
export function dustMaterial(u: GlowUniforms, pixelRatio: { value: number }, shared: DustShared, bokeh = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    defines: bokeh ? { BOKEH: '' } : {},
    uniforms: {
      uTime: u.uTime,
      uGlow: u.uGlow,
      uPixelRatio: pixelRatio,
      uTravel: shared.uTravel,
      uBox: { value: bokeh ? new THREE.Vector3(5, 3, 5) : new THREE.Vector3(9, 5, 9) },
      uLevel: { value: 1 },
      uViewHeight: shared.uViewHeight,
    },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed; // xyz: position in the unit box, w: size and twinkle seed
      uniform float uTime;
      uniform float uTravel;
      uniform float uPixelRatio;
      uniform float uViewHeight;
      uniform vec3 uBox;
      varying float vAlpha;
      void main() {
        vec3 p = aSeed.xyz;
        p.y += uTime * (0.004 + aSeed.w * 0.006);
        p.x += sin(uTime * 0.11 + aSeed.w * 40.0) * 0.012;
        p.z += uTravel * (0.35 + aSeed.w * 0.5);
        p = (fract(p) - 0.5) * uBox;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float dist = -mv.z;
        float twinkle = 0.65 + 0.35 * sin(uTime * (0.6 + aSeed.w * 1.7) + aSeed.w * 90.0);
        #ifdef BOKEH
          // the closer to the lens, the larger and the fainter
          float size = (0.03 + aSeed.w * 0.03) * uViewHeight * projectionMatrix[1][1] * 0.5 / max(dist, 0.25);
          gl_PointSize = clamp(size, 6.0, 90.0) * uPixelRatio;
          vAlpha = (0.6 + 0.4 * twinkle) * smoothstep(0.25, 0.6, dist) * (1.0 - smoothstep(1.6, 3.2, dist)) * min(1.0, 22.0 / size);
        #else
          float size = (0.004 + aSeed.w * 0.009) * uViewHeight * projectionMatrix[1][1] * 0.5 / max(dist, 0.1);
          gl_PointSize = clamp(size, 1.0, 14.0) * uPixelRatio;
          // fade very near (out of focus, huge) and far (lost in the dark) dust
          vAlpha = twinkle * smoothstep(0.35, 1.4, dist) * (1.0 - smoothstep(4.5, 9.0, dist));
          vAlpha *= min(1.0, size);
        #endif
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uGlow;
      uniform float uLevel;
      varying float vAlpha;
      void main() {
        vec2 d = gl_PointCoord - 0.5;
        float r = dot(d, d) * 4.0;
        #ifdef BOKEH
          // a flat disc with a slightly brighter edge, like a defocused highlight
          float a = (1.0 - smoothstep(0.82, 1.0, r)) * (0.55 + 0.45 * smoothstep(0.5, 0.95, r)) * 0.07;
        #else
          float a = (1.0 - smoothstep(0.0, 1.0, r));
          a *= a;
        #endif
        vec3 c = mix(vec3(0.8, 0.9, 1.0), uGlow, 0.45) * (a * vAlpha * uLevel);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
}
