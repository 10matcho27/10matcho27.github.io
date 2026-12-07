import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://10matcho27.github.io',
  trailingSlash: 'always',
  i18n: {
    locales: ['ja', 'en'],
    defaultLocale: 'ja',
    routing: { prefixDefaultLocale: false },
  },
});
