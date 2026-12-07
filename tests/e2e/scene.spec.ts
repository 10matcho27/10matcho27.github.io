import { chromium, expect, test, type Page } from '@playwright/test';

const SCENE_COUNT = 4;

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

// Instant scroll: html has scroll-behavior: smooth.
async function scrollToScene(page: Page, n: number): Promise<void> {
  await page.evaluate((i) => {
    const scene = document.querySelector(`.scene[data-scene="${i}"]`);
    if (!scene) throw new Error(`scene ${i} missing`);
    window.scrollTo({ top: scene.getBoundingClientRect().top + window.scrollY, behavior: 'instant' });
  }, n);
}

function pinOpacity(page: Page, n: number): Promise<number> {
  return page
    .locator(`.scene[data-scene="${n}"] .pin`)
    .evaluate((el) => Number(getComputedStyle(el).opacity));
}

// Share of pixels with any channel above 48, decoded by the browser's own PNG decoder.
// The cut sits above the backdrop glow behind the subject, so only lit geometry counts.
function litRatio(page: Page, pngBase64: string): Promise<number> {
  return page.evaluate(async (base64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${base64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, c.width, c.height).data;
    let lit = 0;
    for (let i = 0; i < data.length; i += 4) if (Math.max(data[i], data[i + 1], data[i + 2]) > 48) lit++;
    return lit / (c.width * c.height);
  }, pngBase64);
}

async function expectAnimated(page: Page): Promise<void> {
  await expect(page.locator('#scene-canvas')).toBeVisible();
  await expect(page.locator('.scroll-story')).not.toHaveClass(/\bis-still\b/);
}

// The canvas fades in once the renderer has drawn its first frame; `is-live` marks that moment.
async function waitForFirstFrame(page: Page): Promise<void> {
  await expect(page.locator('.scroll-story')).toHaveClass(/\bis-live\b/, { timeout: 15000 });
}

async function expectStillMode(page: Page): Promise<void> {
  await expect(page.locator('#scene-canvas')).toBeHidden();
  const stills = page.locator('.scene-still svg');
  await expect(stills).toHaveCount(SCENE_COUNT);
  for (let i = 0; i < SCENE_COUNT; i++) await expect(stills.nth(i)).toBeVisible();
}

async function expectAllCopyVisible(page: Page): Promise<void> {
  await expect(page.locator('h1')).toHaveText('Ryo Takamatsu');
  for (let n = 0; n < SCENE_COUNT; n++) {
    const pin = page.locator(`.scene[data-scene="${n}"] .pin`);
    await expect(pin).toBeVisible();
    for (const child of await pin.locator('.box > *').all()) await expect(child).toBeVisible();
    expect(await pinOpacity(page, n)).toBe(1);
  }
}

// Loads the page, checks the first scene is really lit, then visits every scene.
async function drawsScene(page: Page, path: string, serialCompile = false): Promise<void> {
  const errors = collectErrors(page);
  if (serialCompile) {
    // browsers without this extension compile shaders on the main thread
    await page.addInitScript(() => {
      const original = WebGL2RenderingContext.prototype.getExtension;
      WebGL2RenderingContext.prototype.getExtension = function (this: WebGL2RenderingContext, name: string) {
        return name === 'KHR_parallel_shader_compile' ? null : original.call(this, name);
      } as typeof original;
    });
  }
  await page.goto(path);
  await waitForFirstFrame(page);
  await page.waitForTimeout(1200); // the 0.9 s fade-in

  // Hide everything but the canvas, then compare against the same shot with the canvas hidden too.
  await page.addStyleTag({
    content: 'body * { visibility: hidden !important; } #scene-canvas { visibility: visible !important; }',
  });
  const size = page.viewportSize();
  if (!size) throw new Error('no viewport');
  const clip = { x: 0, y: 0, width: size.width, height: size.height };
  const lit = (await page.screenshot({ clip })).toString('base64');
  await page.addStyleTag({ content: '#scene-canvas { visibility: hidden !important; }' });
  const dark = (await page.screenshot({ clip })).toString('base64');

  expect(await litRatio(page, dark)).toBeLessThan(0.001);
  // the wafer alone fills the lower part of the first screen
  expect(await litRatio(page, lit)).toBeGreaterThanOrEqual(0.05);

  // every scene gets drawn at least once: a shader that fails to link logs an error and ends the scene
  for (let n = 1; n < SCENE_COUNT; n++) {
    await scrollToScene(page, n);
    // a few frames, however long each one takes
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          let left = 4;
          const tick = () => (--left > 0 ? requestAnimationFrame(tick) : resolve());
          requestAnimationFrame(tick);
        }),
    );
  }
  // the canvas is hidden by the style above, so ask the page instead
  await expect(page.locator('.scroll-story')).not.toHaveClass(/\bis-still\b/);
  expect(errors).toEqual([]);
}

test.describe('scroll scene', () => {
  // The test machines draw with software GL, which the page puts on its lightest tier. Pin the other
  // two as well, or their render targets, post passes and materials would never run here.
  for (const [tier, path, serialCompile] of [
    ['its own tier', '/', false],
    ['the high tier', '/?quality=high', false],
    ['the medium tier', '/?quality=medium', false],
    ['the high tier with serial shader compiling', '/?quality=high', true],
  ] as const) {
    test(`draws the 3D scene on ${tier} without console errors`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'desktop check');
      test.slow(path !== '/', 'full post-processing on software GL');
      await drawsScene(page, path, serialCompile);
    });
  }

  test('scene text follows the scroll position', async ({ page }) => {
    await page.goto('/');
    await scrollToScene(page, 2);
    await expect.poll(() => pinOpacity(page, 2)).toBeGreaterThanOrEqual(0.9);
    await expect.poll(() => pinOpacity(page, 0)).toBeLessThanOrEqual(0.1);
  });

  test('keeps scene 2 on screen when the orientation changes', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'sets its own viewport sizes');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await expectAnimated(page);
    await scrollToScene(page, 2);
    await expect.poll(() => pinOpacity(page, 2)).toBeGreaterThanOrEqual(0.9);

    await page.setViewportSize({ width: 800, height: 1280 });
    await page.waitForTimeout(500);
    expect(await pinOpacity(page, 2)).toBeGreaterThanOrEqual(0.9);
    await expectAnimated(page); // the renderer survived the resize
  });

  test('falls back to the still drawings when the GL context is lost', async ({ page }) => {
    const exceptions: string[] = [];
    page.on('pageerror', (error) => exceptions.push(error.message));
    await page.goto('/');
    await waitForFirstFrame(page);
    // lose it mid-story, where the scroll has faded the first scene's text out
    await scrollToScene(page, 2);
    await expect.poll(() => pinOpacity(page, 0)).toBeLessThanOrEqual(0.1);
    await page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('#scene-canvas');
      const lose = canvas?.getContext('webgl2')?.getExtension('WEBGL_lose_context');
      if (!lose) throw new Error('cannot lose the context');
      lose.loseContext();
    });
    await expect(page.locator('.scroll-story')).toHaveClass(/\bis-still\b/);
    await expectStillMode(page);
    await expectAllCopyVisible(page);
    expect(exceptions).toEqual([]);
  });

  test('falls back to the still drawings without float render targets', async ({ page }) => {
    const exceptions: string[] = [];
    page.on('pageerror', (error) => exceptions.push(error.message));
    await page.addInitScript(() => {
      const original = WebGL2RenderingContext.prototype.getExtension;
      WebGL2RenderingContext.prototype.getExtension = function (this: WebGL2RenderingContext, name: string) {
        return /^EXT_color_buffer_(half_)?float$/.test(name) ? null : original.call(this, name);
      } as typeof original;
    });
    await page.goto('/');
    await expect(page.locator('.scroll-story')).toHaveClass(/\bis-still\b/);
    await expectStillMode(page);
    await expectAllCopyVisible(page);
    expect(exceptions).toEqual([]);
  });

  test('falls back to the still drawings when a shader does not link', async ({ page }) => {
    const exceptions: string[] = [];
    page.on('pageerror', (error) => exceptions.push(error.message));
    await page.addInitScript(() => {
      const original = WebGL2RenderingContext.prototype.getProgramParameter;
      WebGL2RenderingContext.prototype.getProgramParameter = function (this: WebGL2RenderingContext, program: WebGLProgram, name: number) {
        return name === this.LINK_STATUS ? false : original.call(this, program, name);
      };
    });
    await page.goto('/');
    await expect(page.locator('.scroll-story')).toHaveClass(/\bis-still\b/);
    await expectStillMode(page);
    await expectAllCopyVisible(page);
    expect(exceptions).toEqual([]);
  });

  test('says what it is drawing with ?debug=1, and only then', async ({ page }) => {
    await page.goto('/');
    await expectAnimated(page);
    await expect(page.locator('[data-scene-debug]')).toHaveCount(0);

    await page.goto('/?debug=1');
    await expectAnimated(page);
    const readout = page.locator('[data-scene-debug]');
    await expect(readout).toHaveText(/tier (high|medium|low)\s+level \d+ (full|plain|bare)/);
    await expect(readout).toHaveText(/pixel ratio \d\.\d\d of \d\.\d\d\s+canvas \d+x\d+/);
    await expect(readout).toHaveText(/frame (measuring|[\d.]+ ms)/);
    await expect(readout).toHaveText(/gl \S+/);
    // it never covers the page for a pointer
    expect(await readout.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none');
  });

  test('starts no coarser than one drawing pixel per CSS pixel', async ({ page }) => {
    // software GL gets the lightest tier here; even that one must not start on an upscaled canvas
    await page.goto('/?debug=1');
    await expectAnimated(page);
    await waitForFirstFrame(page);
    const readout = page.locator('[data-scene-debug]');
    await expect(readout).toHaveText(/pixel ratio \d\.\d\d/); // not "scene: starting" any more
    const text = (await readout.textContent()) ?? '';
    const ratio = Number(/pixel ratio (\d\.\d\d)/.exec(text)?.[1]);
    expect(ratio).toBeGreaterThanOrEqual(1);
    const canvas = await page.locator('#scene-canvas').evaluate((el: HTMLCanvasElement) => ({
      width: el.width,
      height: el.height,
      cssWidth: el.clientWidth,
      cssHeight: el.clientHeight,
    }));
    expect(canvas.width).toBeGreaterThanOrEqual(canvas.cssWidth - 1);
    expect(canvas.height).toBeGreaterThanOrEqual(canvas.cssHeight - 1);
  });

  test('falls back to the still drawings when frames stay far too slow @perf', async ({ page }) => {
    // every frame costs 90 ms, as on software GL with a slow CPU: no level can hold 20 fps
    await page.addInitScript(() => {
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (cb) =>
        raf((t) => {
          const until = performance.now() + 90;
          while (performance.now() < until);
          cb(t);
        });
    });
    await page.goto('/');
    await expect(page.locator('.scroll-story')).toHaveClass(/\bis-still\b/, { timeout: 90_000 });
    await expectStillMode(page);
    await expectAllCopyVisible(page);
  });

  test('keeps up a frame rate while scrolling at 390px @perf', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.waitForTimeout(1000);
    await expectAnimated(page);
    await waitForFirstFrame(page); // measure the scene being drawn, not the wait for it

    const average = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const last = document.querySelector('.scene[data-scene="3"]');
          const end = last ? last.getBoundingClientRect().top + window.scrollY : 3000;
          const step = end / 60;
          let y = 0;
          let dir = 1;
          const timer = setInterval(() => {
            y += dir * step;
            if (y >= end) {
              y = end;
              dir = -1;
            } else if (y <= 0) {
              y = 0;
              dir = 1;
            }
            window.scrollTo({ top: y, behavior: 'instant' });
          }, 16);
          const stamps: number[] = [];
          const tick = (t: number) => {
            stamps.push(t);
            if (t - stamps[0] < 5000) {
              requestAnimationFrame(tick);
              return;
            }
            clearInterval(timer);
            resolve((stamps[stamps.length - 1] - stamps[0]) / (stamps.length - 1));
          };
          requestAnimationFrame(tick);
        }),
    );
    expect(average).toBeLessThan(34);
    await expectAnimated(page); // or the number above timed the still drawings
  });
});

test.describe('scroll scene with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('shows the still drawings and every line of copy', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await expectStillMode(page);
    await expectAllCopyVisible(page);
    await scrollToScene(page, 2);
    await page.waitForTimeout(300);
    expect(await pinOpacity(page, 0)).toBe(1);
    expect(errors).toEqual([]);
  });
});

test('falls back to the still drawings without WebGL', async ({}, testInfo) => {
  const browser = await chromium.launch({ args: ['--disable-gpu', '--disable-webgl', '--disable-webgl2'] });
  try {
    const page = await browser.newPage({
      baseURL: testInfo.project.use.baseURL ?? 'http://localhost:4321',
      viewport: testInfo.project.use.viewport ?? { width: 1280, height: 800 },
    });
    const exceptions: string[] = [];
    page.on('pageerror', (error) => exceptions.push(error.message));
    await page.goto('/');
    await expect(page.locator('.scroll-story')).toHaveClass(/\bis-still\b/);
    await expectStillMode(page);
    await expectAllCopyVisible(page);
    expect(exceptions).toEqual([]);
  } finally {
    await browser.close();
  }
});
