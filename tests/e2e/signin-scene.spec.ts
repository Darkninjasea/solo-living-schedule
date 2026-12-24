import { expect, test } from '@playwright/test';
import { signIn } from './fixtures';

// Setting launchOptions replaces the shared ones, so the browser's path is repeated here.
test.use({
  // A small phone: the lightest scene, since this machine draws it without a graphics chip.
  viewport: { width: 360, height: 640 },
  isMobile: true,
  hasTouch: true,
  launchOptions: {
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  },
});
test.setTimeout(120_000);

test.describe('on a device that can draw it', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 });
      // Frames are drawn in software here, slowly enough for the scene to give way to the drawn
      // dial. Even timing, as on a real phone, keeps these tests about signing in.
      const draw = window.requestAnimationFrame.bind(window);
      let at = 0;
      window.requestAnimationFrame = (callback) => draw(() => callback((at += 16)));
    });
  });

  test('a wrong password settles the ring, and the right one flies into the app', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto('/login');
    const scene = page.getByTestId('signin-scene');
    await expect(scene).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
    await expect(scene).toHaveAttribute('data-phase', 'idle');

    await page.getByLabel('Email or username').fill('ana@example.com');
    await page.getByLabel('Password', { exact: true }).fill('not the password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert')).toBeVisible({ timeout: 30_000 });
    await expect(scene).toHaveAttribute('data-phase', 'refused');
    await expect(page.getByLabel('Password', { exact: true })).toHaveValue('');

    await page.getByLabel('Password', { exact: true }).fill('sinigang sa sampalok 2026');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(scene).toHaveAttribute('data-phase', 'waiting');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 60_000 });
    await expect(scene).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('still moves and answers when the device asks for less motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/login');
    const scene = page.getByTestId('signin-scene');
    await expect(scene).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
    const picture = () => scene.locator('canvas').screenshot();
    const first = await picture();
    await expect.poll(async () => (await picture()).equals(first), { timeout: 20_000 }).toBe(false);

    await page.getByLabel('Email or username').fill('ana@example.com');
    await page.getByLabel('Password', { exact: true }).fill('not the password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(scene).toHaveAttribute('data-phase', 'refused', { timeout: 30_000 });

    // The choice is theirs, and it is remembered.
    await page.getByRole('button', { name: 'Play the full animation' }).click();
    await expect(page.locator('html')).toHaveClass(/full-motion/);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Use calmer animation' })).toBeVisible();
    await expect(page.locator('html')).toHaveClass(/full-motion/);
  });

  test('a scene that cannot load leaves the drawn dial and a working form', async ({ page }) => {
    await page.route(/\/scene-[^/]*\.js/, (route) => route.abort());
    await signIn(page);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });
});

test('a low-power device never downloads it', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 2 });
  });
  const asked: string[] = [];
  page.on('request', (r) => asked.push(r.url()));
  await page.goto('/login');
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await page.waitForTimeout(800);
  await expect(page.getByTestId('signin-scene')).toHaveCount(0);
  expect(asked.filter((u) => /\/scene-/.test(u))).toEqual([]);
});
