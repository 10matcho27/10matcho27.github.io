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
async function waitForFirstFrame(page: Page, timeout = 15_000): Promise<void> {
  await expect(page.locator('.scroll-story')).toHaveClass(/\bis-live\b/, { timeout });
}

async function expectStillMode(page: Page): Promise<void> {
  await expect(page.locator('#scene-canvas')).toBeHidden();
  const stills = page.locator('.scene-still svg');
  await expect(stills).toHaveCount(SCENE_COUNT);
  for (let i = 0; i < SCENE_COUNT; i++) await expect(stills.nth(i)).toBeVisible();
}

// The lite scene: frames taken of the 3D scene, drawn on a 2D canvas of its own.
const TOO_SLOW_KEY = 'scene-too-slow'; // where the page notes that the 3D scene was too slow

async function expectLite(page: Page): Promise<void> {
  await expect(page.locator('.scroll-story')).toHaveClass(/\bis-lite\b/, { timeout: 20_000 });
  await expect(page.locator('.scroll-story')).not.toHaveClass(/\bis-still\b/);
  await expect(page.locator('#scene-lite')).toBeVisible();
  await expect(page.locator('#scene-lite')).toHaveAttribute('data-frame', /^\d+(\+\d+)?$/);
  for (const still of await page.locator('.scene-still').all()) await expect(still).toBeHidden();
}

// Share of the lite canvas's own pixels with any channel above 48.
function liteLit(page: Page): Promise<number> {
  return page.locator('#scene-lite').evaluate((el) => {
    const canvas = el as HTMLCanvasElement;
    const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    let lit = 0;
    for (let i = 0; i < data.length; i += 4) if (Math.max(data[i], data[i + 1], data[i + 2]) > 48) lit++;
    return lit / (canvas.width * canvas.height);
  });
}

const liteFrame = (page: Page) => page.locator('#scene-lite').getAttribute('data-frame');

// The 3D renderer and three.js are one chunk, fetched only when the live scene starts.
function watchRenderer(page: Page): string[] {
  const requested: string[] = [];
  page.on('request', (request) => {
    if (/\/renderer\.[^/]*\.js(\?|$)/.test(request.url())) requested.push(request.url());
  });
  return requested;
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
async function drawsScene(page: Page, path: string, serialCompile = false, firstFrame = 15_000, frames = 4): Promise<void> {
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
  await waitForFirstFrame(page, firstFrame);
  await page.waitForTimeout(1200); // the 0.9 s fade-in

  // Hide everything but the canvas, then compare against the same shot with the canvas hidden too.
  await page.addStyleTag({
    content: 'body * { visibility: hidden !important; } #scene-canvas { visibility: visible !important; }',
  });
  const size = page.viewportSize();
  if (!size) throw new Error('no viewport');
  const clip = { x: 0, y: 0, width: size.width, height: size.height };
  const lit = (await page.screenshot({ clip })).toString('base64');
  const hidden = await page.addStyleTag({ content: '#scene-canvas { visibility: hidden !important; }' });
  const dark = (await page.screenshot({ clip })).toString('base64');
  // Show it again: frames of a hidden canvas are never presented, so nothing holds the page back
  // from queueing them, and on software GL the browser is then busy with them long after this test.
  await hidden.evaluate((el) => (el as Element).remove());

  expect(await litRatio(page, dark)).toBeLessThan(0.001);
  // the wafer alone fills the lower part of the first screen
  expect(await litRatio(page, lit)).toBeGreaterThanOrEqual(0.05);

  // every scene gets drawn at least once: a shader that fails to link logs an error and ends the scene
  for (let n = 1; n < SCENE_COUNT; n++) {
    await scrollToScene(page, n);
    // a few frames, however long each one takes
    await page.evaluate(
      (count) =>
        new Promise<void>((resolve) => {
          let left = count;
          const tick = () => (--left > 0 ? requestAnimationFrame(tick) : resolve());
          requestAnimationFrame(tick);
        }),
      frames,
    );
  }
  await expectAnimated(page);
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

  test('draws the 3D scene on the ultra tier without console errors', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'desktop check');
    test.setTimeout(180_000); // supersampling and full post-processing on software GL: seconds a frame
    await page.setViewportSize({ width: 1280, height: 800 });
    await drawsScene(page, '/?quality=ultra&debug=1', false, 60_000, 2);
    // twice the screen's pixels each way, brought down to the canvas, which stays at the screen's own
    const readout = page.locator('[data-scene-debug]');
    await expect(readout).toHaveText(/tier ultra\s+level -2 full x2\.00 msaa4 \(pinned\)/);
    await expect(readout).toHaveText(/pixel ratio 1\.00 of 1\.00\s+canvas 1280x800/);
  });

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

  test('goes on with the lite scene when the GL context is lost', async ({ page }) => {
    const exceptions: string[] = [];
    page.on('pageerror', (error) => exceptions.push(error.message));
    await page.goto('/');
    await waitForFirstFrame(page);
    // lose it mid-story, where the scroll has faded the first scene's text out
    await scrollToScene(page, 2);
    await expect.poll(() => pinOpacity(page, 0)).toBeLessThanOrEqual(0.1);
    const y = await page.evaluate(() => window.scrollY);
    await page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('#scene-canvas');
      const lose = canvas?.getContext('webgl2')?.getExtension('WEBGL_lose_context');
      if (!lose) throw new Error('cannot lose the context');
      lose.loseContext();
    });
    await expectLite(page);
    // the story is where it was: same scroll position, same text, and the cell array behind it
    expect(await page.evaluate(() => window.scrollY)).toBe(y);
    expect(await pinOpacity(page, 2)).toBeGreaterThanOrEqual(0.9);
    expect(await pinOpacity(page, 0)).toBeLessThanOrEqual(0.1);
    expect(await liteLit(page)).toBeGreaterThan(0.02);
    // the 3D canvas is gone once the lite one has faded in over it
    await expect(page.locator('.scroll-story')).not.toHaveClass(/\bis-live\b/);
    expect(exceptions).toEqual([]);
  });

  test('shows the lite scene without float render targets', async ({ page }) => {
    const exceptions: string[] = [];
    page.on('pageerror', (error) => exceptions.push(error.message));
    await page.addInitScript(() => {
      const original = WebGL2RenderingContext.prototype.getExtension;
      WebGL2RenderingContext.prototype.getExtension = function (this: WebGL2RenderingContext, name: string) {
        return /^EXT_color_buffer_(half_)?float$/.test(name) ? null : original.call(this, name);
      } as typeof original;
    });
    await page.goto('/');
    await expectLite(page);
    expect(await liteLit(page)).toBeGreaterThanOrEqual(0.05);
    expect(exceptions).toEqual([]);
  });

  test('shows the lite scene when a shader does not link', async ({ page }) => {
    const exceptions: string[] = [];
    page.on('pageerror', (error) => exceptions.push(error.message));
    await page.addInitScript(() => {
      const original = WebGL2RenderingContext.prototype.getProgramParameter;
      WebGL2RenderingContext.prototype.getProgramParameter = function (this: WebGL2RenderingContext, program: WebGLProgram, name: number) {
        return name === this.LINK_STATUS ? false : original.call(this, program, name);
      };
    });
    await page.goto('/');
    await expectLite(page);
    expect(await liteLit(page)).toBeGreaterThanOrEqual(0.05);
    expect(exceptions).toEqual([]);
  });

  test('the lite scene draws its frames and follows the scroll, without the 3D renderer', async ({ page }, testInfo) => {
    const errors = collectErrors(page);
    const renderer = watchRenderer(page);
    const frames: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/scene-lite/')) frames.push(request.url());
    });
    await page.goto('/?quality=lite');
    await expectLite(page);
    await expect(page.locator('.scroll-story')).not.toHaveClass(/\bis-live\b/);
    // the wafer fills the lower part of the first screen, as in the 3D scene
    expect(await liteLit(page)).toBeGreaterThanOrEqual(0.05);
    const set = testInfo.project.name === 'mobile' ? 'tall' : 'wide';
    await expect(page.locator('#scene-lite')).toHaveAttribute('data-set', set);
    expect(frames.length).toBeGreaterThan(0);
    for (const url of frames) expect(url).toContain(`/scene-lite/${set}/`);

    // each scene has its own frames, and its text
    const seen = [await liteFrame(page)];
    for (let n = 1; n < SCENE_COUNT; n++) {
      await scrollToScene(page, n);
      await expect.poll(() => pinOpacity(page, n)).toBeGreaterThanOrEqual(0.9);
      await expect.poll(() => liteFrame(page)).not.toBe(seen[n - 1]);
      seen.push(await liteFrame(page));
      expect(await liteLit(page)).toBeGreaterThan(0.004);
    }
    expect(new Set(seen).size).toBe(SCENE_COUNT);
    // between two scenes the frames either side of the scroll position are blended, and once the
    // scroll rests the picture settles on one of the two. (A frame that is not decoded yet is stood
    // in for by its neighbour, so the scroll first goes there and rests, then moves a little.)
    await page.evaluate(() => {
      const scene = document.querySelector<HTMLElement>('.scene[data-scene="1"]')!;
      // not the middle of the transition, which is a frame's own position
      window.scrollTo({ top: scene.getBoundingClientRect().top + window.scrollY + scene.offsetHeight * 0.47, behavior: 'instant' });
    });
    await expect(async () => {
      await expect.poll(() => liteFrame(page)).toMatch(/^\d+$/);
      const history = await page.evaluate(
        () =>
          new Promise<string[]>((resolve) => {
            const canvas = document.querySelector<HTMLCanvasElement>('#scene-lite')!;
            const seen: string[] = [];
            const done = () => {
              observer.disconnect();
              resolve(seen);
            };
            const observer = new MutationObserver(() => {
              const frame = canvas.dataset.frame ?? '';
              seen.push(frame);
              if (seen.length > 1 && !frame.includes('+')) done();
            });
            observer.observe(canvas, { attributes: true, attributeFilter: ['data-frame'] });
            window.scrollBy({ top: 2, behavior: 'instant' });
            setTimeout(done, 3000);
          }),
      );
      const blend = history.find((frame) => frame.includes('+')) ?? '';
      expect(blend).toMatch(/^\d+\+\d+$/);
      const [a, b] = blend.split('+').map(Number);
      expect(b).toBe(a + 1);
      expect([a, b]).toContain(Number(history[history.length - 1]));
    }).toPass({ timeout: 20_000 });

    expect(renderer).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('the lite scene takes the frames that suit the window', async ({ page }, testInfo) => {
    const errors = collectErrors(page);
    await page.goto('/?quality=lite');
    await expectLite(page);
    const canvas = page.locator('#scene-lite');
    const own = testInfo.project.name === 'mobile' ? 'tall' : 'wide';
    const original = page.viewportSize()!;
    await expect(canvas).toHaveAttribute('data-set', own);
    const shape = () => canvas.evaluate((el: HTMLCanvasElement) => el.width / el.height);
    // a phone held upright gets the tall frames, a window the wide ones
    for (const [set, size] of [
      [own === 'wide' ? 'tall' : 'wide', own === 'wide' ? { width: 390, height: 844 } : { width: 1280, height: 800 }],
      [own, original],
    ] as const) {
      await page.setViewportSize(size);
      await expect(canvas).toHaveAttribute('data-set', set);
      await expect.poll(shape).toBeCloseTo(set === 'wide' ? 1.6 : 390 / 844, 1);
      await expect(canvas).toHaveAttribute('data-frame', /^\d+$/);
      expect(await liteLit(page)).toBeGreaterThanOrEqual(0.05);
      // the frame covers the window, whatever its shape
      const box = await canvas.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right - window.innerWidth, bottom: r.bottom - window.innerHeight };
      });
      expect(box.left).toBeLessThanOrEqual(0.5);
      expect(box.top).toBeLessThanOrEqual(0.5);
      expect(box.right).toBeGreaterThanOrEqual(-0.5);
      expect(box.bottom).toBeGreaterThanOrEqual(-0.5);
    }
    // nothing is scrolled sideways by a frame wider than the window
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });

  test('the lite scene draws only when something changes', async ({ page }) => {
    await page.addInitScript(() => {
      const counts = { draws: 0 };
      (window as unknown as { liteDraws: typeof counts }).liteDraws = counts;
      const original = CanvasRenderingContext2D.prototype.drawImage;
      CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
        counts.draws++;
        return (original as (...a: unknown[]) => void).apply(this, args);
      } as typeof original;
    });
    const draws = () => page.evaluate(() => (window as unknown as { liteDraws: { draws: number } }).liteDraws.draws);
    await page.goto('/?quality=lite');
    await expectLite(page);
    await page.waitForLoadState('networkidle'); // a frame that arrives may be drawn
    await page.waitForTimeout(1200);
    const resting = await draws();
    expect(resting).toBeGreaterThan(0);
    await page.waitForTimeout(1000);
    expect(await draws()).toBe(resting);
    await page.mouse.wheel(0, 300);
    await expect.poll(draws).toBeGreaterThan(resting);
  });

  test('the text and the publication row work over the lite scene', async ({ page }) => {
    await page.goto('/?quality=lite');
    await expectLite(page);
    await expect(page.locator('h1')).toHaveText('Ryo Takamatsu');
    expect(await pinOpacity(page, 0)).toBe(1);
    await scrollToScene(page, 1);
    await expect.poll(() => pinOpacity(page, 1)).toBeGreaterThanOrEqual(0.9);
    await expect.poll(() => pinOpacity(page, 0)).toBeLessThanOrEqual(0.1);
    await scrollToScene(page, 3);
    await expect.poll(() => pinOpacity(page, 3)).toBeGreaterThanOrEqual(0.9);
    const scene = page.locator('.scene[data-scene="3"]');
    await expect(scene.locator('h2')).toBeInViewport({ ratio: 0.99 });
    await expect(scene.locator('.pub').first()).toBeInViewport({ ratio: 0.99 });
    await expect(scene.locator('[data-pubs-count]')).toHaveText('1 / 5');
    await scene.locator('[data-pubs-next]').click();
    await expect(scene.locator('[data-pubs-count]')).toHaveText('2 / 5');
    await expect(scene.locator('.pub').nth(1)).toBeInViewport({ ratio: 0.99 });
    // the row lies in the dimmed part of the picture: behind the card's title it is nearly black
    // (the frame as the page places it, under the shade's canvas)
    const behind = await page.evaluate(() => {
      const title = document.querySelectorAll('.scene[data-scene="3"] .pub-name')[1].getBoundingClientRect();
      const pixels = (id: string) => {
        const canvas = document.querySelector<HTMLCanvasElement>(id)!;
        const box = canvas.getBoundingClientRect();
        const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
        return (x: number, y: number) => {
          const i = Math.min(canvas.width - 1, Math.max(0, Math.floor(((x - box.left) / box.width) * canvas.width)));
          const j = Math.min(canvas.height - 1, Math.max(0, Math.floor(((y - box.top) / box.height) * canvas.height)));
          return data.subarray((j * canvas.width + i) * 4, (j * canvas.width + i) * 4 + 4);
        };
      };
      const frame = pixels('#scene-lite');
      const shade = pixels('#scene-lite-shade');
      let max = 0;
      for (let y = title.top; y <= title.bottom; y += 2) {
        for (let x = Math.max(0, title.left); x <= Math.min(window.innerWidth - 1, title.right); x += 2) {
          const [r, g, b] = frame(x, y);
          max = Math.max(max, Math.max(r, g, b) * (1 - shade(x, y)[3] / 255));
        }
      }
      return max;
    });
    expect(behind).toBeLessThan(90);
  });

  test('falls back to the still drawings when the lite frames cannot be loaded', async ({ page }) => {
    const exceptions: string[] = [];
    page.on('pageerror', (error) => exceptions.push(error.message));
    await page.route('**/scene-lite/**', (route) => route.abort());
    await page.goto('/?quality=lite');
    await expect(page.locator('.scroll-story')).toHaveClass(/\bis-still\b/);
    await expectStillMode(page);
    await expect(page.locator('#scene-lite')).toHaveCount(0);
    await expectAllCopyVisible(page);
    expect(exceptions).toEqual([]);
  });

  test('starts in the lite scene for a week after the 3D scene proved too slow', async ({ page }) => {
    const renderer = watchRenderer(page);
    await page.goto('/');
    await page.evaluate((key) => window.localStorage.setItem(key, String(Date.now() - 6 * 864e5)), TOO_SLOW_KEY);
    await page.reload();
    await expectLite(page);
    expect(renderer.length).toBe(1); // the first visit only
    // a pinned tier ignores the note
    await page.goto('/?quality=low');
    await waitForFirstFrame(page);
    await expect(page.locator('.scroll-story')).not.toHaveClass(/\bis-lite\b/);
    // and after a week the machine gets another try
    await page.evaluate((key) => window.localStorage.setItem(key, String(Date.now() - 8 * 864e5)), TOO_SLOW_KEY);
    await page.goto('/');
    await waitForFirstFrame(page);
    await expect(page.locator('.scroll-story')).not.toHaveClass(/\bis-lite\b/);
    expect(await page.evaluate((key) => window.localStorage.getItem(key), TOO_SLOW_KEY)).toBeNull();
  });

  test('says what it is drawing with ?debug=1, and only then', async ({ page }) => {
    await page.goto('/');
    await expectAnimated(page);
    await expect(page.locator('[data-scene-debug]')).toHaveCount(0);

    await page.goto('/?debug=1');
    await expectAnimated(page);
    const readout = page.locator('[data-scene-debug]');
    await expect(readout).toHaveText(/tier (ultra|high|medium|low)\s+level -?\d+ (full|plain|bare)/);
    await expect(readout).toHaveText(/pixel ratio \d\.\d\d of \d\.\d\d\s+canvas \d+x\d+/);
    await expect(readout).toHaveText(/frame (measuring|[\d.]+ ms)/);
    await expect(readout).toHaveText(/gl \S+/);
    // it never covers the page for a pointer
    expect(await readout.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none');

    await page.goto('/?debug=1&quality=lite');
    await expectLite(page);
    await expect(readout).toHaveText(/scene: lite \(asked for with \?quality=lite\)/);
    await expect(readout).toHaveText(/frames (wide|tall)\s+showing \d+(\+\d+)? of \d+\s+loaded \d+/);
  });

  test('the pointer turns the camera further than it used to, and it comes back to rest', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'a pointer that hovers');
    // degrees the camera has been turned around the subject: sideways, and up
    const tilt = async (): Promise<[number, number]> => {
      const text = (await page.locator('[data-scene-debug]').textContent()) ?? '';
      const found = /tilt (-?[\d.]+), (-?[\d.]+) deg/.exec(text);
      return found ? [Number(found[1]), Number(found[2])] : [NaN, NaN];
    };
    const before = { side: 4.01, up: 2.01 }; // the old range: 0.07 and 0.035 rad
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/?debug=1');
    await waitForFirstFrame(page);
    await scrollToScene(page, 1);
    await expect.poll(async () => (await tilt())[0]).toBe(0);
    expect((await tilt())[1]).toBe(0);

    // far right, near the bottom: the camera goes round to the right and down
    await page.mouse.move(1275, 795);
    await expect.poll(async () => (await tilt())[0], { timeout: 10_000 }).toBeGreaterThan(before.side * 2);
    await expect.poll(async () => (await tilt())[1], { timeout: 10_000 }).toBeLessThan(-before.up * 2);
    // far left, near the top: the other way
    await page.mouse.move(5, 5);
    await expect.poll(async () => (await tilt())[0], { timeout: 10_000 }).toBeLessThan(-before.side * 2);
    await expect.poll(async () => (await tilt())[1], { timeout: 10_000 }).toBeGreaterThan(before.up * 2);
    // and no further than three times the old range
    const [side, up] = await tilt();
    expect(Math.abs(side)).toBeLessThan(before.side * 3.2);
    expect(Math.abs(up)).toBeLessThan(before.up * 3.2);
    // the subject turns in place: it does not slide toward the text beside it
    await expect(page.locator('[data-scene-debug]')).toHaveText(/subject at 0\.7550, 0\.5850/);

    // the pointer leaves the window: back to rest, exactly
    await page.evaluate(() => document.documentElement.dispatchEvent(new MouseEvent('mouseleave')));
    await expect.poll(async () => (await tilt())[0], { timeout: 10_000 }).toBe(0);
    await expect.poll(async () => (await tilt())[1], { timeout: 10_000 }).toBe(0);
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

  test('switches to the lite scene when frames stay far too slow, and remembers it @perf', async ({ page }) => {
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
    const renderer = watchRenderer(page);
    await page.goto('/');
    await waitForFirstFrame(page); // the 3D scene does start
    const started = Date.now();
    await expectLite(page);
    // it does not sit through seconds of stutter first
    expect(Date.now() - started).toBeLessThan(8000);
    await expect(page.locator('.scroll-story')).not.toHaveClass(/\bis-live\b/);
    expect(await liteLit(page)).toBeGreaterThanOrEqual(0.05);
    expect(Number(await page.evaluate((key) => window.localStorage.getItem(key), TOO_SLOW_KEY))).toBeGreaterThan(Date.now() - 60_000);
    expect(renderer.length).toBe(1);

    // the next visit starts in the lite scene at once, and never fetches the 3D renderer
    await page.reload();
    await expectLite(page);
    await expect(page.locator('.scroll-story')).not.toHaveClass(/\bis-live\b/);
    expect(renderer.length).toBe(1);
  });

  test('leaves the ultra tier\'s levels when frames run long, and does not go back up @perf', async ({ page }) => {
    // This machine draws with software GL: told that it has a strong GPU, the page starts on the
    // ultra tier, and nothing but the measured frame time can bring it down.
    await page.setViewportSize({ width: 900, height: 520 });
    await page.addInitScript(() => {
      const seen: string[] = [];
      (window as unknown as { sceneLevels: string[] }).sceneLevels = seen;
      new MutationObserver(() => {
        const text = document.querySelector('[data-scene-debug]')?.textContent ?? '';
        const level = /tier (\w+)\s+level (-?\d+)/.exec(text);
        const now = level ? `${level[1]} ${level[2]}` : /scene: lite/.test(text) ? 'lite' : '';
        if (now && seen[seen.length - 1] !== now) seen.push(now);
      }).observe(document, { childList: true, subtree: true, characterData: true });
    });
    const seen = () => page.evaluate(() => (window as unknown as { sceneLevels: string[] }).sceneLevels);
    const gpu = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 Direct3D11 vs_5_0 ps_5_0, D3D11)';
    await page.goto(`/?debug=1&gpu=${encodeURIComponent(gpu)}`);
    await waitForFirstFrame(page, 60_000);
    await expect.poll(async () => (await seen())[0], { timeout: 10_000 }).toBe('ultra -2');
    // out of the supersampled levels, into the high tier's (or on to the lite scene, at this pace)
    const left = (list: string[]) => list.some((entry) => entry === 'lite' || Number(entry.split(' ')[1]) >= 0);
    await expect.poll(async () => left(await seen()), { timeout: 60_000 }).toBe(true);
    await page.waitForTimeout(3000);
    const list = await seen();
    const levels = list.filter((entry) => entry !== 'lite').map((entry) => Number(entry.split(' ')[1]));
    for (let i = 1; i < levels.length; i++) expect(levels[i], list.join(', ')).toBeGreaterThan(levels[i - 1]);
    for (const entry of list) expect(entry).toMatch(/^(ultra -?\d+|lite)$/);
    expect(list.indexOf('lite') === -1 || list.indexOf('lite') === list.length - 1, list.join(', ')).toBe(true);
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

  test('keeps the still drawings even when the lite scene is asked for', async ({ page }) => {
    const frames: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/scene-lite/')) frames.push(request.url());
    });
    await page.goto('/?quality=lite');
    await expectStillMode(page);
    await expect(page.locator('#scene-lite')).toHaveCount(0);
    await expectAllCopyVisible(page);
    expect(frames).toEqual([]);
  });
});

test('shows the lite scene without WebGL, and never fetches the 3D renderer', async ({}, testInfo) => {
  const browser = await chromium.launch({ args: ['--disable-gpu', '--disable-webgl', '--disable-webgl2'] });
  try {
    const page = await browser.newPage({
      baseURL: testInfo.project.use.baseURL ?? 'http://localhost:4321',
      viewport: testInfo.project.use.viewport ?? { width: 1280, height: 800 },
    });
    const exceptions: string[] = [];
    page.on('pageerror', (error) => exceptions.push(error.message));
    const renderer = watchRenderer(page);
    await page.goto('/');
    await expectLite(page);
    expect(await liteLit(page)).toBeGreaterThanOrEqual(0.05);
    await scrollToScene(page, 2);
    await expect.poll(() => pinOpacity(page, 2)).toBeGreaterThanOrEqual(0.9);
    expect(renderer).toEqual([]);
    expect(exceptions).toEqual([]);
  } finally {
    await browser.close();
  }
});
