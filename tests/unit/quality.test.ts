import { describe, expect, it } from 'vitest';
import { LEVELS, LEVEL_ZERO, POST_BUDGET, START_LEVEL, pickTier, postMemory, resolveLevel, sameLevel, softwareGpu, strongGpu, type Machine } from '../../src/scene/quality';

// Renderer strings as browsers report them (WEBGL_debug_renderer_info).
const STRONG = [
  'ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Laptop GPU (0x000028E0) Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 2080 Ti/PCIe/SSE2, OpenGL 4.5.0)',
  'ANGLE (NVIDIA, NVIDIA GeForce RTX 5090 Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (NVIDIA, NVIDIA GeForce GTX 1080 Ti Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (NVIDIA, NVIDIA RTX A4000 Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (NVIDIA, NVIDIA Quadro RTX 5000 Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (AMD, AMD Radeon RX 6700 XT Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (AMD, AMD Radeon RX 7900 XTX (radeonsi, navi31, LLVM 17.0.6, DRM 3.57), OpenGL 4.6)',
  'ANGLE (AMD, AMD Radeon RX 5700 XT Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (AMD, AMD Radeon RX 9070 XT Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (Intel, Intel(R) Arc(TM) A770 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (Intel, Intel(R) Arc(TM) B580 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)',
  'ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Max, Unspecified Version)',
  'ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Ultra, Unspecified Version)',
];

// Capable of the high tier, not evidently of more.
const ORDINARY = [
  'ANGLE (NVIDIA, NVIDIA GeForce RTX 3050 Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (NVIDIA, NVIDIA GeForce RTX 4050 Laptop GPU Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (NVIDIA, NVIDIA GeForce GTX 1650 Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (NVIDIA, NVIDIA GeForce GTX 1060 6GB Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (NVIDIA, NVIDIA GeForce MX450 Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (NVIDIA, NVIDIA RTX A2000 Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (AMD, AMD Radeon RX 580 Series Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (AMD, AMD Radeon RX 6500 XT Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (AMD, AMD Radeon RX 5600 XT Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (AMD, AMD Radeon(TM) 780M Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (Intel, Intel(R) UHD Graphics 630 Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (Intel, Intel(R) Arc(TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (Intel, Intel(R) Arc(TM) 140V GPU (16GB) Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (Intel, Intel(R) Arc(TM) A380 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)',
  'ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)',
  // masked, or rounded to a family by the browser
  'Apple GPU',
  'Apple M1, or similar',
  'GeForce GTX 980, or similar',
  'Radeon R9 200 Series, or similar',
  'ANGLE (NVIDIA, NVIDIA GeForce RTX 3080, or similar)',
  'Mozilla',
  'WebKit WebGL',
  '',
];

const PHONES = ['Adreno (TM) 750', 'Mali-G715-Immortalis MC11', 'Apple A17 Pro GPU', 'PowerVR Rogue GE8320', 'ANGLE (Samsung Xclipse 940) on Vulkan 1.3.264'];

const SOFTWARE = [
  'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
  'llvmpipe (LLVM 15.0.7, 256 bits)',
  'ANGLE (Mesa, llvmpipe (LLVM 17.0.6 256 bits), OpenGL 4.5)',
  'Microsoft Basic Render Driver',
  'Google SwiftShader',
];

const desk = (gpu: string, over: Partial<Machine> = {}): Machine => ({ gpu, width: 1920, coarse: false, cores: 16, memory: 8, ...over });

describe('the quality tier a machine starts on', () => {
  it('is ultra only where the renderer string names a strong GPU', () => {
    for (const gpu of STRONG) {
      expect(strongGpu(gpu), gpu).toBe(true);
      expect(pickTier(desk(gpu)), gpu).toBe('ultra');
    }
  });
  it('is high for every other GPU, known or not', () => {
    for (const gpu of ORDINARY) {
      expect(strongGpu(gpu), gpu).toBe(false);
      expect(pickTier(desk(gpu)), gpu).toBe('high');
    }
  });
  it('is never ultra on a phone or a tablet, whatever the string says', () => {
    for (const gpu of PHONES) {
      expect(strongGpu(gpu), gpu).toBe(false);
      expect(pickTier({ gpu, width: 390, coarse: true, cores: 8, memory: 8 }), gpu).toBe('medium');
    }
    const strong = STRONG[0];
    // narrow, a finger for a pointer, few cores, little memory: each alone is enough
    expect(pickTier(desk(strong, { width: 820 }))).toBe('medium');
    expect(pickTier(desk(strong, { coarse: true }))).toBe('medium');
    expect(pickTier(desk(strong, { cores: 4 }))).toBe('medium');
    expect(pickTier(desk(strong, { memory: 4 }))).toBe('medium');
    // an iPad reports a masked string and a coarse pointer
    expect(pickTier({ gpu: 'Apple GPU', width: 1366, coarse: true })).toBe('medium');
  });
  it('is low on software GL', () => {
    for (const gpu of SOFTWARE) {
      expect(softwareGpu(gpu), gpu).toBe(true);
      expect(strongGpu(gpu), gpu).toBe(false);
      expect(pickTier(desk(gpu)), gpu).toBe('low');
    }
  });
  it('does not need the numbers a browser may withhold', () => {
    expect(pickTier({ gpu: STRONG[0], width: 1920, coarse: false })).toBe('ultra');
    expect(pickTier({ gpu: '', width: 1920, coarse: false })).toBe('high');
  });
});

// Screens as [name, CSS width, CSS height, device pixel ratio].
const SCREENS: [string, number, number, number][] = [
  ['1080p', 1920, 1080, 1],
  ['1440p', 2560, 1440, 1],
  ['4K at 100%', 3840, 2160, 1],
  ['4K at 150%', 2560, 1440, 1.5],
  ['4K at 200%', 1920, 1080, 2],
  ['Retina 5K', 2560, 1440, 2],
  ['MacBook Pro 16', 1728, 1117, 2],
  ['ultrawide', 3440, 1440, 1],
  ['6K at 200%', 3008, 1692, 2],
];
const MB = 1e6;

describe('the render levels', () => {
  it('keep the high tier where it was: its best level is level 0', () => {
    expect(START_LEVEL.high).toBe(LEVEL_ZERO);
    expect(START_LEVEL.ultra).toBe(0);
    expect(START_LEVEL.medium).toBeGreaterThan(START_LEVEL.high);
    expect(START_LEVEL.low).toBeGreaterThan(START_LEVEL.medium);
    expect(LEVELS[START_LEVEL.low].mode).toBe('bare');
    // only the ultra tier's levels supersample
    LEVELS.forEach((level, i) => expect(Boolean(level.over), `level ${i}`).toBe(i < LEVEL_ZERO));
    const high = resolveLevel(LEVELS[LEVEL_ZERO], 1920, 1080, 1);
    expect(high).toMatchObject({ mode: 'full', pr: 1, scene: 1, samples: 4 });
  });
  it('supersample a screen of ordinary density, and add less where the screen is dense already', () => {
    const top = LEVELS[0];
    expect(resolveLevel(top, 1920, 1080, 1)).toMatchObject({ pr: 1, scene: 2, samples: 2 });
    expect(resolveLevel(top, 2560, 1440, 1)).toMatchObject({ pr: 1, scene: 2, samples: 0 });
    expect(resolveLevel(top, 1728, 1117, 2)).toMatchObject({ pr: 2, scene: 2.5, samples: 0 });
    // below four rendered pixels to one shown, two samples count for more than the last extra pixels
    expect(resolveLevel(LEVELS[1], 2560, 1440, 1)).toMatchObject({ pr: 1, scene: 1.5, samples: 2 });
    expect(resolveLevel(top, 3840, 2160, 1)).toMatchObject({ pr: 1, scene: 1, samples: 2 });
    const wide = resolveLevel(top, 3440, 1440, 1);
    expect(wide).toMatchObject({ pr: 1, samples: 2 });
    expect(wide.scene).toBeGreaterThan(1.3);
    // a 5K screen is drawn at its own pixels, which the high tier does not reach
    const five = resolveLevel(top, 2560, 1440, 2);
    expect(five.pr).toBe(2);
    expect(five.scene).toBe(2);
    expect(resolveLevel(LEVELS[LEVEL_ZERO], 2560, 1440, 2).pr).toBeLessThan(1.5);
  });
  it('never draw fewer pixels than the canvas has, nor more than the budget', () => {
    for (const [name, w, h, dpr] of SCREENS) {
      LEVELS.forEach((level, i) => {
        const r = resolveLevel(level, w, h, dpr);
        const label = `${name}, level ${i - LEVEL_ZERO}`;
        expect(r.scene, label).toBeGreaterThanOrEqual(r.pr);
        if (r.mode !== 'bare') expect(w * h * r.scene * r.scene, label).toBeLessThanOrEqual((level.over ? POST_BUDGET.superPixels : POST_BUDGET.pixels) * 1.0001);
        if (!level.over) expect(r.scene, label).toBe(r.pr);
      });
    }
  });
  it('step down from the ultra levels into the high tier\'s without a level that changes nothing', () => {
    for (const [name, w, h, dpr] of SCREENS) {
      const at = LEVELS.map((level) => resolveLevel(level, w, h, dpr));
      // samples of the scene to each CSS pixel: more on the first ultra level than on the high
      // tier's best, and never fewer on the second
      const samples = (i: number) => at[i].scene * at[i].scene * Math.max(1, at[i].samples);
      expect(at[0].scene, name).toBeGreaterThan(at[LEVEL_ZERO].scene);
      expect(samples(0), name).toBeGreaterThanOrEqual(samples(LEVEL_ZERO));
      expect(samples(1), name).toBeGreaterThanOrEqual(samples(LEVEL_ZERO));
      expect(at[1].scene, name).toBeGreaterThanOrEqual(at[LEVEL_ZERO].scene);
      expect(at[0].scene, name).toBeGreaterThanOrEqual(at[1].scene);
      expect(sameLevel(at[0], at[LEVEL_ZERO]), name).toBe(false);
      // and the canvas itself is never smaller than the high tier's
      expect(at[0].pr, name).toBeGreaterThanOrEqual(at[LEVEL_ZERO].pr - 1e-9);
    }
  });
});

describe('the memory the render targets take', () => {
  const worst = (w: number, h: number, dpr: number, from: number, occlusion: boolean) =>
    Math.max(...LEVELS.slice(from).map((level) => postMemory(level, w, h, dpr, occlusion)));
  it('adds up a level by hand', () => {
    // 1080p, the high tier's best: canvas 8 B/px, target 12 + 4 x 12 B/px, bloom 7.33 B/px
    expect(postMemory(LEVELS[LEVEL_ZERO], 1920, 1080, 1, false) / (1920 * 1080)).toBeCloseTo(8 + 60 + 22 / 3, 6);
    // a bare level is the canvas alone
    expect(postMemory(LEVELS[LEVELS.length - 2], 1920, 1080, 1, false)).toBe(1920 * 1080 * 8);
  });
  it('stays under a fixed ceiling on the ultra tier, on a 4K and on a 5K screen', () => {
    const fourK = Math.max(worst(3840, 2160, 1, 0, true), worst(1920, 1080, 2, 0, true), worst(2560, 1440, 1.5, 0, true));
    const fiveK = worst(2560, 1440, 2, 0, true);
    // the figures the report states: 4K 442 MB, 5K 433 MB
    expect(Math.round(fourK / MB)).toBe(442);
    expect(Math.round(fiveK / MB)).toBe(433);
  });
  it('stays under 480 MB on any screen, at any level of any tier', () => {
    for (const [name, w, h, dpr] of SCREENS) {
      expect(worst(w, h, dpr, 0, true) / MB, `${name}, ultra`).toBeLessThan(480);
      expect(worst(w, h, dpr, LEVEL_ZERO, false) / MB, `${name}, high`).toBeLessThan(400);
    }
    // a huge window too
    expect(worst(5120, 2880, 2, 0, true) / MB).toBeLessThan(480);
    expect(worst(7680, 4320, 1, 0, true) / MB).toBeLessThan(480);
  });
});
