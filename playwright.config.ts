import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.E2E_PORT ?? 4100);
const baseURL = `http://127.0.0.1:${port}`;
const claudePort = Number(process.env.E2E_CLAUDE_PORT ?? 4110);
const claudeURL = `http://127.0.0.1:${claudePort}`;
const devicePort = Number(process.env.E2E_DEVICE_PORT ?? 4120);
const deviceURL = `http://127.0.0.1:${devicePort}`;

// Use a system browser when Playwright's own download is unavailable
// (e.g. PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/google-chrome). Otherwise run
// `npx playwright install chromium` once.
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined;

export default defineConfig({
  testDir: 'tests/e2e',
  // The suite shares one owner account, so specs run in order.
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 30_000,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // Deliberately NOT Manila: the app must still show Manila time.
    timezoneId: 'America/Los_Angeles',
    locale: 'en-US',
    launchOptions: executablePath ? { executablePath } : {},
  },
  projects: [
    {
      name: 'owner-journey',
      testMatch: 'owner-journey.spec.ts',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      // Phase 2 flows run against the owner created by the first-run journey.
      name: 'daily-management',
      testMatch: 'daily-management.spec.ts',
      dependencies: ['owner-journey'],
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      // Phase 3 flows, also against the owner created by the first-run journey.
      name: 'finance',
      testMatch: 'finance.spec.ts',
      dependencies: ['owner-journey'],
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      // The app frame: search, quick create, alerts, sidebar, calendar tools, reduced motion.
      name: 'frame',
      testMatch: 'frame.spec.ts',
      dependencies: ['owner-journey'],
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      // The dashboard's 3D room, drawn in software.
      name: 'room',
      testMatch: 'room.spec.ts',
      dependencies: ['owner-journey'],
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
    {
      name: 'kitchen',
      testMatch: 'kitchen.spec.ts',
      dependencies: ['owner-journey'],
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      // Phase 5 flows: sleep and health.
      name: 'wellbeing',
      testMatch: 'wellbeing.spec.ts',
      dependencies: ['owner-journey'],
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'intelligence',
      testMatch: 'intelligence.spec.ts',
      dependencies: ['owner-journey'],
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      // Offline: service worker, saved screens and the change queue.
      name: 'offline',
      testMatch: 'offline.spec.ts',
      dependencies: ['owner-journey'],
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      // The Windows app (Electron) against the same server. Linux needs xvfb-run.
      name: 'desktop',
      testMatch: 'desktop.spec.ts',
      dependencies: ['owner-journey'],
    },
    {
      // The shared partner workspace: two browsers. Runs after the other server specs, so the
      // events and notes it adds don't change what they expect.
      name: 'partner',
      testMatch: 'partner.spec.ts',
      dependencies: ['daily-management', 'finance', 'kitchen', 'wellbeing', 'intelligence'],
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      // V2 accounts: sign-up, the setup wizard and two independent accounts in Partner mode.
      // Runs last, with its own people, so the other specs' owner is never touched.
      name: 'accounts',
      testMatch: 'accounts.spec.ts',
      dependencies: ['partner'],
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      // V2 Phase 2: private and shared records, roles and the Together page (Cara and Dan).
      name: 'together',
      testMatch: 'together.spec.ts',
      dependencies: ['accounts'],
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      // V2 Phase 3: repeating tasks, comments and history, the agenda and free times, the shared
      // household checklist, measured habits, achievements and a shared challenge.
      name: 'core-life',
      testMatch: 'core-life.spec.ts',
      dependencies: ['together'],
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      // V2 Phase 4: private wellness, shared expenses split and settled, a meal for two.
      name: 'personal',
      testMatch: 'personal.spec.ts',
      dependencies: ['core-life'],
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      // V2 Phase 5: the better-day optimiser, meal suggestions, the new dashboard widgets.
      name: 'intelligence-v2',
      testMatch: 'intelligence-v2.spec.ts',
      dependencies: ['personal'],
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      // V2 Phase 6: every main page at phone and tablet sizes, for the owner and the partner.
      name: 'responsive',
      testMatch: 'responsive.spec.ts',
      dependencies: ['intelligence-v2'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      // The Claude edition: same screens, no server, data in the page (localStorage here).
      name: 'claude-edition',
      testMatch: 'claude-edition.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        baseURL: claudeURL,
      },
    },
    {
      // The on-device edition (the free GitHub Pages app): the Claude edition's screens with
      // the data in this browser's IndexedDB, installable and offline.
      name: 'device-edition',
      testMatch: ['device-edition.spec.ts', 'claude-edition.spec.ts'],
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        baseURL: deviceURL,
        serviceWorkers: 'allow',
      },
    },
  ],
  webServer: [
    {
      command: 'npm run build -w @sls/web && npx tsx tests/e2e/start-server.ts',
      url: `${baseURL}/api/v1/system/health`,
      reuseExistingServer: false,
      timeout: 180_000,
      stdout: 'ignore',
      stderr: 'pipe',
    },
    {
      command: `npm run build:claude-local -w @sls/web && npm run preview -w @sls/web -- --mode claude-local --outDir dist-claude-local --port ${claudePort} --strictPort`,
      url: claudeURL,
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: 'ignore',
      stderr: 'pipe',
    },
    {
      command: `npm run build:device -w @sls/web && npm run preview -w @sls/web -- --mode device --outDir dist-device --port ${devicePort} --strictPort`,
      url: deviceURL,
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: 'ignore',
      stderr: 'pipe',
    },
  ],
});
