// Final grade: text scrim, vignette, tone mapping, colour space and film grain in one pass, plus the
// screen-space helpers used when there is no post-processing chain at all.
import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';

export interface GradeUniforms {
  /** Scrim box: centre and half size in viewport fractions, y up. */
  uScrim: { value: THREE.Vector4 };
  uAspect: { value: number };
  uScrimStrength: { value: number };
  uVignette: { value: number };
  uTime: { value: number };
  /** Second scrim box, for text that is still travelling to its place: centre, half size (y up). */
  uBand: { value: THREE.Vector4 };
  uBandStrength: { value: number };
  /** Lens: x focus distance, y sharp range either side of it, z falloff, w largest blur radius in viewport heights. */
  uLens: { value: THREE.Vector4 };
  /** Camera near and far planes, to read distances back from the depth buffer. */
  uClip: { value: THREE.Vector2 };
  /** Anamorphic streak: x strength, y half length in viewport widths. */
  uStreak: { value: THREE.Vector2 };
  /** Supersampling: x scene pixels per canvas pixel each way (1: none), yz a quarter of a canvas pixel. */
  uSuper: { value: THREE.Vector3 };
  /** Ambient occlusion (ultra tier): x strength, yz one texel of the occlusion target. */
  uOcclusion: { value: THREE.Vector3 };
}

export function gradeUniforms(): GradeUniforms {
  return {
    uScrim: { value: new THREE.Vector4(0.5, 0.5, 1, 1) },
    uScrimStrength: { value: 0 },
    uAspect: { value: 1 },
    uVignette: { value: 0.5 },
    uTime: { value: 0 },
    uBand: { value: new THREE.Vector4(0.5, 0.5, 1, 1) },
    uBandStrength: { value: 0 },
    uLens: { value: new THREE.Vector4(1, 1, 1, 0) },
    uClip: { value: new THREE.Vector2(0.1, 100) },
    uStreak: { value: new THREE.Vector2(0, 0.2) },
    uSuper: { value: new THREE.Vector3(1, 0, 0) },
    uOcclusion: { value: new THREE.Vector3(0, 1, 1) },
  };
}

// 1 where the image is kept, lower where it is dimmed for the text or toward the corners
const SHADE = /* glsl */ `
uniform vec4 uScrim;
uniform float uScrimStrength;
uniform float uVignette;
uniform float uAspect;
uniform vec4 uBand;
uniform float uBandStrength;
float shade(vec2 uv) {
  // distance outside the text box, in viewport heights; the scrim feathers out over 0.16
  vec2 q = max(abs(uv - uScrim.xy) - uScrim.zw, 0.0);
  q.x *= uAspect;
  float scrim = uScrimStrength * (1.0 - smoothstep(0.0, 0.16, length(q)));
  vec2 b = max(abs(uv - uBand.xy) - uBand.zw, 0.0);
  b.x *= uAspect;
  float band = uBandStrength * (1.0 - smoothstep(0.0, 0.16, length(b)));
  vec2 c = uv - 0.5;
  float vig = smoothstep(0.32, 0.92, length(c));
  return (1.0 - max(scrim, band)) * (1.0 - uVignette * vig);
}`;

const FULLSCREEN_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

/** Last pass of the chain: grades the HDR image and writes display colour to the canvas. */
export class GradePass extends Pass {
  readonly material: THREE.ShaderMaterial;
  private quad: FullScreenQuad;

  /**
   * `resolve` takes a supersampled scene down to the canvas (see `uSuper`); `occlusion` is the
   * texture of the ultra tier's occlusion pass (ao.ts).
   */
  constructor(
    u: GradeUniforms,
    options: { aberration: number; grain: number; blurTaps: number; streakTaps: number; fxaa?: boolean; resolve?: boolean; occlusion?: THREE.Texture | null },
  ) {
    super();
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uScrim: u.uScrim,
        uScrimStrength: u.uScrimStrength,
        uAspect: u.uAspect,
        uVignette: u.uVignette,
        uTime: u.uTime,
        uBand: u.uBand,
        uBandStrength: u.uBandStrength,
        tDepth: { value: null },
        uLens: u.uLens,
        uClip: u.uClip,
        uStreak: u.uStreak,
        uTexel: { value: new THREE.Vector2(1, 1) },
        uAberration: { value: options.aberration },
        uGrain: { value: options.grain },
        uSuper: u.uSuper,
        uOcclusion: u.uOcclusion,
        tOcclusion: { value: options.occlusion ?? null },
      },
      defines: {
        ...(options.aberration > 0 ? { ABERRATION: '' } : {}),
        ...(options.blurTaps > 0 ? { BLUR_TAPS: Math.min(16, options.blurTaps) } : {}),
        ...(options.streakTaps > 0 ? { STREAK_TAPS: options.streakTaps } : {}),
        ...(options.fxaa ? { FXAA: '' } : {}),
        ...(options.resolve ? { RESOLVE: '' } : {}),
        ...(options.occlusion ? { OCCLUSION: '' } : {}),
      },
      vertexShader: FULLSCREEN_VERTEX,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform float uTime;
        uniform float uAberration;
        uniform float uGrain;
        varying vec2 vUv;
        ${SHADE}
        float hash12(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }
        uniform sampler2D tDepth;
        uniform vec4 uLens;
        uniform vec2 uClip;
        uniform vec2 uStreak;
        // distance from the camera of what a depth value stands for
        float distanceAt(float depth) {
          float z = depth * 2.0 - 1.0;
          return 2.0 * uClip.x * uClip.y / (uClip.y + uClip.x - z * (uClip.y - uClip.x));
        }
        // blur radius at a pixel, from how far its surface is from the focus distance
        float coc(vec2 uv) {
          float depth = texture2D(tDepth, uv).x;
          if (depth > 0.99999) return 0.0; // nothing there but the backdrop and dust: leave it alone
          return uLens.w * smoothstep(0.0, uLens.z, abs(distanceAt(depth) - uLens.x) - uLens.y);
        }
        #ifdef RESOLVE
          // A supersampled scene: four taps a quarter of a canvas pixel out cover the pixel. Each
          // counts by its own brightness, as the eye will see it after tone mapping, so one glint
          // does not swallow the three samples next to it and edges come out even.
          uniform vec3 uSuper;
          void gather(vec2 uv, inout vec3 sum, inout float total) {
            vec3 c = texture2D(tDiffuse, uv).rgb;
            float w = 1.0 / (1.0 + max(c.r, max(c.g, c.b)));
            sum += c * w;
            total += w;
          }
          vec3 pixel(vec2 uv) {
            if (uSuper.x <= 1.0) return texture2D(tDiffuse, uv).rgb;
            vec3 sum = vec3(0.0);
            float total = 0.0;
            gather(uv + uSuper.yz, sum, total);
            gather(uv - uSuper.yz, sum, total);
            gather(uv + vec2(uSuper.y, -uSuper.z), sum, total);
            gather(uv + vec2(-uSuper.y, uSuper.z), sum, total);
            return sum / total;
          }
        #else
          #define pixel(uv) texture2D(tDiffuse, uv).rgb
        #endif
        #ifdef OCCLUSION
          // The occlusion pass leaves a 4 x 4 pattern of noise: average the sixteen texels around
          // the pixel (four taps on their corners), trusting those at this pixel's own distance, so
          // nothing bleeds over an edge.
          uniform sampler2D tOcclusion;
          uniform vec3 uOcclusion;
          float occlusion(vec2 uv) {
            float depth = texture2D(tDepth, uv).x;
            if (depth > 0.99999 || uOcclusion.x <= 0.0) return 1.0;
            float dist = distanceAt(depth);
            vec2 corner = floor(uv / uOcclusion.yz + 0.5) * uOcclusion.yz;
            float sum = 0.0;
            float total = 0.0;
            for (int i = 0; i < 4; i++) {
              vec2 o = vec2(i < 2 ? -1.0 : 1.0, i == 0 || i == 2 ? -1.0 : 1.0);
              vec2 s = texture2D(tOcclusion, corner + o * uOcclusion.yz).rg;
              float w = max(1.0 - abs(s.g - dist) / (0.03 * dist), 0.001);
              sum += s.r * w;
              total += w;
            }
            return mix(1.0, sum / total, uOcclusion.x);
          }
        #endif
        #ifdef FXAA
          // Edge smoothing for targets without multisampling (FXAA, after T. Lottes). The image is
          // still HDR here, so it is compressed for the comparison and the blend and expanded again.
          uniform vec2 uTexel;
          vec3 squash(vec2 uv) {
            vec3 c = texture2D(tDiffuse, uv).rgb;
            return c / (1.0 + max(c.r, max(c.g, c.b)));
          }
          vec3 smoothEdges(vec2 uv) {
            const vec3 luma = vec3(0.299, 0.587, 0.114);
            vec3 m = squash(uv);
            float nw = dot(squash(uv + vec2(-1.0, -1.0) * uTexel), luma);
            float ne = dot(squash(uv + vec2(1.0, -1.0) * uTexel), luma);
            float sw = dot(squash(uv + vec2(-1.0, 1.0) * uTexel), luma);
            float se = dot(squash(uv + vec2(1.0, 1.0) * uTexel), luma);
            float mid = dot(m, luma);
            float lo = min(mid, min(min(nw, ne), min(sw, se)));
            float hi = max(mid, max(max(nw, ne), max(sw, se)));
            vec3 outc = m;
            if (hi - lo > max(0.012, hi * 0.1)) {
              vec2 dir = vec2(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se));
              float reduce = max((nw + ne + sw + se) * 0.03125, 0.0078125);
              dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + reduce), -8.0, 8.0) * uTexel;
              vec3 a = 0.5 * (squash(uv + dir * (1.0 / 3.0 - 0.5)) + squash(uv + dir * (2.0 / 3.0 - 0.5)));
              vec3 b = a * 0.5 + 0.25 * (squash(uv - dir * 0.5) + squash(uv + dir * 0.5));
              float lb = dot(b, luma);
              outc = lb < lo || lb > hi ? a : b;
            }
            return outc / max(1.0 - max(outc.r, max(outc.g, outc.b)), 0.004);
          }
        #endif
        vec3 scene(vec2 uv) {
          #if defined(FXAA)
            return smoothEdges(uv);
          #elif defined(ABERRATION)
            vec2 c = uv - 0.5;
            vec2 off = c * dot(c, c) * uAberration;
            return vec3(pixel(uv - off).r, pixel(uv).g, pixel(uv + off).b);
          #else
            return pixel(uv);
          #endif
        }
        void main() {
          float dither = hash12(gl_FragCoord.xy + fract(uTime * 3.0) * vec2(37.0, 91.0));
          vec3 col = scene(vUv);
          #ifdef BLUR_TAPS
            // depth of field: gather from a small disc, trusting taps that are themselves out of focus
            float r = coc(vUv);
            if (r > 0.0008) {
              // Out of focus, nothing is brighter than a soft white: a polished face mirroring a
              // studio light would otherwise spread into a flat pale blob.
              col = mix(col, min(col, vec3(1.3)), clamp((r - 0.0008) / 0.004, 0.0, 1.0));
              float a = dither * 6.2832;
              mat2 rot = mat2(cos(a), -sin(a), sin(a), cos(a));
              float total = 1.0;
              for (int i = 0; i < BLUR_TAPS; i++) {
                float k = (float(i) + 0.5) / float(BLUR_TAPS);
                float t = float(i) * 2.39996;
                vec2 o = rot * (vec2(cos(t), sin(t)) * sqrt(k) * r);
                o.x /= uAspect;
                float w = clamp(coc(vUv + o) / r, 0.1, 1.0);
                col += min(texture2D(tDiffuse, vUv + o).rgb, vec3(1.3)) * w;
                total += w;
              }
              col /= total;
            }
          #endif
          #ifdef OCCLUSION
            col *= occlusion(vUv);
          #endif
          #ifdef STREAK_TAPS
            // anamorphic streak: only what is brighter than white bleeds sideways
            if (uStreak.x > 0.0) {
              vec3 st = vec3(0.0);
              float span = uStreak.y / float(STREAK_TAPS);
              for (int i = 0; i < STREAK_TAPS; i++) {
                float d = (float(i) + dither) * span;
                float w = exp(-d * d / (uStreak.y * uStreak.y * 0.16));
                st += w * (clamp(texture2D(tDiffuse, vUv + vec2(d, 0.0)).rgb - 1.0, 0.0, 2.5) + clamp(texture2D(tDiffuse, vUv - vec2(d, 0.0)).rgb - 1.0, 0.0, 2.5));
              }
              col += st * vec3(0.3, 0.62, 1.0) * (uStreak.x / float(STREAK_TAPS));
            }
          #endif
          // behind the text the scrim also caps highlights, or anything brighter than white would
          // shine straight through it
          float sh = shade(vUv);
          col = min(col, vec3(mix(60.0, 0.9, clamp((1.0 - sh) * 1.6, 0.0, 1.0)))) * sh;
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          float n = hash12(gl_FragCoord.xy + fract(uTime * 7.0) * vec2(113.0, 71.0)) - 0.5;
          gl_FragColor.rgb += n * uGrain * (0.35 + 0.65 * smoothstep(0.0, 0.25, dot(gl_FragColor.rgb, vec3(0.3333))));
        }`,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
    // the last pass reads and never writes a buffer: without a swap the composer's second target is
    // never rendered to, so it never takes memory
    this.needsSwap = false;
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    this.material.uniforms.tDiffuse.value = readBuffer.texture;
    this.material.uniforms.tDepth.value = readBuffer.depthTexture;
    if (this.renderToScreen) {
      renderer.setRenderTarget(null);
    } else {
      renderer.setRenderTarget(writeBuffer);
      if (this.clear) renderer.clear();
    }
    this.quad.render(renderer);
  }

  setSize(width: number, height: number): void {
    (this.material.uniforms.uTexel.value as THREE.Vector2).set(1 / Math.max(1, width), 1 / Math.max(1, height));
  }

  dispose(): void {
    this.material.dispose();
    this.quad.dispose();
  }
}

/** Without a post chain the same scrim and vignette are a black quad blended over the frame. */
export function shadeOverlay(u: GradeUniforms): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uScrim: u.uScrim,
      uScrimStrength: u.uScrimStrength,
      uAspect: u.uAspect,
      uVignette: u.uVignette,
      uBand: u.uBand,
      uBandStrength: u.uBandStrength,
    },
    vertexShader: FULLSCREEN_VERTEX,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      ${SHADE}
      void main() {
        gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0 - shade(vUv));
      }`,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 100;
  return mesh;
}

/** What sits behind the subject: a faint glow, tight around it. Nothing else is lit in the air. */
export interface Backdrop {
  mesh: THREE.Mesh;
  center: THREE.Vector2;
  level: { value: number };
  aspect: { value: number };
}

export function backdrop(accent: THREE.Color): Backdrop {
  const center = new THREE.Vector2(0.5, 0.5);
  const level = { value: 1 };
  const aspect = { value: 1 };
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uCenter: { value: center },
      uLevel: level,
      uAspect: aspect,
      uColor: { value: accent.clone() },
    },
    vertexShader: FULLSCREEN_VERTEX,
    fragmentShader: /* glsl */ `
      uniform vec2 uCenter;
      uniform float uLevel;
      uniform float uAspect;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        vec2 d = vUv - uCenter;
        d.x *= uAspect;
        float r = length(d);
        float g = exp(-r * r * 9.0);
        vec3 c = (uColor * 0.02 + vec3(0.004, 0.005, 0.007)) * g * uLevel;
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    depthTest: false,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -100;
  return { mesh, center, level, aspect };
}
