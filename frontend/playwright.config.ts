import {defineConfig, devices} from '@playwright/test';

const baseURL = process.env.COMPARE_URL ?? 'http://127.0.0.1:13000';

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  workers: 1,
  use: {
    baseURL,
    // Scenarios start in a browser that has already said it is 14 or older (components/travel/age.ts);
    // the age question itself is tested from an empty browser in production-travel.spec.ts.
    storageState: {cookies: [], origins: [{origin: new URL(baseURL).origin, localStorage: [{name: 'breakdoze-age-confirmed', value: 'true'}]}]},
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    reducedMotion: 'reduce',
    launchOptions: process.platform === 'linux' ? {args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader']} : undefined,
  },
  projects: [
    {name: 'desktop', use: {...devices['Desktop Chrome'], viewport: {width: 1280, height: 800}}},
    {name: 'mobile', use: {...devices['Pixel 7'], deviceScaleFactor: 1, defaultBrowserType: 'chromium', viewport: {width: 360, height: 800}}},
  ],
});
