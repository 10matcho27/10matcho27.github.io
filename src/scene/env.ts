// Procedural studio lighting: a dark room with soft boxes and strip lights. For GPUs it is computed
// into a small HDR equirectangular texture and prefiltered for image-based lighting; for CPU
// rasterisers, where those texture lookups cost half the frame, the same room is evaluated in the
// material shaders instead. No downloaded assets.
import * as THREE from 'three';
import { addShaderHook } from './glow';

interface Panel {
  az: number; // degrees, atan2(z, x): 90 is toward the default camera, -90 behind the object
  el: number; // degrees above the horizon
  w: number; // full width in degrees of azimuth
  h: number; // full height in degrees of elevation
  tilt?: number; // degrees, rotation of the panel in the azimuth/elevation plane
  soft: number; // edge softness, 0..1 of the half size
  power: number;
  tint?: number; // 0 = neutral white, 1 = accent
}

// Top faces seen from the camera mirror the sky *behind* the object at about the camera's own
// elevation, so that is where the structure is: slanted strips that sweep across flat surfaces as
// the environment turns, over a faint gradient so nothing falls to dead black.
const PANELS: Panel[] = [
  { az: -90, el: 70, w: 150, h: 30, soft: 0.9, power: 0.9 }, // overhead soft box
  { az: -98, el: 27, w: 64, h: 4.5, tilt: 14, soft: 0.5, power: 6.5 }, // main slanted strip
  { az: -52, el: 40, w: 46, h: 3.5, tilt: -20, soft: 0.5, power: 4.5, tint: 0.55 },
  { az: -140, el: 16, w: 50, h: 3, tilt: 8, soft: 0.6, power: 5, tint: 0.2 },
  { az: -88, el: 7, w: 170, h: 5, soft: 1, power: 1.6, tint: 0.5 }, // horizon glow behind
  { az: -84, el: 16, w: 80, h: 5, tilt: 11, soft: 0.8, power: 4.2, tint: 0.12 }, // low sheen for grazing views
  { az: 12, el: 24, w: 7, h: 62, tilt: 6, soft: 0.5, power: 5 }, // tall strip, right
  { az: 176, el: 20, w: 6, h: 56, tilt: -8, soft: 0.5, power: 4.5, tint: 0.75 }, // tall strip, left
  { az: 92, el: 46, w: 80, h: 20, soft: 0.9, power: 0.8 }, // front fill above the camera
  { az: 60, el: 12, w: 26, h: 3.5, tilt: -10, soft: 0.6, power: 3, tint: 0.3 },
];

function smooth(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * How much of a panel shows in a direction. `spread` (degrees) is the blur of a rough surface's
 * reflection: the panel looks larger, softer and dimmer by the same measure.
 */
function panelWeight(p: Panel, az: number, el: number, spread = 0): number {
  let da = az - p.az;
  da -= Math.round(da / 360) * 360;
  // shrink azimuth differences toward the pole so panels keep their shape
  da *= Math.cos((el * Math.PI) / 180);
  const de = el - p.el;
  const t = ((p.tilt ?? 0) * Math.PI) / 180;
  const halfW = p.w / 2 + spread;
  const halfH = p.h / 2 + spread;
  const u = Math.abs(da * Math.cos(t) + de * Math.sin(t)) / halfW;
  const v = Math.abs(-da * Math.sin(t) + de * Math.cos(t)) / halfH;
  const soft = Math.max(0.02, p.soft);
  const su = Math.min(1, Math.max(0.02, (soft * p.w * 0.5 + spread) / halfW));
  const sv = Math.min(1, Math.max(0.02, (soft * p.h * 0.5 + spread) / halfH));
  const dim = (p.w * p.h * 0.25) / (halfW * halfH);
  return (1 - smooth(1 - su, 1 + su * 0.2, u)) * (1 - smooth(1 - sv, 1 + sv * 0.2, v)) * dim;
}

/** The panels' light from one direction (degrees), linear RGB, without the room's faint base. */
function panelLight(az: number, el: number, accent: THREE.Color, spread = 0): [number, number, number] {
  let r = 0;
  let g = 0;
  let b = 0;
  // nothing shines from below the floor line
  const floor = spread > 0 ? smooth(-8 - spread, -4, el) : el > -6 ? 1 : 0;
  if (floor > 0) {
    for (const p of PANELS) {
      const w = panelWeight(p, az, el, spread) * floor;
      if (w <= 0) continue;
      const t = p.tint ?? 0;
      r += w * p.power * (1 - t + t * accent.r);
      g += w * p.power * (1 - t + t * accent.g);
      b += w * p.power * (1 - t + t * accent.b);
    }
  }
  return [r, g, b];
}

/** Light arriving from one direction of the studio (degrees), linear RGB. */
function studioLight(az: number, el: number, accent: THREE.Color): [number, number, number] {
  // base: faint cool gradient, slightly brighter toward the horizon behind the object
  const up = Math.max(0, el) / 90;
  const down = Math.max(0, -el) / 90;
  const base = 0.012 * (1 - up) * (1 - down * 0.9) + 0.005 * up;
  const [r, g, b] = panelLight(az, el, accent);
  return [r + base * 0.8, g + base * 0.95, b + base * 1.25];
}

/** Equirectangular HDR studio, 256 × 128, as half floats (filterable everywhere WebGL2 runs). */
export function studioTexture(accent: THREE.Color): THREE.DataTexture {
  const W = 256;
  const H = 128;
  const data = new Uint16Array(W * H * 4);
  const one = THREE.DataUtils.toHalfFloat(1);
  for (let y = 0; y < H; y++) {
    const el = ((y + 0.5) / H - 0.5) * 180; // row 0 is straight down
    for (let x = 0; x < W; x++) {
      const az = ((x + 0.5) / W - 0.5) * 360;
      const [r, g, b] = studioLight(az, el, accent);
      const o = (y * W + x) * 4;
      data[o] = THREE.DataUtils.toHalfFloat(Math.min(r, 60));
      data[o + 1] = THREE.DataUtils.toHalfFloat(Math.min(g, 60));
      data[o + 2] = THREE.DataUtils.toHalfFloat(Math.min(b, 60));
      data[o + 3] = one;
    }
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** Prefiltered environment for PBR materials. The caller disposes the returned render target. */
export function studioEnvironment(renderer: THREE.WebGLRenderer, accent: THREE.Color): THREE.WebGLRenderTarget {
  const source = studioTexture(accent);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromEquirectangular(source);
  pmrem.dispose();
  source.dispose();
  return target;
}

// ------------------------------------------------------------------ the same studio, in the shader

/** Blur steps of the reflection map: spread in degrees of step i is 1.5 * (2.4^i - 1). */
const MAP_STEPS = 5;
const MAP_SIZE = 160;
const MAP_RANGE = 16; // brightest value the map can hold

export interface StudioUniforms {
  /** Cosine and sine of the studio's turn about the vertical axis. */
  uStudioTurn: { value: THREE.Vector2 };
  /** Light falling on a surface that faces +x, -x, +y, -y, +z, -z. */
  uStudioAmbient: { value: THREE.Vector3[] };
  /** The panels as seen in reflections, one octahedral tile per blur step. */
  uStudioMap: { value: THREE.DataTexture };
  dispose(): void;
}

/**
 * The panels in an 8-bit map: MAP_STEPS octahedral tiles side by side, each blurred a step further.
 * One flat lookup per tile, where the prefiltered cube map costs a CPU rasteriser far more.
 */
function studioMap(accent: THREE.Color): THREE.DataTexture {
  const N = MAP_SIZE;
  const data = new Uint8Array(N * MAP_STEPS * N * 4);
  const code = (v: number) => Math.round(Math.sqrt(Math.min(1, v / MAP_RANGE)) * 255);
  for (let step = 0; step < MAP_STEPS; step++) {
    const spread = 1.5 * (Math.pow(2.4, step) - 1);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        // octahedral unwrap with y up: the upper hemisphere is the inner diamond
        let px = ((x + 0.5) / N) * 2 - 1;
        let pz = ((y + 0.5) / N) * 2 - 1;
        const dy = 1 - Math.abs(px) - Math.abs(pz);
        if (dy < 0) {
          const ox = (1 - Math.abs(pz)) * Math.sign(px || 1);
          pz = (1 - Math.abs(px)) * Math.sign(pz || 1);
          px = ox;
        }
        const len = Math.hypot(px, dy, pz);
        const el = (Math.asin(dy / len) * 180) / Math.PI;
        const az = (Math.atan2(pz, px) * 180) / Math.PI;
        const [r, g, b] = panelLight(az, el, accent, spread);
        const o = (y * N * MAP_STEPS + step * N + x) * 4;
        data[o] = code(r);
        data[o + 1] = code(g);
        data[o + 2] = code(b);
        data[o + 3] = 255;
      }
    }
  }
  const tex = new THREE.DataTexture(data, N * MAP_STEPS, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.NoColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export function studioUniforms(accent: THREE.Color): StudioUniforms {
  // diffuse light by direction: the studio integrated over the hemisphere of each axis
  const axes = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ];
  const ambient = axes.map(() => new THREE.Vector3());
  const W = 96;
  const H = 48;
  for (let y = 0; y < H; y++) {
    const el = ((y + 0.5) / H - 0.5) * 180;
    const elr = (el * Math.PI) / 180;
    const solid = Math.cos(elr) * (Math.PI / H) * ((2 * Math.PI) / W);
    for (let x = 0; x < W; x++) {
      const az = ((x + 0.5) / W - 0.5) * 360;
      const azr = (az * Math.PI) / 180;
      const [r, g, b] = studioLight(az, el, accent);
      const dir = [Math.cos(elr) * Math.cos(azr), Math.sin(elr), Math.cos(elr) * Math.sin(azr)];
      axes.forEach((axis, i) => {
        const facing = dir[0] * axis[0] + dir[1] * axis[1] + dir[2] * axis[2];
        if (facing > 0) ambient[i].add(new THREE.Vector3(r, g, b).multiplyScalar(facing * solid));
      });
    }
  }
  const map = studioMap(accent);
  return {
    uStudioTurn: { value: new THREE.Vector2(1, 0) },
    uStudioAmbient: { value: ambient },
    uStudioMap: { value: map },
    dispose: () => map.dispose(),
  };
}

const n4 = (n: number) => n.toFixed(5);

const STUDIO_PARS = /* glsl */ `
uniform vec2 uStudioTurn;
uniform vec3 uStudioAmbient[6];
uniform sampler2D uStudioMap;
uniform float uStudioGain;
uniform float uStudioStep;
vec3 studioSky(vec3 d, float roughness) {
  // octahedral unwrap, y up
  vec3 a = abs(d);
  vec2 p = d.xz / (a.x + a.y + a.z);
  if (d.y < 0.0) p = (1.0 - abs(p.yx)) * vec2(p.x >= 0.0 ? 1.0 : -1.0, p.y >= 0.0 ? 1.0 : -1.0);
  vec2 uv = clamp(p * 0.5 + 0.5, ${n4(0.5 / MAP_SIZE)}, ${n4(1 - 0.5 / MAP_SIZE)});
  #ifdef STUDIO_FIXED_STEP
    // one roughness for the whole material: its nearest blur step, one lookup
    vec3 c = texture2D(uStudioMap, vec2((uStudioStep + uv.x) * ${n4(1 / MAP_STEPS)}, uv.y)).rgb;
  #else
    // blur step from the spread of the reflection, about 90 degrees times roughness squared
    float lv = clamp(log2(roughness * roughness * 60.0 + 1.0) * ${n4(1 / Math.log2(2.4))}, 0.0, ${n4(MAP_STEPS - 1)});
    float i = min(floor(lv), ${n4(MAP_STEPS - 2)});
    vec3 c = mix(
      texture2D(uStudioMap, vec2((i + uv.x) * ${n4(1 / MAP_STEPS)}, uv.y)).rgb,
      texture2D(uStudioMap, vec2((i + 1.0 + uv.x) * ${n4(1 / MAP_STEPS)}, uv.y)).rgb,
      lv - i);
  #endif
  float up = max(d.y, 0.0);
  float down = max(-d.y, 0.0);
  return c * c * ${n4(MAP_RANGE)} + (0.012 * (1.0 - up) * (1.0 - down * 0.9) + 0.005 * up) * vec3(0.8, 0.95, 1.25);
}
vec3 studioTurned(vec3 d) {
  return vec3(d.x * uStudioTurn.x - d.z * uStudioTurn.y, d.y, d.x * uStudioTurn.y + d.z * uStudioTurn.x);
}
vec3 studioRadiance(vec3 viewDir, vec3 normal, float roughness) {
  vec3 r = reflect(-viewDir, normal);
  r = normalize(mix(r, normal, roughness * roughness * roughness * roughness));
  r = studioTurned(transformDirectionByInverseViewMatrix(r, viewMatrix));
  return studioSky(r, roughness) * uStudioGain;
}
// how much of the surroundings a surface mirrors at this angle and roughness (after B. Karis)
vec3 studioReflectance(vec3 f0, float roughness, float nv) {
  vec4 r = roughness * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
  float a = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
  vec2 ab = vec2(-1.04, 1.04) * a + r.zw;
  return f0 * ab.x + ab.y;
}
vec3 studioIrradiance(vec3 normal) {
  vec3 n = studioTurned(transformNormalByInverseViewMatrix(normal, viewMatrix));
  vec3 n2 = n * n;
  return (n2.x * (n.x >= 0.0 ? uStudioAmbient[0] : uStudioAmbient[1]) + n2.y * (n.y >= 0.0 ? uStudioAmbient[2] : uStudioAmbient[3]) + n2.z * (n.z >= 0.0 ? uStudioAmbient[4] : uStudioAmbient[5])) * uStudioGain;
}`;

/**
 * Lights a MeshStandardMaterial from the studio without an environment map. The material's
 * `envMapIntensity` keeps its meaning.
 */
export function patchStudio(material: THREE.MeshStandardMaterial, u: StudioUniforms): void {
  const gain = {
    get value() {
      return material.envMapIntensity;
    },
  };
  // without a roughness map the blur step is known up front
  const fixed = !material.roughnessMap;
  const step = {
    get value() {
      const lv = Math.log2(material.roughness * material.roughness * 60 + 1) / Math.log2(2.4);
      return Math.min(MAP_STEPS - 1, Math.max(0, Math.round(lv)));
    },
  };
  // a pure metal has no diffuse part to light
  const metal = material.metalness >= 1 && !material.metalnessMap;
  material.defines = { ...material.defines, ...(fixed ? { STUDIO_FIXED_STEP: '' } : {}), ...(metal ? { STUDIO_METAL: '' } : {}) };
  addShaderHook(material, `studio${fixed ? '-fixed' : ''}${metal ? '-metal' : ''}`, (shader) => {
    shader.uniforms.uStudioStep = step;
    shader.uniforms.uStudioTurn = u.uStudioTurn;
    shader.uniforms.uStudioAmbient = u.uStudioAmbient;
    shader.uniforms.uStudioMap = u.uStudioMap;
    shader.uniforms.uStudioGain = gain;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${STUDIO_PARS}`)
      // added straight to the reflected light: three's own indirect path (a lookup table and a
      // multiple-scattering term per pixel) is too much for a CPU rasteriser
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        reflectedLight.indirectSpecular += studioRadiance(geometryViewDir, geometryNormal, material.roughness) * studioReflectance(material.specularColorBlended, material.roughness, saturate(dot(geometryNormal, geometryViewDir)));
        #ifndef STUDIO_METAL
          reflectedLight.indirectDiffuse += material.diffuseContribution * studioIrradiance(geometryNormal) * RECIPROCAL_PI;
        #endif`,
      );
  });
}
