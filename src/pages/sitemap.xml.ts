import type { APIRoute } from 'astro';
import { pagePath } from '../i18n';
import type { Lang, PageId } from '../i18n';

const PAGES: PageId[] = ['home', 'publications', 'experience', 'projects'];
const LANGS: Lang[] = ['ja', 'en'];

/** Every page in both languages, each entry naming its translations. */
export const GET: APIRoute = ({ site }) => {
  const url = (lang: Lang, page: PageId) => new URL(pagePath(lang, page), site).href;
  const entries = PAGES.flatMap((page) =>
    LANGS.map((lang) => {
      const links = [...LANGS.map((l) => [l, url(l, page)]), ['x-default', url('ja', page)]]
        .map(([l, href]) => `<xhtml:link rel="alternate" hreflang="${l}" href="${href}"/>`)
        .join('');
      return `<url><loc>${url(lang, page)}</loc>${links}</url>`;
    }),
  );
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">' +
    entries.join('') +
    '</urlset>';
  return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
