import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  // `astro preview` returns immediately in Astro 7, so start the server yourself with `npm run preview`
  // after `npm run build` (and restart it after every rebuild). The tests reuse the server already
  // running on port 4321.
  webServer: {
    command: 'npm run preview',
    port: 4321,
    reuseExistingServer: true,
  },
  use: { baseURL: 'http://localhost:4321' },
  projects: [
    { name: 'desktop', grepInvert: /@perf/, use: { viewport: { width: 1280, height: 800 } } },
    { name: 'mobile', grepInvert: /@perf/, use: { viewport: { width: 390, height: 844 } } },
    // Timing tests run alone after the others: software GL shares the CPU with every other worker.
    { name: 'perf', grep: /@perf/, dependencies: ['desktop', 'mobile'], use: { viewport: { width: 390, height: 844 } } },
  ],
});
