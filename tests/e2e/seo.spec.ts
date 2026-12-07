import { expect, test } from '@playwright/test';

const SITE = 'https://10matcho27.github.io';

test.describe('search and sharing', () => {
  test('the sitemap lists every page in both languages', async ({ request }) => {
    const res = await request.get('/sitemap.xml');
    expect(res.ok()).toBe(true);
    const xml = await res.text();
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(locs.sort()).toEqual(
      ['/', '/publications/', '/experience/', '/projects/', '/en/', '/en/publications/', '/en/experience/', '/en/projects/']
        .map((p) => SITE + p)
        .sort(),
    );
    for (const loc of locs) {
      const page = await request.get(loc.replace(SITE, ''));
      expect(page.ok(), loc).toBe(true);
    }
  });

  test('robots.txt points at the sitemap', async ({ request }) => {
    const text = await (await request.get('/robots.txt')).text();
    expect(text).toContain(`Sitemap: ${SITE}/sitemap.xml`);
    expect(text).not.toMatch(/Disallow: \//);
  });

  for (const [lang, path] of [['ja', '/'], ['en', '/en/']] as const) {
    test(`the ${lang} home page carries a share image and a person record`, async ({ page, request }) => {
      await page.goto(path);
      const image = await page.locator('meta[property="og:image"]').getAttribute('content');
      expect(image).toBe(`${SITE}/og-${lang}.jpg`);
      await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary_large_image');
      const file = await request.get(`/og-${lang}.jpg`);
      expect(file.ok()).toBe(true);
      expect(file.headers()['content-type']).toContain('image/jpeg');

      const data = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent()) ?? '');
      expect(data['@type']).toBe('Person');
      expect(data.name).toBe('Ryo Takamatsu');
      expect(data.sameAs).toContain('https://orcid.org/0000-0003-1274-4843');
    });
  }

  test('the publications page lists five articles with their DOIs', async ({ page }) => {
    await page.goto('/publications/');
    const data = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent()) ?? '');
    expect(data['@type']).toBe('ItemList');
    expect(data.itemListElement).toHaveLength(5);
    for (const entry of data.itemListElement) {
      expect(entry.item['@type']).toBe('ScholarlyArticle');
      expect(entry.item.sameAs).toMatch(/^https:\/\/doi\.org\/10\./);
    }
  });

  test('other pages carry no structured data', async ({ page }) => {
    await page.goto('/experience/');
    await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(0);
  });
});
