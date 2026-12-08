import { expect, test } from '@playwright/test';

type Lang = 'ja' | 'en';
type Page = 'home' | 'publications' | 'experience' | 'projects';

// Same mapping as pagePath() in src/i18n/index.ts, written out so the test pins the public URLs.
const PATHS: Record<Lang, Record<Page, string>> = {
  ja: { home: '/', publications: '/publications/', experience: '/experience/', projects: '/projects/' },
  en: { home: '/en/', publications: '/en/publications/', experience: '/en/experience/', projects: '/en/projects/' },
};
const PAGES: Page[] = ['home', 'publications', 'experience', 'projects'];
const OTHER: Record<Lang, Lang> = { ja: 'en', en: 'ja' };
const ORIGIN = 'https://10matcho27.github.io';

const routes = (['ja', 'en'] as Lang[]).flatMap((lang) => PAGES.map((page) => ({ lang, page, url: PATHS[lang][page] })));

for (const { lang, page, url } of routes) {
  test.describe(`${lang} ${page} (${url})`, () => {
    test('responds 200 with the right lang and one h1', async ({ page: pw }) => {
      const res = await pw.goto(url);
      expect(res?.status()).toBe(200);
      await expect(pw.locator('html')).toHaveAttribute('lang', lang);
      await expect(pw.locator('h1')).toHaveCount(1);
      await expect(pw.locator('h1')).toBeVisible();
    });

    test('language switch leads to the same page in the other language', async ({ page: pw }) => {
      await pw.goto(url);
      const other = OTHER[lang];
      const current = pw.locator(`nav a.lang-link[hreflang="${lang}"]`);
      await expect(current).toHaveAttribute('aria-current', 'true');
      await expect(pw.locator('nav a.lang-link[aria-current]')).toHaveCount(1);

      const link = pw.locator(`nav a.lang-link[hreflang="${other}"]`);
      await expect(link).toHaveCount(1);
      await expect(link).not.toHaveAttribute('aria-current', /.*/);
      expect(await link.getAttribute('href')).toBe(PATHS[other][page]);

      const res = await pw.goto(PATHS[other][page]);
      expect(res?.status()).toBe(200);
      await expect(pw.locator('html')).toHaveAttribute('lang', other);
    });

    test('declares an absolute canonical and ja/en alternates', async ({ page: pw }) => {
      await pw.goto(url);
      await expect(pw.locator('link[rel="canonical"]')).toHaveCount(1);
      expect(await pw.locator('link[rel="canonical"]').getAttribute('href')).toBe(`${ORIGIN}${url}`);

      const alternates = pw.locator('link[rel="alternate"][hreflang="ja"], link[rel="alternate"][hreflang="en"]');
      await expect(alternates).toHaveCount(2);
      expect(await alternates.evaluateAll((els) => els.map((e) => e.getAttribute('hreflang')))).toEqual(['ja', 'en']);
      expect(await alternates.evaluateAll((els) => els.map((e) => e.getAttribute('href')))).toEqual([
        `${ORIGIN}${PATHS.ja[page]}`,
        `${ORIGIN}${PATHS.en[page]}`,
      ]);
    });

    test('declares an icon, an x-default alternate and og:url equal to the canonical', async ({ page: pw }) => {
      await pw.goto(url);
      await expect(pw.locator('link[rel="icon"]')).toHaveAttribute('href', '/favicon.svg');
      await expect(pw.locator('link[rel="alternate"][hreflang="x-default"]')).toHaveAttribute(
        'href',
        `${ORIGIN}${PATHS.ja[page]}`,
      );
      const canonical = await pw.locator('link[rel="canonical"]').getAttribute('href');
      await expect(pw.locator('meta[property="og:url"]')).toHaveAttribute('content', canonical ?? '');
    });
  });
}

for (const lang of ['ja', 'en'] as Lang[]) {
  test.describe(`${lang} navigation`, () => {
    test('keeps the four links behind a menu button at every width', async ({ page: pw }) => {
      await pw.goto(PATHS[lang].home);
      await expect(pw).toHaveTitle('SRAM Design Engineer | Ryo Takamatsu');
      const links = pw.locator('nav a.nav-link');
      await expect(links).toHaveCount(4);
      expect(await links.evaluateAll((els) => els.map((e) => e.getAttribute('href')))).toEqual([
        PATHS[lang].publications,
        PATHS[lang].experience,
        PATHS[lang].projects,
        '#contact',
      ]);

      const menuButton = pw.locator('nav label.menu-btn');
      const langLinks = pw.locator('nav a.lang-link');
      await expect(menuButton).toBeVisible();
      for (let i = 0; i < 4; i++) await expect(links.nth(i)).toBeHidden();
      await expect(langLinks.first()).toBeHidden();

      await menuButton.click();
      for (let i = 0; i < 4; i++) await expect(links.nth(i)).toBeVisible();
      await expect(langLinks).toHaveCount(2);
      await expect(langLinks.nth(1)).toBeVisible();
      const box = await pw.locator('nav .links').boundingBox();
      const width = pw.viewportSize()?.width ?? 0;
      expect(box && box.x >= 0 && box.x + box.width <= width).toBe(true);

      await menuButton.click();
      for (let i = 0; i < 4; i++) await expect(links.nth(i)).toBeHidden();

      await menuButton.click();
      await pw.keyboard.press('Escape');
      await expect(links.first()).toBeHidden();

      await menuButton.click();
      await pw.mouse.click(20, (pw.viewportSize()?.height ?? 600) - 20);
      await expect(links.first()).toBeHidden();

      await menuButton.click();
      await links.nth(3).click();
      await expect(links.first()).toBeHidden();
    });
  });
}

test('404 page offers both home links and no canonical', async ({ page: pw }) => {
  await pw.goto('/404.html');
  await expect(pw.locator('h1')).toHaveText('404');
  await expect(pw.getByRole('link', { name: 'トップへ →' })).toHaveAttribute('href', '/');
  await expect(pw.getByRole('link', { name: 'Home →' })).toHaveAttribute('href', '/en/');
  await expect(pw.locator('link[rel="canonical"]')).toHaveCount(0);
  await expect(pw.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
});
