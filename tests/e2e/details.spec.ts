import { expect, test } from '@playwright/test';

type Lang = 'ja' | 'en';

const OWNER = 'Ryo Takamatsu';

const PUBS = [
  {
    id: 'vlsi2026',
    title: 'A 2nm 37.4 Mbit/mm² Dual-Rail SRAM with Row-Access Aware Read Tracking and Write Assist Circuits Enabling 2.28 pJ/Access Energy Efficient Operation',
    venue: '2026 IEEE/JSAP Symposium on VLSI Technology and Circuits',
    place: 'Honolulu, HI, USA',
    year: '2026',
    authors: 'Ryo Takamatsu, Makoto Yabuuchi, Masaya Hamada, Tomotaka Tanaka, Shu-Huan Hsu, Yao-Yi Liu, Yuichiro Ishii, Koji Nii, Isabel Wang, Hong-Chen Cheng, Hung-Jen Liao, Tsung-Yung Jonathan Chang',
    doi: 'https://doi.org/10.1109/VLSITechnologyandCir65830.2026.11577506',
    first: true,
  },
  {
    id: 'icce2024',
    title: 'Wearable Perspiration Characteristic Sensor Using Bi-Directional Driver Circuit',
    venue: '2024 IEEE International Conference on Consumer Electronics (ICCE)',
    place: 'Las Vegas, NV, USA',
    year: '2024',
    authors: 'Ryo Takamatsu, Shintaro Izumi, Hiroshi Kawaguchi',
    doi: 'https://doi.org/10.1109/ICCE59016.2024.10444269',
    first: true,
  },
  {
    id: 'lsens2023',
    title: 'Increasing the Sensitivity of Piezoelectric Pulse Wave Sensors for Pulse Wave Propagation Measurement',
    venue: 'IEEE Sensors Letters, Vol. 7, Issue 9',
    place: '',
    year: '2023',
    authors: 'Masaki Ishibashi, Shintaro Izumi, Ryo Takamatsu, Shusuke Yoshimoto, Yuki Noda, Teppei Araki, Takafumi Uemura, Tsuyoshi Sekitani, Hiroshi Kawaguchi',
    doi: 'https://doi.org/10.1109/LSENS.2023.3308120',
    first: false,
  },
  {
    id: 'sensors2022',
    title: 'Wearable Perspiration Volume Sensor Using Dual-Frequency Impedance Measurement',
    venue: '2022 IEEE Sensors',
    place: 'Dallas, TX, USA',
    year: '2022',
    authors: 'Ryo Takamatsu, Shogo Amano, Shintaro Izumi, Hiroshi Ohta, Toshikazu Nezu, Yuki Noda, Teppei Araki, Takafumi Uemura, Tsuyoshi Sekitani, Hiroshi Kawaguchi',
    doi: 'https://doi.org/10.1109/SENSORS52175.2022.9967003',
    first: true,
  },
  {
    id: 'eucap2022',
    title: 'Development of MMIC for the Three Dimensional Phased Array Antenna as Student Project',
    venue: '2022 16th European Conference on Antennas and Propagation (EuCAP)',
    place: 'Madrid, Spain',
    year: '2022',
    authors: 'Takuya Nakata, Ryo Takamatsu, Keisuke Yoshimi, Nobuyuki Kaya',
    doi: 'https://doi.org/10.23919/EuCAP53622.2022.9769317',
    first: false,
  },
];

const VLSI_SUMMARY =
  'Demonstrated a 2nm dual-rail SRAM achieving 37.4 Mbit/mm² density and 2.28 pJ/access energy efficiency, enabled by row-access-aware read tracking and write assist circuits.';

const SKILLS = [
  'SRAM Circuit Design',
  'Memory Design & Layout',
  'Cadence Virtuoso',
  'Analog / Digital Circuit Design',
  'Energy-Efficient Design',
  'RF / MMIC Design',
];

const PROJECTS = [
  { id: 'shugo', name: 'ShuGo', image: '/projects/shugo.jpg', width: 960, height: 540, link: 'https://meetshugo.app' },
  { id: 'shiba-biyori', name: 'Shiba Biyori', image: '/projects/shiba-biyori.jpg', width: 960, height: 476, link: '' },
  { id: 'netbloom', name: 'netbloom', image: '/projects/netbloom.jpg', width: 960, height: 540, link: '' },
  { id: 'mx4-halo', name: 'MX4-Halo', image: '/projects/mx4-halo.jpg', width: 960, height: 678, link: '' },
];

interface Fixture {
  prefix: string;
  navPublications: string;
  navExperience: string;
  navProjects: string;
  roleFirst: string;
  roleCo: string;
  patents: string;
  awardsTitle: string;
  researchAwards: string[];
  allAwards: string[];
  jobsTitle: string;
  educationTitle: string;
  skillsTitle: string;
  languagesTitle: string;
  jobs: { period: string; title: string; detail: string }[];
  education: { period: string; title: string; detail: string }[];
  languages: string;
  projectDescriptions: string[];
}

const FIXTURES: Record<Lang, Fixture> = {
  ja: {
    prefix: '',
    navPublications: '論文',
    navExperience: '経歴',
    navProjects: '個人開発',
    roleFirst: '筆頭著者',
    roleCo: '共著',
    patents: '特許出願中 2件',
    awardsTitle: '受賞',
    researchAwards: ['研究科長表彰 · 神戸大学 · 2024年3月', 'Best Student Poster Award · IEEE ICCE 2024 · 2024年1月'],
    allAwards: [
      '研究科長表彰 · 神戸大学 · 2024年3月',
      'Best Student Poster Award · IEEE ICCE 2024 · 2024年1月',
      '成績上位10名（120名中） · 神戸大学',
      '走幅跳 優勝（7.43 m） · 関西学生陸上競技対校選手権大会（関西インカレ） · 2019年5月',
    ],
    jobsTitle: '職歴',
    educationTitle: '学歴',
    skillsTitle: 'スキル',
    languagesTitle: '言語',
    jobs: [
      { period: '2024年4月〜', title: 'TSMC Design Technology Japan', detail: 'Engineer · 先端ノード向け SRAM の回路設計・検証・レイアウト · 横浜' },
      { period: '2022年8月〜9月', title: 'TSMC Design Technology Japan', detail: 'Summer Internship · SRAM 設計 · 横浜 · 16営業日' },
      { period: '2022年8月', title: 'Sony', detail: 'Summer Internship · MMIC 部門で RF スイッチの評価 · 神奈川' },
    ],
    education: [
      { period: '2022年4月〜2024年3月', title: '神戸大学大学院 修士課程', detail: 'ウェアラブル発汗センサ、RF/MMIC · 研究科長表彰' },
      { period: '2018年4月〜2022年3月', title: '神戸大学 学部', detail: 'GPA 3.98 / 4.3 · 陸上競技部 関西インカレ 走幅跳 優勝（7.43 m）' },
    ],
    languages: '日本語（母語）、英語',
    projectDescriptions: [
      'メンバーの現在地と移動手段から集合場所を計算するアプリ',
      '天気と時間帯で様子が変わる柴犬のウィジェットアプリ',
      'コンピュータウイルスを題材にしたブラウザゲーム',
      'Logitech MX Master 4 を Ubuntu で設定するツール',
    ],
  },
  en: {
    prefix: '/en',
    navPublications: 'Publications',
    navExperience: 'Experience',
    navProjects: 'Personal projects',
    roleFirst: 'First author',
    roleCo: 'Co-author',
    patents: '2 patents pending',
    awardsTitle: 'Awards',
    researchAwards: ["Dean's Award · Kobe University · Mar 2024", 'Best Student Poster Award · IEEE ICCE 2024 · Jan 2024'],
    allAwards: [
      "Dean's Award · Kobe University · Mar 2024",
      'Best Student Poster Award · IEEE ICCE 2024 · Jan 2024',
      'Top 10 of 120 students in academic ranking · Kobe University',
      '1st place, long jump (7.43 m) · Kansai Inter-University Track and Field Championships · May 2019',
    ],
    jobsTitle: 'Employment',
    educationTitle: 'Education',
    skillsTitle: 'Skills',
    languagesTitle: 'Languages',
    jobs: [
      { period: 'Apr 2024 – present', title: 'TSMC Design Technology Japan', detail: 'Engineer · SRAM circuit design, verification and layout for advanced nodes · Yokohama' },
      { period: 'Aug – Sep 2022', title: 'TSMC Design Technology Japan', detail: 'Summer Intern · SRAM design · Yokohama · 16 business days' },
      { period: 'Aug 2022', title: 'Sony', detail: 'Summer Intern · RF switch evaluation in the MMIC division · Kanagawa' },
    ],
    education: [
      { period: 'Apr 2022 – Mar 2024', title: "Master's in Computer Science, Kobe University", detail: "Wearable perspiration sensors, RF/MMIC · Dean's Award" },
      { period: 'Apr 2018 – Mar 2022', title: "Bachelor's in Computer Science, Kobe University", detail: 'GPA 3.98 / 4.3 · Track and field team · Kansai Inter-University Championships, long jump 1st place (7.43 m)' },
    ],
    languages: 'Japanese (native), English',
    projectDescriptions: [
      "App that finds a meeting point from each member's location and mode of transport",
      'Widget app with a Shiba Inu that changes with the weather and time of day',
      'Browser game themed around computer viruses',
      'Configuration tool for the Logitech MX Master 4 on Ubuntu',
    ],
  },
};

for (const lang of ['ja', 'en'] as Lang[]) {
  const f = FIXTURES[lang];
  const urls = {
    publications: `${f.prefix}/publications/`,
    experience: `${f.prefix}/experience/`,
    projects: `${f.prefix}/projects/`,
  };

  test.describe(`publications page (${lang})`, () => {
    test.beforeEach(async ({ page }) => {
      await page.goto(urls.publications);
    });

    test('heading is the nav word', async ({ page }) => {
      await expect(page.locator('h1')).toHaveText(f.navPublications);
    });

    test('five papers in appendix order with full details', async ({ page }) => {
      const pubs = page.locator('main article[data-pub]');
      await expect(pubs).toHaveCount(5);
      for (let i = 0; i < PUBS.length; i++) {
        const p = PUBS[i];
        const el = pubs.nth(i);
        await expect(el).toHaveAttribute('data-pub', p.id);
        await expect(el.locator('.pub-title')).toContainText(p.title);
        await expect(el.locator('.venue')).toHaveText(p.venue);
        if (p.place) await expect(el.locator('.place')).toHaveText(p.place);
        else await expect(el.locator('.place')).toHaveCount(0);
        await expect(el.locator('.year')).toHaveText(p.year);
        await expect(el.locator('.pub-authors')).toHaveText(p.authors);
        await expect(el.locator('.pub-authors strong')).toHaveText(OWNER);
        await expect(el.locator('.role')).toHaveText(p.first ? f.roleFirst : f.roleCo);
        const doi = el.locator('a.doi');
        await expect(doi).toHaveText('DOI ↗');
        await expect(doi).toHaveAttribute('href', p.doi);
      }
    });

    test('VLSI 2026 comes first, is larger, and is the only one with a mark and summary', async ({ page }) => {
      const pubs = page.locator('main article[data-pub]');
      await expect(pubs.nth(0).locator('.tag')).toHaveText('HIGHLIGHT');
      await expect(page.locator('main .tag')).toHaveCount(1);
      await expect(pubs.nth(0).locator('.pub-summary')).toHaveText(VLSI_SUMMARY);
      await expect(page.locator('main .pub-summary')).toHaveCount(1);
      const sizes = await page.locator('main .pub-title').evaluateAll((els) => els.map((el) => parseFloat(getComputedStyle(el).fontSize)));
      expect(sizes).toHaveLength(5);
      for (const s of sizes.slice(1)) expect(sizes[0]).toBeGreaterThan(s);
    });

    test('patents and the two research awards', async ({ page }) => {
      await expect(page.locator('main .patents')).toHaveText(f.patents);
      await expect(page.locator('main .after h2')).toHaveText(f.awardsTitle);
      await expect(page.locator('main .awards li')).toHaveText(f.researchAwards);
      await expect(page.locator('main .pub-ids a')).toHaveText(['IEEE Xplore ↗', 'ORCID ↗']);
      await expect(page.locator('main .pub-ids a').nth(1)).toHaveAttribute('href', 'https://orcid.org/0000-0003-1274-4843');
    });
  });

  test.describe(`experience page (${lang})`, () => {
    test.beforeEach(async ({ page }) => {
      await page.goto(urls.experience);
    });

    test('heading is the nav word', async ({ page }) => {
      await expect(page.locator('h1')).toHaveText(f.navExperience);
    });

    test('sections in order', async ({ page }) => {
      await expect(page.locator('main section h2')).toHaveText([
        f.jobsTitle,
        f.educationTitle,
        f.awardsTitle,
        f.skillsTitle,
        f.languagesTitle,
      ]);
    });

    test('jobs, education, awards, skills, languages', async ({ page }) => {
      for (const [section, rows] of [['jobs', f.jobs], ['education', f.education]] as const) {
        const r = page.locator(`[data-section="${section}"] .row`);
        await expect(r).toHaveCount(rows.length);
        for (let i = 0; i < rows.length; i++) {
          await expect(r.nth(i).locator('.k')).toHaveText(rows[i].period);
          await expect(r.nth(i).locator('b')).toHaveText(rows[i].title);
          await expect(r.nth(i).locator('.v > span')).toHaveText(rows[i].detail);
        }
      }
      await expect(page.locator('[data-section="awards"] li')).toHaveText(f.allAwards);
      await expect(page.locator('[data-section="skills"] li')).toHaveText(SKILLS);
      await expect(page.locator('[data-section="languages"] p')).toHaveText(f.languages);
    });
  });

  test.describe(`projects page (${lang})`, () => {
    test.beforeEach(async ({ page }) => {
      await page.goto(urls.projects);
    });

    test('heading is the nav word', async ({ page }) => {
      await expect(page.locator('h1')).toHaveText(f.navProjects);
    });

    test('four projects with image, name and description', async ({ page }) => {
      const items = page.locator('main article.proj');
      await expect(items).toHaveCount(4);
      for (let i = 0; i < PROJECTS.length; i++) {
        const p = PROJECTS[i];
        const el = items.nth(i);
        await expect(el.locator('.proj-name')).toHaveText(p.name);
        await expect(el.locator('.proj-desc')).toHaveText(f.projectDescriptions[i]);
        const img = el.locator('img');
        await expect(img).toHaveAttribute('src', p.image);
        await expect(img).toHaveAttribute('alt', p.name);
        await expect(img).toHaveAttribute('loading', 'lazy');
        await expect(img).toHaveAttribute('width', String(p.width));
        await expect(img).toHaveAttribute('height', String(p.height));
        await img.scrollIntoViewIfNeeded();
        await expect
          .poll(() => img.evaluate((e: HTMLImageElement) => e.complete && e.naturalWidth > 0))
          .toBe(true);
      }
    });

    test('only ShuGo has a link', async ({ page }) => {
      const links = page.locator('main a.proj-link');
      await expect(links).toHaveCount(1);
      await expect(links).toHaveText('meetshugo.app ↗');
      await expect(links).toHaveAttribute('href', 'https://meetshugo.app');
      await expect(page.locator('main article.proj').nth(0).locator('a.proj-link')).toHaveCount(1);
    });
  });

  for (const name of ['publications', 'experience', 'projects'] as const) {
    test.describe(`${name} page common checks (${lang})`, () => {
      test('no canvas', async ({ page }) => {
        await page.goto(urls[name]);
        await expect(page.locator('canvas')).toHaveCount(0);
      });

      test('no bordered element is rounded beyond 8px', async ({ page }) => {
        await page.goto(urls[name]);
        const offenders = await page.evaluate(() => {
          const found: string[] = [];
          for (const el of document.querySelectorAll('main *, footer *')) {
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

      test('no horizontal scroll at 360px', async ({ page }) => {
        await page.setViewportSize({ width: 360, height: 800 });
        await page.goto(urls[name]);
        const width = await page.evaluate(() => document.documentElement.scrollWidth);
        expect(width).toBeLessThanOrEqual(360);
      });
    });
  }
}

const BACKDROPS: { path: string; scene: string }[] = [
  { path: '/publications/', scene: 'stack' },
  { path: '/experience/', scene: 'die' },
  { path: '/projects/', scene: 'wafer' },
  { path: '/en/publications/', scene: 'stack' },
  { path: '/en/experience/', scene: 'die' },
  { path: '/en/projects/', scene: 'wafer' },
];

for (const { path, scene } of BACKDROPS) {
  test.describe(`background of ${path}`, () => {
    test('stays in place over the whole window while the page scrolls', async ({ page }) => {
      await page.goto(path);
      const bg = page.locator('.page-bg');
      await expect(bg).toHaveCount(1);
      await expect(bg).toHaveAttribute('data-backdrop', scene);
      await expect(bg).toHaveAttribute('aria-hidden', 'true');
      await expect(bg.locator('img')).toHaveAttribute('alt', '');

      const view = page.viewportSize()!;
      const covers = async () => {
        const box = await bg.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.x).toBe(0);
        expect(box!.y).toBe(0);
        expect(box!.width).toBeGreaterThanOrEqual(view.width - 1);
        expect(box!.height).toBeGreaterThanOrEqual(view.height - 1);
      };
      await covers();
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
      await covers();
      // it never catches the pointer: links over it still work
      expect(await bg.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none');
    });

    test('shows the picture taken in a window of the same shape', async ({ page }) => {
      await page.goto(path);
      const img = page.locator('.page-bg img');
      await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
      const src = await img.evaluate((el: HTMLImageElement) => el.currentSrc);
      const view = page.viewportSize()!;
      expect(src).toContain(`/backdrop/${scene}-${view.width / view.height <= 3 / 4 ? 'tall' : 'wide'}`);
    });
  });
}
