import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

type Lang = 'ja' | 'en';

const LINKS = {
  linkedin: 'https://www.linkedin.com/in/ryo-takamatsu-42370a242',
  ieee: 'https://ieeexplore.ieee.org/author/37089378529',
  github: 'https://github.com/10matcho27',
};

interface Fixture {
  url: string;
  prefix: string;
  eyebrow: string;
  lead: string;
  facts: string[];
  work: { title: string[]; lead: string[] };
  paper: { eyebrow: string; lead: string };
  research: { title: string[]; lead: string[] };
  headings: string[];
  pubsLabel: string;
  arrows: [string, string];
  more: string;
  experience: { period: string; title: string; detail: string }[];
  roles: string[];
  projectNames: string[];
  projectDescriptions: string[];
}

const PROJECT_NAMES = ['ShuGo', 'Shiba Biyori', 'netbloom', 'MX4-Halo'];

const FIXTURES: Record<Lang, Fixture> = {
  ja: {
    url: '/',
    prefix: '',
    eyebrow: 'SRAM Design Engineer / TSMC Design Technology Japan',
    lead: '先端ノード向け SRAM の回路設計',
    facts: ['VLSI 2026 Highlight Paper 筆頭著者', '特許出願中 2件', 'ICCE 2024 Best Student Poster Award'],
    work: { title: ['SRAM の', '回路設計・検証・レイアウト'], lead: ['TSMC Design Technology Japan（横浜）', '2024年4月〜'] },
    paper: { eyebrow: 'VLSI 2026 Highlight Paper', lead: '筆頭著者の Dual-Rail SRAM Paper' },
    research: { title: ['IEEE 論文 5本（筆頭 3本）'], lead: ['学生時代はウェアラブル発汗センサと', 'RF/MMIC の研究'] },
    headings: ['経歴', '個人開発'],
    pubsLabel: '論文',
    arrows: ['前の論文', '次の論文'],
    more: '詳しく見る →',
    experience: [
      { period: '2024年4月〜', title: 'TSMC Design Technology Japan', detail: 'Engineer · 先端ノード向け SRAM の回路設計・検証・レイアウト · 横浜' },
      { period: '2022年4月〜2024年3月', title: '神戸大学大学院 修士課程', detail: 'ウェアラブル発汗センサ、RF/MMIC · 研究科長表彰' },
      { period: '2018年4月〜2022年3月', title: '神戸大学 学部', detail: 'GPA 3.98 / 4.3 · 陸上競技部 関西インカレ 走幅跳 優勝（7.43 m）' },
    ],
    roles: ['筆頭著者', '筆頭著者 · Best Student Poster Award', '共著', '筆頭著者', '共著'],
    projectNames: PROJECT_NAMES,
    projectDescriptions: [
      'メンバーの現在地と移動手段から集合場所を計算するアプリ',
      '天気と時間帯で様子が変わる柴犬のウィジェットアプリ',
      'コンピュータウイルスを題材にしたブラウザゲーム',
      'Logitech MX Master 4 を Ubuntu で設定するツール',
    ],
  },
  en: {
    url: '/en/',
    prefix: '/en',
    eyebrow: 'SRAM Design Engineer / TSMC Design Technology Japan',
    lead: 'SRAM circuit design for advanced nodes',
    facts: ['First author, VLSI 2026 Highlight Paper', '2 patents pending', 'ICCE 2024 Best Student Poster Award'],
    work: { title: ['SRAM circuit design,', 'verification and layout'], lead: ['TSMC Design Technology Japan, Yokohama', 'Since April 2024'] },
    paper: { eyebrow: 'VLSI 2026 Highlight Paper', lead: 'First-author paper on dual-rail SRAM' },
    research: { title: ['5 IEEE papers', '3 as first author'], lead: ['Wearable perspiration sensors and RF/MMIC', 'Student research at Kobe University'] },
    headings: ['Experience', 'Personal projects'],
    pubsLabel: 'Publications',
    arrows: ['Previous publication', 'Next publication'],
    more: 'More →',
    experience: [
      { period: 'Apr 2024 – present', title: 'TSMC Design Technology Japan', detail: 'Engineer · SRAM circuit design, verification and layout for advanced nodes · Yokohama' },
      { period: 'Apr 2022 – Mar 2024', title: "Master's in Computer Science, Kobe University", detail: "Wearable perspiration sensors, RF/MMIC · Dean's Award" },
      { period: 'Apr 2018 – Mar 2022', title: "Bachelor's in Computer Science, Kobe University", detail: 'GPA 3.98 / 4.3 · Track and field team · Kansai Inter-University Championships, long jump 1st place (7.43 m)' },
    ],
    roles: ['First author', 'First author · Best Student Poster Award', 'Co-author', 'First author', 'Co-author'],
    projectNames: PROJECT_NAMES,
    projectDescriptions: [
      "App that finds a meeting point from each member's location and mode of transport",
      'Widget app with a Shiba Inu that changes with the weather and time of day',
      'Browser game themed around computer viruses',
      'Configuration tool for the Logitech MX Master 4 on Ubuntu',
    ],
  },
};

const PUB_LABELS = ['VLSI 2026', 'ICCE 2024', 'Sensors Letters 2023', 'IEEE Sensors 2022', 'EuCAP 2022'];
const PUB_TITLES = [
  'A 2nm 37.4 Mbit/mm² Dual-Rail SRAM with Row-Access Aware Read Tracking and Write Assist Circuits Enabling 2.28 pJ/Access Energy Efficient Operation',
  'Wearable Perspiration Characteristic Sensor Using Bi-Directional Driver Circuit',
  'Increasing the Sensitivity of Piezoelectric Pulse Wave Sensors for Pulse Wave Propagation Measurement',
  'Wearable Perspiration Volume Sensor Using Dual-Frequency Impedance Measurement',
  'Development of MMIC for the Three Dimensional Phased Array Antenna as Student Project',
];

const PUB_DOIS = [
  '10.1109/VLSITechnologyandCir65830.2026.11577506',
  '10.1109/ICCE59016.2024.10444269',
  '10.1109/LSENS.2023.3308120',
  '10.1109/SENSORS52175.2022.9967003',
  '10.23919/EuCAP53622.2022.9769317',
];

const joined = (lines: string[]) => lines.join('\n');

// The publication row of the last scene: its scroll position and how far it can go.
const rowState = (page: Page) =>
  page.locator('[data-pubs-view]').evaluate((el) => ({ left: el.scrollLeft, end: el.scrollWidth - el.clientWidth }));

// How far (in whole pixels) each card of the row is from the place where a card rests: the place of
// the first card before any scrolling.
const cardOffsets = (page: Page) =>
  page.locator('[data-pubs-view]').evaluate((view) => {
    const lefts = Array.from(view.querySelectorAll('.pub'), (el) => el.getBoundingClientRect().left);
    const rest = lefts[0] + view.scrollLeft;
    return lefts.map((left) => Math.round(Math.abs(left - rest)));
  });

const toLastScene = (page: Page) =>
  page.locator('.scene[data-scene="3"]').evaluate((el) => window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY, behavior: 'instant' }));

for (const lang of ['ja', 'en'] as Lang[]) {
  const f = FIXTURES[lang];

  test.describe(`home (${lang})`, () => {
    test.beforeEach(async ({ page }) => {
      await page.goto(f.url);
    });

    test('h1 is the name', async ({ page }) => {
      await expect(page.locator('h1')).toHaveText('Ryo Takamatsu');
    });

    test('scene 1 copy', async ({ page }) => {
      const scene = page.locator('.scene[data-scene="0"]');
      await expect(scene.locator('.eyebrow')).toHaveText(f.eyebrow);
      await expect(scene.locator('.lead')).toHaveText(f.lead);
      await expect(scene.locator('.facts li')).toHaveText(f.facts);
    });

    test('scene 2 copy', async ({ page }) => {
      const scene = page.locator('.scene[data-scene="1"]');
      await expect(scene.locator('h2 .fixed-lines')).toHaveText(joined(f.work.title), { useInnerText: true });
      await expect(scene.locator('.lead .fixed-lines')).toHaveText(joined(f.work.lead), { useInnerText: true });
    });

    test('scene 3 copy', async ({ page }) => {
      const scene = page.locator('.scene[data-scene="2"]');
      await expect(scene.locator('.eyebrow')).toHaveText(f.paper.eyebrow);
      await expect(scene.locator('.stats .n')).toHaveText(['2nm', '37.4Mbit/mm²', '2.28pJ/access']);
      await expect(scene.locator('.lead')).toHaveText(f.paper.lead);
    });

    test('scene 4 copy', async ({ page }) => {
      const scene = page.locator('.scene[data-scene="3"]');
      await expect(scene.locator('h2 .fixed-lines')).toHaveText(joined(f.research.title), { useInnerText: true });
      await expect(scene.locator('.lead .fixed-lines')).toHaveText(joined(f.research.lead), { useInnerText: true });
    });

    test('emits the background hooks for the scene script', async ({ page }) => {
      await expect(page.locator('canvas#scene-canvas[aria-hidden="true"]')).toHaveCount(1);
      await expect(page.locator('.scene')).toHaveCount(4);
      for (let n = 0; n < 4; n++) {
        const scene = page.locator(`.scene[data-scene="${n}"]`);
        await expect(scene.locator('.pin')).toHaveCount(1);
        await expect(scene.locator(`.scene-still[data-scene="${n}"][aria-hidden="true"]`)).toHaveCount(1);
        await expect(scene.locator('.scene-still')).toBeHidden();
      }
    });

    test('each number sits on one line and has no caption', async ({ page }) => {
      const numbers = page.locator('.stats .n');
      await expect(numbers).toHaveCount(3);
      const metrics = await numbers.evaluateAll((els) =>
        els.map((el) => {
          const style = getComputedStyle(el);
          return {
            ratio: el.getBoundingClientRect().height / parseFloat(style.lineHeight),
            nowrap: style.whiteSpace === 'nowrap',
            children: Array.from(el.children).map((c) => c.tagName),
          };
        }),
      );
      for (const m of metrics) {
        expect(m.ratio).toBeLessThan(1.5);
        expect(m.nowrap).toBe(true);
        expect(m.children).toEqual(['SPAN']);
      }
      // nothing but the three numbers and the eyebrow/lead around them
      await expect(page.locator('.stats .l')).toHaveCount(0);
      await expect(page.locator('.stats')).toHaveText(/^\s*2nm\s*37\.4Mbit\/mm²\s*2\.28pJ\/access\s*$/);
    });

    test('fixed-lines render exactly their number of lines on desktop', async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'fixed line breaks apply from 861px');
      const result = await page.locator('main .fixed-lines').evaluateAll((els) =>
        els.map((el) => ({
          expected: el.querySelectorAll('br').length + 1,
          rendered: Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)),
        })),
      );
      expect(result).toHaveLength(4);
      for (const r of result) expect(r.rendered).toBe(r.expected);
    });

    for (const width of [861, 1000]) {
      test(`fixed-lines keep their breaks and nothing overflows at ${width}px`, async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== 'desktop', 'viewport is set explicitly below');
        await page.setViewportSize({ width, height: 800 });
        await page.goto(f.url);
        const result = await page.evaluate(() => ({
          innerWidth: window.innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          lines: Array.from(document.querySelectorAll('main .fixed-lines')).map((el) => ({
            expected: el.querySelectorAll('br').length + 1,
            rendered: Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)),
            right: el.getBoundingClientRect().right,
          })),
          statsRight: document.querySelector('.stats')!.getBoundingClientRect().right,
        }));
        expect(result.lines).toHaveLength(4);
        for (const line of result.lines) {
          expect(line.rendered).toBe(line.expected);
          expect(line.right).toBeLessThanOrEqual(result.innerWidth);
        }
        expect(result.statsRight).toBeLessThanOrEqual(result.innerWidth);
        expect(result.scrollWidth).toBeLessThanOrEqual(result.innerWidth);
      });
    }

    for (const viewport of [{ width: 390, height: 844 }, { width: 360, height: 800 }]) {
      test(`scene headings keep one line per Lines element at ${viewport.width}px`, async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== 'mobile', 'narrow-screen check runs once, in the mobile project');
        await page.setViewportSize(viewport);
        await page.goto(f.url);
        const result = await page.locator('.pin h2 .fixed-lines').evaluateAll((els) =>
          els.map((el) => ({
            expected: el.querySelectorAll('br').length + 1,
            rendered: Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)),
          })),
        );
        expect(result).toHaveLength(2);
        for (const r of result) expect(r.rendered).toBe(r.expected);
      });
    }

    for (const width of [701, 860]) {
      test(`numbers share one row, one line each, inside the viewport at ${width}px`, async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== 'desktop', 'viewport is set explicitly below');
        await page.setViewportSize({ width, height: 800 });
        await page.goto(f.url);
        const result = await page.evaluate(() => ({
          innerWidth: window.innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          statsRight: document.querySelector('.stats')!.getBoundingClientRect().right,
          numbers: Array.from(document.querySelectorAll('.stats .n')).map((el) => {
            const rect = el.getBoundingClientRect();
            return {
              ratio: rect.height / parseFloat(getComputedStyle(el).lineHeight),
              top: rect.top,
              left: rect.left,
              right: rect.right,
            };
          }),
        }));
        expect(result.numbers).toHaveLength(3);
        for (const n of result.numbers) {
          expect(n.ratio).toBeLessThan(1.5);
          expect(n.left).toBeGreaterThanOrEqual(0);
          expect(n.right).toBeLessThanOrEqual(result.innerWidth);
          expect(Math.abs(n.top - result.numbers[0].top)).toBeLessThan(2);
        }
        expect(result.statsRight).toBeLessThanOrEqual(result.innerWidth);
        expect(result.scrollWidth).toBeLessThanOrEqual(result.innerWidth);
      });
    }

    test('no bordered element is rounded beyond 8px', async ({ page }) => {
      const offenders = await page.evaluate(() => {
        const found: string[] = [];
        for (const el of document.querySelectorAll('main a, main li, main span, main div, footer a, footer li, footer span, footer div')) {
          const s = getComputedStyle(el);
          const border = [s.borderTopWidth, s.borderRightWidth, s.borderBottomWidth, s.borderLeftWidth].some((w) => parseFloat(w) > 0);
          const radius = Math.max(
            ...[s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomRightRadius, s.borderBottomLeftRadius].map(parseFloat),
          );
          if (border && radius > 8) found.push(`${el.tagName}.${el.className}`);
        }
        return found;
      });
      expect(offenders).toEqual([]);
    });

    test('summary rows', async ({ page }) => {
      await expect(page.locator('.detail h2')).toHaveText(f.headings);

      const exp = page.locator('[data-summary="experience"] .row');
      await expect(exp).toHaveCount(3);
      for (let i = 0; i < 3; i++) {
        await expect(exp.nth(i).locator('.k')).toHaveText(f.experience[i].period);
        await expect(exp.nth(i).locator('b')).toHaveText(f.experience[i].title);
        await expect(exp.nth(i).locator('.v > span')).toHaveText(f.experience[i].detail);
      }

      // the publications live in the last scene, not here
      await expect(page.locator('[data-summary="publications"]')).toHaveCount(0);

      const cards = page.locator('[data-summary="projects"] .card');
      await expect(cards).toHaveCount(4);
      for (let i = 0; i < 4; i++) {
        await expect(cards.nth(i).locator('b')).toHaveText(f.projectNames[i]);
        await expect(cards.nth(i).locator('span')).toHaveText(f.projectDescriptions[i]);
        await expect(cards.nth(i).locator('img')).toHaveAttribute('alt', '');
      }
    });

    test('scene 4 lists the five publications in one row', async ({ page }) => {
      const scene = page.locator('.scene[data-scene="3"]');
      await expect(scene.locator('[data-pubs-view]')).toHaveAttribute('aria-label', f.pubsLabel);
      const pubs = scene.locator('.pub');
      await expect(pubs).toHaveCount(5);
      for (let i = 0; i < 5; i++) {
        await expect(pubs.nth(i).locator('.pub-venue')).toContainText(PUB_LABELS[i]);
        await expect(pubs.nth(i).locator('.pub-name')).toHaveText(PUB_TITLES[i]);
        await expect(pubs.nth(i).locator('.pub-foot .role')).toHaveText(f.roles[i]);
        await expect(pubs.nth(i).locator('.pub-foot a.doi')).toHaveAttribute('href', `https://doi.org/${PUB_DOIS[i]}`);
      }
      const marks = scene.locator('.pub-mark');
      await expect(marks).toHaveCount(1);
      await expect(marks).toHaveText('HIGHLIGHT');
      await expect(pubs.nth(0).locator('.pub-mark')).toHaveCount(1);
      // every card is in one row, and no title is cut short
      const boxes = await pubs.evaluateAll((els) =>
        els.map((el) => {
          const name = el.querySelector('.pub-name')!;
          return { top: el.getBoundingClientRect().top, clipped: name.scrollWidth > name.clientWidth + 1 || name.scrollHeight > name.clientHeight + 1 };
        }),
      );
      for (const box of boxes) {
        expect(Math.abs(box.top - boxes[0].top)).toBeLessThan(1);
        expect(box.clipped).toBe(false);
      }
      // the row clips what leaves it, so the links keep clear of its edges: room for their focus rings
      const room = await scene.locator('[data-pubs-view]').evaluate((view) => {
        const edge = view.getBoundingClientRect();
        const rects = Array.from(view.querySelectorAll('.pub:first-child a, .pub:first-child .pub-venue'), (el) => el.getBoundingClientRect());
        return {
          left: Math.min(...rects.map((r) => r.left)) - edge.left,
          top: Math.min(...rects.map((r) => r.top)) - edge.top,
          bottom: edge.bottom - Math.max(...rects.map((r) => r.bottom)),
        };
      });
      expect(room.left).toBeGreaterThanOrEqual(4);
      expect(room.top).toBeGreaterThanOrEqual(4);
      expect(room.bottom).toBeGreaterThanOrEqual(4);
    });

    test('the arrows move the publication row one card at a time and switch off at its ends', async ({ page }) => {
      await toLastScene(page);
      const prev = page.locator('[data-pubs-prev]');
      const next = page.locator('[data-pubs-next]');
      const count = page.locator('[data-pubs-count]');
      const cards = page.locator('.scene[data-scene="3"] .pub');
      await expect(prev).toHaveAttribute('aria-label', f.arrows[0]);
      await expect(next).toHaveAttribute('aria-label', f.arrows[1]);
      await expect(prev).toHaveText('←');
      await expect(next).toHaveText('→');
      // off at an end means aria-disabled: a real `disabled` would drop the keyboard focus
      await expect(prev).toHaveAttribute('aria-disabled', 'true');
      await expect(next).toHaveAttribute('aria-disabled', 'false');
      await expect(prev).not.toHaveAttribute('disabled');
      await expect(count).toHaveText('1 / 5');
      await expect(cards.nth(0)).toHaveClass(/is-current/);

      // four steps take the row from the first card to the last, one card each
      for (let i = 1; i < 5; i++) {
        await next.click();
        await expect(count).toHaveText(`${i + 1} / 5`);
        await expect(cards.nth(i)).toHaveClass(/is-current/);
        await expect(cards.locator('xpath=self::*[contains(@class, "is-current")]')).toHaveCount(1);
        await expect(prev).toHaveAttribute('aria-disabled', 'false');
        if (i < 4) {
          // the card stands where the first one stood, and the next arrow is still on
          await expect.poll(async () => (await cardOffsets(page))[i]).toBe(0);
          await expect(next).toHaveAttribute('aria-disabled', 'false');
        }
      }
      // the last card cannot come that far: the row stops at its end with the card whole
      await expect(next).toHaveAttribute('aria-disabled', 'true');
      await expect.poll(async () => { const s = await rowState(page); return Math.abs(s.end - s.left); }).toBeLessThanOrEqual(1);
      const atEnd = await rowState(page);
      expect(atEnd.end).toBeGreaterThan(300);
      const last = await cards.last().evaluate((el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, width: window.innerWidth }; });
      expect(last.left).toBeGreaterThanOrEqual(0);
      expect(last.right).toBeLessThanOrEqual(last.width);
      // the arrow that just switched off still has the focus, and pressing it again does nothing
      expect(await next.evaluate((el) => document.activeElement === el)).toBe(true);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(200);
      expect((await rowState(page)).left).toBe(atEnd.left);
      await expect(count).toHaveText('5 / 5');
      expect(await next.evaluate((el) => document.activeElement === el)).toBe(true);

      await prev.click();
      await expect(count).toHaveText('4 / 5');
      await expect.poll(async () => (await cardOffsets(page))[3]).toBe(0);
      await expect(next).toHaveAttribute('aria-disabled', 'false');
      // two quick presses are two cards, even while the row is still moving
      await prev.click();
      await prev.click();
      await expect(count).toHaveText('2 / 5');
      await expect.poll(async () => (await cardOffsets(page))[1]).toBe(0);
    });

    test('the position follows the row however it is moved', async ({ page }) => {
      await toLastScene(page);
      const view = page.locator('[data-pubs-view]');
      const count = page.locator('[data-pubs-count]');
      await expect(count).toHaveText('1 / 5');
      // scrolled by hand (touch, trackpad): the position is read from where the row is
      await view.evaluate((el) => el.scrollTo({ left: el.scrollWidth, behavior: 'instant' }));
      await expect(count).toHaveText('5 / 5');
      await expect(page.locator('[data-pubs-next]')).toHaveAttribute('aria-disabled', 'true');
      await view.evaluate((el) => el.scrollTo({ left: 0, behavior: 'instant' }));
      await expect(count).toHaveText('1 / 5');
      // with the keyboard, on the row itself
      await view.focus();
      await page.keyboard.press('ArrowRight');
      await expect(count).toHaveText('2 / 5');
      await expect.poll(async () => (await cardOffsets(page))[1]).toBe(0);
      await page.keyboard.press('End');
      await expect(count).toHaveText('5 / 5');
      await page.keyboard.press('ArrowLeft');
      await expect(count).toHaveText('4 / 5');
      await page.keyboard.press('Home');
      await expect(count).toHaveText('1 / 5');
      await expect.poll(async () => (await rowState(page)).left).toBe(0);
    });

    test('one publication is a large card and the next one shows beside it', async ({ page }, testInfo) => {
      await toLastScene(page);
      const scene = page.locator('.scene[data-scene="3"]');
      const m = await scene.evaluate((el) => {
        const box = el.querySelector('.box')!.getBoundingClientRect();
        const cards = Array.from(el.querySelectorAll('.pub'), (card) => card.getBoundingClientRect());
        const name = el.querySelector('.pub-name')!;
        const style = getComputedStyle(name);
        const card = getComputedStyle(el.querySelector('.pub')!);
        return {
          viewport: window.innerWidth,
          content: box.width,
          first: { left: cards[0].left, right: cards[0].right, width: cards[0].width },
          second: { left: cards[1].left, right: cards[1].right },
          boxLeft: box.left,
          size: parseFloat(style.fontSize),
          lines: Math.round(name.getBoundingClientRect().height / parseFloat(style.lineHeight)),
          padding: parseFloat(card.paddingLeft),
          radius: parseFloat(card.borderTopLeftRadius),
          snapStop: card.scrollSnapStop,
        };
      });
      // the card starts with the text above it, and the next one is cut by the edge of the screen
      expect(Math.abs(m.first.left - m.boxLeft)).toBeLessThan(2);
      expect(m.second.left).toBeGreaterThan(m.first.right);
      expect(m.second.left).toBeLessThan(m.viewport - 16);
      expect(m.second.right).toBeGreaterThan(m.viewport);
      expect(m.radius).toBe(0);
      expect(m.snapStop).toBe('always');
      if (testInfo.project.name === 'mobile') {
        expect(m.first.width / m.viewport).toBeGreaterThanOrEqual(0.82);
        expect(m.first.width / m.viewport).toBeLessThanOrEqual(0.86);
        expect(m.size).toBeGreaterThanOrEqual(18);
      } else {
        expect(m.first.width / m.content).toBeGreaterThanOrEqual(0.6);
        expect(m.first.width / m.content).toBeLessThanOrEqual(0.7);
        expect(m.size).toBeGreaterThanOrEqual(26);
        expect(m.size).toBeLessThanOrEqual(32);
        expect(m.lines).toBeGreaterThanOrEqual(3);
        expect(m.lines).toBeLessThanOrEqual(4);
        expect(m.padding).toBeGreaterThanOrEqual(28);
      }
      // the cards beside the current one step back (a greyer title, a fainter panel), and come
      // forward when the row turns to them; no card is made transparent as a whole
      const look = (i: number) =>
        scene.locator('.pub').nth(i).evaluate((el) => ({
          title: getComputedStyle(el.querySelector('.pub-name')!).color,
          panel: getComputedStyle(el).backgroundColor,
          opacity: getComputedStyle(el).opacity,
        }));
      const front = await look(0);
      await expect.poll(async () => (await look(1)).title).not.toBe(front.title);
      const back = await look(1);
      expect(back.panel).not.toBe(front.panel);
      expect(front.opacity).toBe('1');
      expect(back.opacity).toBe('1');
      await page.locator('[data-pubs-next]').click();
      await expect.poll(() => look(1)).toEqual(front);
      await expect.poll(() => look(0)).toEqual(back);
    });

    test('the text of a card beside the current one keeps its contrast', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' }); // no colour transition to wait for
      await page.goto(f.url);
      await toLastScene(page);
      await expect(page.locator('.scene[data-scene="3"] .pub').first()).toHaveClass(/is-current/);
      const ratios = await page.locator('.scene[data-scene="3"] .pub').nth(1).evaluate((card) => {
        // Colours as the screen shows them: painted on a canvas, each layer over the one behind it,
        // with the opacity of the element and of everything around it.
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 1;
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        const paint = (color: string, alpha: number) => {
          ctx.globalAlpha = alpha;
          ctx.fillStyle = color;
          ctx.fillRect(0, 0, 1, 1);
        };
        const chain = (el: Element) => {
          const list: Element[] = [];
          for (let e: Element | null = el; e; e = e.parentElement) list.unshift(e);
          return list;
        };
        const opacityOf = (els: Element[]) => els.reduce((a, e) => a * Number(getComputedStyle(e).opacity), 1);
        const luminance = () => {
          const [r, g, b] = Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3), (v) => {
            const c = v / 255;
            return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        // the pin fades in with the scroll; that is not what this measures
        const pin = card.closest('.pin')!;
        const inPin = (els: Element[]) => els.filter((e) => pin.contains(e) && e !== pin);
        const out: Record<string, number> = {};
        for (const q of ['.pub-venue', '.pub-mark', '.pub-name', '.pub-foot .role', '.pub-foot a.doi']) {
          const el = card.querySelector(q);
          if (!el) continue;
          const els = chain(el);
          paint('#000', 1); // the page's background
          els.forEach((e, i) => paint(getComputedStyle(e).backgroundColor, opacityOf(inPin(els.slice(0, i + 1)))));
          const behind = luminance();
          paint(getComputedStyle(el).color, opacityOf(inPin(els)));
          const text = luminance();
          out[q] = (Math.max(text, behind) + 0.05) / (Math.min(text, behind) + 0.05);
        }
        return out;
      });
      expect(Object.keys(ratios)).toEqual(['.pub-venue', '.pub-name', '.pub-foot .role', '.pub-foot a.doi']);
      for (const ratio of Object.values(ratios)) expect(ratio).toBeGreaterThanOrEqual(4.5);
    });

    test('the keyboard focus turns the row, and keys on a link leave it alone', async ({ page, context }, testInfo) => {
      await toLastScene(page);
      const count = page.locator('[data-pubs-count]');
      const cards = page.locator('.scene[data-scene="3"] .pub');
      const focused = () => page.evaluate(() => document.activeElement?.getAttribute('href') ?? '');
      await expect(count).toHaveText('1 / 5');
      await cards.nth(0).locator('a.doi').focus();
      // sideways arrows on a link do not slide the row away from under the focus
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(400);
      await expect(count).toHaveText('1 / 5');
      expect((await rowState(page)).left).toBe(0);
      expect(await focused()).toBe(`https://doi.org/${PUB_DOIS[0]}`);
      // Tab goes to the next card's link, and the row turns to that card
      await page.keyboard.press('Tab');
      expect(await focused()).toBe(`https://doi.org/${PUB_DOIS[1]}`);
      await expect(count).toHaveText('2 / 5');
      await expect(cards.nth(1)).toHaveClass(/is-current/);
      await expect.poll(async () => (await cardOffsets(page))[1]).toBe(0);
      await page.keyboard.press('Shift+Tab');
      expect(await focused()).toBe(`https://doi.org/${PUB_DOIS[0]}`);
      await expect(count).toHaveText('1 / 5');
      await expect.poll(async () => (await rowState(page)).left).toBe(0);
      await expect(cards.nth(0)).toHaveClass(/is-current/);

      // A click focuses a link as well, and there the row must stay: the link of the card that
      // shows at the edge opens its DOI (wide screens; on a phone that link is off the screen).
      if (testInfo.project.name !== 'desktop') return;
      await page.locator('h1').evaluate((el) => (document.activeElement as HTMLElement | null)?.blur());
      const requested = new Promise<string>((resolve) => {
        void context.route('https://doi.org/**', (route) => {
          resolve(route.request().url());
          return route.abort();
        });
      });
      await expect.poll(() => page.locator('.scene[data-scene="3"] .pin').evaluate((el) => Number(getComputedStyle(el).opacity))).toBeGreaterThan(0.9);
      const popup = page.waitForEvent('popup');
      await cards.nth(1).locator('a.doi').click();
      expect(await requested).toBe(`https://doi.org/${PUB_DOIS[1]}`);
      await (await popup).close();
      await expect(count).toHaveText('1 / 5');
      expect((await rowState(page)).left).toBe(0);
    });

    test('the last scene keeps its heading, a whole card and the arrows on the screen', async ({ page }) => {
      await toLastScene(page);
      const scene = page.locator('.scene[data-scene="3"]');
      await expect.poll(() => scene.locator('.pin').evaluate((el) => Number(getComputedStyle(el).opacity))).toBeGreaterThan(0.9);
      const m = await scene.evaluate((el) => {
        const rect = (q: string) => el.querySelector(q)!.getBoundingClientRect();
        return {
          height: window.innerHeight,
          bar: document.querySelector('.nav')!.getBoundingClientRect().bottom,
          headTop: rect('h2').top,
          leadBottom: rect('.lead').bottom,
          cardTop: rect('.pub').top,
          cardBottom: rect('.pub').bottom,
          navBottom: rect('[data-pubs-nav]').bottom,
        };
      });
      expect(m.headTop).toBeGreaterThanOrEqual(m.bar);
      expect(m.cardTop).toBeGreaterThanOrEqual(m.leadBottom);
      expect(m.navBottom).toBeGreaterThan(m.cardBottom);
      expect(m.navBottom).toBeLessThanOrEqual(m.height);
    });

    test('a click on a card link still opens its DOI', async ({ page, context }) => {
      // the row listens for mouse drags; a plain click must go through to the link (nothing is fetched)
      const requested = new Promise<string>((resolve) => {
        void context.route('https://doi.org/**', (route) => {
          resolve(route.request().url());
          return route.abort();
        });
      });
      await toLastScene(page);
      await expect(page.locator('[data-pubs-nav]')).toBeVisible(); // the script, drag handling included, is running
      await expect.poll(() => page.locator('.scene[data-scene="3"] .pin').evaluate((el) => Number(getComputedStyle(el).opacity))).toBeGreaterThan(0.9);
      const link = page.locator('.scene[data-scene="3"] .pub').first().locator('a.doi');
      await expect(link).toHaveAttribute('target', '_blank');
      const popup = page.waitForEvent('popup');
      await link.click();
      expect(await requested).toBe(`https://doi.org/${PUB_DOIS[0]}`);
      await (await popup).close();
      expect((await rowState(page)).left).toBe(0);
    });

    test('the publication row can be dragged with a mouse', async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'mouse dragging is for desktop');
      await toLastScene(page);
      const view = page.locator('[data-pubs-view]');
      await expect(page.locator('[data-pubs-next]')).toHaveAttribute('aria-disabled', 'false');
      await expect.poll(() => page.locator('.scene[data-scene="3"] .pin').evaluate((el) => Number(getComputedStyle(el).opacity))).toBeGreaterThan(0.9);
      const box = (await view.boundingBox())!;
      const y = box.y + box.height / 2;
      await page.mouse.move(box.x + 420, y);
      await page.mouse.down();
      await page.mouse.move(box.x + 300, y, { steps: 4 });
      await page.mouse.move(box.x + 120, y, { steps: 4 });
      expect((await rowState(page)).left).toBeGreaterThan(250);
      await page.mouse.up();
      // a pull of less than half a card turns to the next card, and to that one only; the page has
      // not moved sideways
      await expect(page.locator('[data-pubs-count]')).toHaveText('2 / 5');
      await expect.poll(async () => (await cardOffsets(page))[1]).toBe(0);
      await expect(page.locator('[data-pubs-prev]')).toHaveAttribute('aria-disabled', 'false');
      expect(await page.evaluate(() => window.scrollX)).toBe(0);
      // and a small pull back the other way returns to the first
      await page.mouse.move(box.x + 300, y);
      await page.mouse.down();
      await page.mouse.move(box.x + 360, y, { steps: 3 });
      await page.mouse.move(box.x + 420, y, { steps: 3 });
      await page.mouse.up();
      await expect(page.locator('[data-pubs-count]')).toHaveText('1 / 5');
      await expect.poll(async () => (await rowState(page)).left).toBe(0);
    });

    for (const width of [390, 360]) {
      test(`the publication row scrolls sideways inside the page at ${width}px`, async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== 'mobile', 'narrow-screen check runs once, in the mobile project');
        await page.setViewportSize({ width, height: 800 });
        await page.goto(f.url);
        const view = page.locator('[data-pubs-view]');
        const before = await rowState(page);
        expect(before.left).toBe(0);
        expect(before.end).toBeGreaterThan(width);
        expect(await view.evaluate((el) => getComputedStyle(el).overflowX)).toBe('auto');
        expect(await view.evaluate((el) => getComputedStyle(el).scrollSnapType)).toContain('x');
        // the first card leaves room for the next one to show
        const cards = await view.locator('.pub').evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right }; }));
        expect(cards[0].left).toBeGreaterThanOrEqual(0);
        expect(cards[0].right).toBeLessThan(width);
        expect(cards[1].left).toBeLessThan(width);
        await view.evaluate((el) => el.scrollTo({ left: el.scrollWidth, behavior: 'instant' }));
        await expect.poll(async () => { const s = await rowState(page); return s.end - s.left; }).toBeLessThanOrEqual(1);
        const last = await view.locator('.pub').last().evaluate((el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right }; });
        expect(last.left).toBeGreaterThanOrEqual(0);
        expect(last.right).toBeLessThanOrEqual(width);
        // the row scrolls, the page does not
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        expect(await page.evaluate(() => window.scrollX)).toBe(0);
      });
    }

    test('the publication row shows in still mode', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(f.url);
      await expect(page.locator('.scroll-story')).toHaveClass(/is-still/);
      const scene = page.locator('.scene[data-scene="3"]');
      await scene.locator('.pubs').scrollIntoViewIfNeeded();
      await expect(scene.locator('.pub')).toHaveCount(5);
      await expect(scene.locator('.pub').first()).toBeInViewport({ ratio: 0.9 });
      await expect(scene.locator('.pub-name').first()).toHaveText(PUB_TITLES[0]);
      expect(await scene.locator('.pin').evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
      // the arrows work without the animation
      await page.locator('[data-pubs-next]').click();
      await expect.poll(async () => (await rowState(page)).left).toBeGreaterThan(100);
      await expect(scene.locator('.pub').nth(1)).toBeInViewport({ ratio: 0.9 });
      await expect(page.locator('[data-pubs-count]')).toHaveText('2 / 5');
    });

    test('more links point at the detail pages', async ({ page }) => {
      const more = page.locator('main a.more');
      await expect(more).toHaveCount(3);
      await expect(more).toHaveText([f.more, f.more, f.more]);
      // the publications link sits under the row in the last scene, ahead of the summary's two
      expect(await more.evaluateAll((els) => els.map((e) => e.getAttribute('href')))).toEqual([
        `${f.prefix}/publications/`,
        `${f.prefix}/experience/`,
        `${f.prefix}/projects/`,
      ]);
      await expect(page.locator('.scene[data-scene="3"] a.more')).toHaveCount(1);
    });

    test('profile links appear at the top and in the contact footer', async ({ page }) => {
      for (const scope of ['.scene[data-scene="0"] .tlinks', 'footer#contact .tlinks']) {
        const anchors = page.locator(`${scope} a`);
        await expect(anchors).toHaveText(['LinkedIn ↗', 'IEEE Xplore ↗', 'GitHub ↗']);
        expect(await anchors.evaluateAll((els) => els.map((e) => e.getAttribute('href')))).toEqual([
          LINKS.linkedin,
          LINKS.ieee,
          LINKS.github,
        ]);
      }
    });

    test('no horizontal scroll at 360px', async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 800 });
      await page.goto(f.url);
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(width).toBeLessThanOrEqual(360);
    });
  });

  test.describe(`home without JavaScript (${lang})`, () => {
    test.use({ javaScriptEnabled: false });

    test('every scene and summary heading is readable', async ({ page }) => {
      await page.goto(f.url);
      await expect(page.locator('h1')).toBeVisible();
      await expect(page.locator('.scene[data-scene="0"] .eyebrow')).toBeVisible();
      await expect(page.locator('.scene[data-scene="0"] .lead')).toHaveText(f.lead);
      await expect(page.locator('.scene[data-scene="0"] .facts li')).toHaveText(f.facts);
      await expect(page.locator('.scene[data-scene="1"] h2 .fixed-lines')).toHaveText(joined(f.work.title), { useInnerText: true });
      await expect(page.locator('.scene[data-scene="1"] .lead .fixed-lines')).toHaveText(joined(f.work.lead), { useInnerText: true });
      await expect(page.locator('.scene[data-scene="2"] .eyebrow')).toHaveText(f.paper.eyebrow);
      await expect(page.locator('.scene[data-scene="2"] .stats .n')).toHaveText(['2nm', '37.4Mbit/mm²', '2.28pJ/access']);
      await expect(page.locator('.scene[data-scene="2"] .lead')).toHaveText(f.paper.lead);
      await expect(page.locator('.scene[data-scene="3"] h2 .fixed-lines')).toHaveText(joined(f.research.title), { useInnerText: true });
      await expect(page.locator('.scene[data-scene="3"] .lead .fixed-lines')).toHaveText(joined(f.research.lead), { useInnerText: true });
      for (const heading of f.headings) await expect(page.locator('.detail h2', { hasText: heading })).toBeVisible();
      // the publication row is plain HTML: all five are there, and the arrows (script only) are not
      await expect(page.locator('.scene[data-scene="3"] .pub-name')).toHaveText(PUB_TITLES);
      await expect(page.locator('.scene[data-scene="3"] .pub').first()).toBeVisible();
      await expect(page.locator('[data-pubs-nav]')).toBeHidden();
      await expect(page.locator('[data-pubs-count]')).toBeHidden();
      // and no card is dimmed, since nothing would bring it forward
      const looks = await page
        .locator('.scene[data-scene="3"] .pub')
        .evaluateAll((els) => els.map((el) => `${getComputedStyle(el).opacity} ${getComputedStyle(el).backgroundColor} ${getComputedStyle(el.querySelector('.pub-name')!).color}`));
      expect(looks[0].startsWith('1 ')).toBe(true);
      expect(new Set(looks).size).toBe(1);
      await expect(page.locator('.scene[data-scene="3"] a.more')).toHaveAttribute('href', `${f.prefix}/publications/`);

      const opacities = await page.locator('.pin').evaluateAll((els) => els.map((el) => getComputedStyle(el).opacity));
      expect(opacities).toEqual(['1', '1', '1', '1']);
    });
  });
}

// Below the story, the experience and projects summary has the scene that leads to it (the stack of
// the last scene) fixed behind it, at rest, as the detail pages have.
for (const url of ['/', '/en/']) {
  test.describe(`background of the summary on ${url}`, () => {
    test('shows the stack scene, only through the summary, and stays in place while the page scrolls', async ({ page }) => {
      await page.goto(url);
      const summary = page.locator('#summary');
      const bg = summary.locator('.page-bg');
      await expect(bg).toHaveCount(1);
      await expect(bg).toHaveAttribute('data-backdrop', 'stack');
      await expect(bg).toHaveAttribute('aria-hidden', 'true');
      await expect(bg.locator('img')).toHaveAttribute('alt', '');
      // below the first screen: it must not hold up the opening scene
      await expect(bg.locator('img')).toHaveAttribute('fetchpriority', 'low');
      // the picture is fixed to the window; the summary is the window it is seen through, so it never
      // covers the 3D story above
      expect(await summary.evaluate((el) => getComputedStyle(el).clipPath)).not.toBe('none');
      expect(await bg.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none');

      const view = page.viewportSize()!;
      const covers = async () => {
        const box = await bg.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.x).toBe(0);
        expect(box!.y).toBe(0);
        expect(box!.width).toBeGreaterThanOrEqual(view.width - 1);
        expect(box!.height).toBeGreaterThanOrEqual(view.height - 1);
      };
      await summary.scrollIntoViewIfNeeded();
      await covers();
      await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
      await covers();

      const img = bg.locator('img');
      await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
      const src = await img.evaluate((el: HTMLImageElement) => el.currentSrc);
      expect(src).toContain(`/backdrop/stack-${view.width / view.height <= 3 / 4 ? 'tall' : 'wide'}`);
    });
  });
}
