import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import { FINAL_PASSWORD, OWNER } from './fixtures';

/**
 * The Windows app's behaviour, run with the real Electron shell against the e2e server: first-run
 * server setup, the security settings of the window, what pages may load, open and ask for,
 * notifications through the bridge, and the screen shown when the server can't be reached.
 * (Electron runs here on Linux under Xvfb; the same code runs on Windows.)
 */
test.skip(
  process.platform === 'linux' && !process.env.DISPLAY,
  'Needs a display: run with xvfb-run',
);
test.setTimeout(90_000);

const root = resolve(import.meta.dirname, '../..');
const desktop = join(root, 'apps/desktop');
const SERVER = `http://127.0.0.1:${process.env.E2E_PORT ?? '4100'}`;
/** The electron package exports the path of its executable when required from Node.js. */
const electronPath = (): string =>
  createRequire(join(desktop, 'package.json'))('electron') as string;

test.beforeAll(() => {
  execSync('npm run build -w @sls/desktop', { cwd: root, stdio: 'ignore' });
});

async function launch(
  env: Record<string, string>,
): Promise<{ app: ElectronApplication; page: Page; userData: string }> {
  const userData = mkdtempSync(join(tmpdir(), 'sls-desktop-'));
  const app = await electron.launch({
    executablePath: electronPath(),
    // Containers run as root, where Chromium's own sandbox can't start; the window's
    // sandbox: true (no Node.js in the page) is unaffected.
    args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), join(desktop, 'dist/main.cjs')],
    env: {
      ...process.env,
      SLS_DESKTOP_TEST: '1',
      SLS_DESKTOP_USER_DATA: userData,
      ...env,
    } as Record<string, string>,
  });
  const page = await app.firstWindow();
  return { app, page, userData };
}

const record = (app: ElectronApplication) =>
  app.evaluate(
    () =>
      (
        globalThis as unknown as {
          __sls: {
            notifications: Array<{ title: string; body: string }>;
            external: string[];
            blocked: string[];
          };
        }
      ).__sls,
  );

// Since V2 a signed-out visitor lands on the welcome page (sign in or create an account).
const SIGNED_OUT = new RegExp(`^${SERVER.replace(/[.]/g, '\\.')}/(welcome|login)$`);

test('first run asks for the server, checks it, and opens the app', async () => {
  const { app, page, userData } = await launch({});
  try {
    await expect(page.getByRole('heading', { name: 'Connect to your server' })).toBeVisible();
    const address = page.getByLabel('Server address');
    await address.fill('ftp://example.com');
    await page.getByRole('button', { name: 'Connect' }).click();
    await expect(page.getByRole('status')).toHaveText(/must start with https/);
    await address.fill('http://schedule.example.com');
    await page.getByRole('button', { name: 'Connect' }).click();
    await expect(page.getByRole('status')).toHaveText(
      /Use https:\/\/ for a server on the internet/,
    );
    await address.fill('http://127.0.0.1:4999');
    await page.getByRole('button', { name: 'Connect' }).click();
    await expect(page.getByRole('status')).toHaveText(/No answer from that address/, {
      timeout: 15_000,
    });

    await address.fill(SERVER);
    await page.getByRole('button', { name: 'Connect' }).click();
    await expect(page).toHaveURL(SIGNED_OUT, { timeout: 15_000 });
    const saved = JSON.parse(readFileSync(join(userData, 'settings.json'), 'utf8'));
    expect(saved.serverUrl).toBe(SERVER);
  } finally {
    await app.close();
    rmSync(userData, { recursive: true, force: true });
  }
});

test('the window is locked down: no Node.js, only its own server, only notifications', async () => {
  const { app, page, userData } = await launch({ SLS_SERVER_URL: SERVER });
  try {
    await expect(page).toHaveURL(SIGNED_OUT);
    const prefs = await app.evaluate(({ BrowserWindow }) => {
      const p = BrowserWindow.getAllWindows()[0]!.webContents.getLastWebPreferences()!;
      return {
        contextIsolation: p.contextIsolation,
        sandbox: p.sandbox,
        nodeIntegration: p.nodeIntegration,
        webviewTag: p.webviewTag,
        webSecurity: p.webSecurity,
      };
    });
    expect(prefs).toEqual({
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webviewTag: false,
      webSecurity: true,
    });

    // The page sees the small bridge and nothing else.
    const globals = await page.evaluate(() => ({
      require: typeof (window as unknown as { require?: unknown }).require,
      process: typeof (window as unknown as { process?: unknown }).process,
      bridge: Object.keys(window.slsDesktop ?? {}).sort(),
      setup: typeof (window as unknown as { slsSetup?: unknown }).slsSetup,
    }));
    expect(globals).toEqual({
      require: 'undefined',
      process: 'undefined',
      bridge: ['info', 'isDesktop', 'notify', 'onNavigate'],
      setup: 'undefined',
    });
    expect(await page.evaluate(() => window.slsDesktop!.info())).toMatchObject({
      serverUrl: SERVER,
    });

    // Sign in (from V2's welcome page), then a notification through the bridge (links must be
    // paths inside the app).
    if (page.url().endsWith('/welcome')) {
      await page
        .getByRole('link', { name: 'Sign in' })
        .or(page.getByRole('button', { name: 'Sign in' }))
        .first()
        .click();
    }
    await page.getByLabel('Email or username').fill(OWNER.email);
    await page.getByLabel('Password', { exact: true }).fill(FINAL_PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(`${SERVER}/`);
    expect(
      await page.evaluate(() =>
        window.slsDesktop!.notify({ title: 'Pay rent', body: 'Due today', link: '/tasks' }),
      ),
    ).toMatch(/shown|in-app/);
    expect(
      await page.evaluate(() => window.slsDesktop!.notify({ title: '', body: 'no title' })),
    ).toBe('refused');
    const notes = (await record(app)).notifications;
    expect(notes).toEqual([expect.objectContaining({ title: 'Pay rent', body: 'Due today' })]);
    // Other sites open in the person's browser, never in the app window; other requests are refused.
    await page.evaluate(() => window.open('https://example.org/help', '_blank'));
    await page.evaluate(() => {
      location.href = 'https://example.com/';
    });
    await page.waitForTimeout(500);
    expect(new URL(page.url()).origin).toBe(SERVER);
    expect(app.windows()).toHaveLength(1);
    const blockedFetch = await page.evaluate(() =>
      fetch('https://example.com/').then(
        () => 'loaded',
        () => 'refused',
      ),
    );
    expect(blockedFetch).toBe('refused');
    const camera = await page.evaluate(() =>
      navigator.mediaDevices.getUserMedia({ video: true }).then(
        () => 'granted',
        (e: Error) => e.name,
      ),
    );
    expect(camera).not.toBe('granted');
    const r = await record(app);
    expect(r.external).toEqual(
      expect.arrayContaining(['https://example.org/help', 'https://example.com/']),
    );
    expect(r.blocked).toEqual(expect.arrayContaining(['https://example.com/']));
  } finally {
    await app.close();
    rmSync(userData, { recursive: true, force: true });
  }
});

test('when the server can’t be reached, it says so and offers a retry or another server', async () => {
  const { app, page, userData } = await launch({ SLS_SERVER_URL: 'http://127.0.0.1:4999' });
  try {
    await expect(page.getByRole('heading', { name: 'Can’t reach your server' })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText('http://127.0.0.1:4999')).toBeVisible();
    // The local screens get the setup bridge; a server page never does (checked above).
    expect(
      await page.evaluate(() => typeof (window as unknown as { slsSetup?: unknown }).slsSetup),
    ).toBe('object');
    expect(
      await page.evaluate(() => window.slsDesktop!.notify({ title: 'From a local page' })),
    ).toBe('refused');
    await page.getByRole('button', { name: 'Change server' }).click();
    await expect(page.getByRole('heading', { name: 'Connect to your server' })).toBeVisible();
    await expect(page.getByLabel('Server address')).toHaveValue('http://127.0.0.1:4999');
  } finally {
    await app.close();
    rmSync(userData, { recursive: true, force: true });
  }
});
