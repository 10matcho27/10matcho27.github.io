// Ambient occlusion for the ultra tier: where surfaces meet (a block on the die, a via under a
// wire, the die on the wafer) the corner between them is a little darker, as it is under any real
// light. Worked out from the depth buffer alone, at half the canvas's size each way; the grade pass
// smooths it and lays it over the picture. It only ever darkens.
import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';

const TAPS = 12;

export class OcclusionPass extends Pass {
  /** Red is the light that is left (1: all of it), green the distance from the camera. */
  readonly target: THREE.WebGLRenderTarget;
  private material: THREE.ShaderMaterial;
  private quad: FullScreenQuad;

  /** `reach` is the radius looked at around a point, as a share of the camera's distance to its subject. */
  constructor(
    private camera: THREE.PerspectiveCamera,
    private reach: number,
  ) {
    super();
    this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tDepth: { value: null },
        uProjInv: { value: new THREE.Matrix4() },
        uTexel: { value: new THREE.Vector2(1, 1) },
        /** x: radius in view units, y: half the projection's vertical scale, z: aspect, w: the camera's distance to its subject */
        uShape: { value: new THREE.Vector4(1, 1, 1, 1) },
      },
      defines: { TAPS },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDepth;
        uniform mat4 uProjInv;
        uniform vec2 uTexel;
        uniform vec4 uShape;
        varying vec2 vUv;
        // where the surface at a pixel is, in the camera's space
        vec3 eye(vec2 uv) {
          float d = texture2D(tDepth, uv).x;
          vec4 p = uProjInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
          return p.xyz / p.w;
        }
        void main() {
          if (texture2D(tDepth, vUv).x > 0.99999) {
            // nothing there
            gl_FragColor = vec4(1.0, 1000.0, 0.0, 1.0);
            return;
          }
          vec3 p = eye(vUv);
          // the surface's direction from its neighbours, taking each way the side that does not
          // cross an edge
          vec3 r = eye(vUv + vec2(uTexel.x, 0.0)) - p;
          vec3 l = p - eye(vUv - vec2(uTexel.x, 0.0));
          vec3 u = eye(vUv + vec2(0.0, uTexel.y)) - p;
          vec3 d = p - eye(vUv - vec2(0.0, uTexel.y));
          vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
          // the radius on screen in viewport heights, kept between two texels and a small patch,
          // and what that comes to in view units
          float reach = clamp(uShape.x * uShape.y / -p.z, 2.0 * uTexel.y, 0.1);
          float radius = reach * -p.z / uShape.y;
          // the taps' spiral is turned by one of sixteen angles, in a 4 x 4 pattern that the grade
          // pass averages away again
          vec2 cell = mod(floor(gl_FragCoord.xy), 4.0);
          float turn = mod((cell.x + cell.y * 4.0) * 7.0, 16.0) * 0.3927;
          float sum = 0.0;
          for (int i = 0; i < TAPS; i++) {
            float k = (float(i) + 0.5) / float(TAPS);
            float a = float(i) * 2.39996 + turn;
            vec2 o = vec2(cos(a), sin(a)) * reach * sqrt(k);
            o.x /= uShape.z;
            vec3 v = (eye(vUv + o) - p) / radius;
            float dd = dot(v, v);
            // what rises above the surface near by shades it; what is far, or level with it, does not
            sum += max(dot(v, n) - 0.08, 0.0) / (dd + 0.05) * (1.0 - smoothstep(0.5, 1.3, dd));
          }
          // only the subject: what lies well behind it is in the fog, and too far for its depth to
          // tell a corner from a slope
          float near = 1.0 - smoothstep(1.25, 1.7, -p.z / uShape.w);
          gl_FragColor = vec4(1.0 - near * clamp(sum * (3.2 / float(TAPS)), 0.0, 1.0), -p.z, 0.0, 1.0);
        }`,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
    // reads the scene's depth and writes its own target: the chain's buffers are left as they are
    this.needsSwap = false;
  }

  /** Size of the occlusion target in pixels. (The composer's own `setSize` is the scene's size.) */
  resize(width: number, height: number): void {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    this.target.setSize(w, h);
    (this.material.uniforms.uTexel.value as THREE.Vector2).set(1 / w, 1 / h);
  }

  render(renderer: THREE.WebGLRenderer, _writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    const u = this.material.uniforms;
    u.tDepth.value = readBuffer.depthTexture;
    (u.uProjInv.value as THREE.Matrix4).copy(this.camera.projectionMatrixInverse);
    // the camera's distance to its subject, which sets the scale of everything in view
    const distance = this.camera.position.length();
    (u.uShape.value as THREE.Vector4).set(this.reach * distance, this.camera.projectionMatrix.elements[5] * 0.5, this.target.width / this.target.height, distance);
    renderer.setRenderTarget(this.target);
    this.quad.render(renderer);
  }

  dispose(): void {
    this.target.dispose();
    this.material.dispose();
    this.quad.dispose();
  }
}
