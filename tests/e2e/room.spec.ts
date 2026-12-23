import { expect, test } from '@playwright/test';
import { signIn } from './fixtures';

// Drawn by the processor here, so the room holds still (reduced motion) to keep this quick.
test.use({
  launchOptions: {
    // Replaces the whole of the config's launch options, so the browser's path comes along.
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  },
  contextOptions: { reducedMotion: 'reduce' },
});

test('the 3D room opens, shows real figures up close, and can be put away', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 }),
  );
  await signIn(page);
  const things = page.getByRole('list', { name: 'Things in your room' });
  await expect(things).toBeVisible({ timeout: 60_000 });
  await expect(things.getByRole('button')).toHaveCount(8);

  // Each object is an ordinary button: its card opens, leads to its page, and gives focus back.
  const money = things.getByRole('button', { name: /^Money:/ });
  await money.click();
  const card = page.getByRole('region', { name: 'Money, up close' });
  await expect(card.getByRole('link', { name: 'Open Finance' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
  await expect(money).toBeFocused();

  const time = page.getByRole('slider', { name: 'See the room at another time' });
  await time.fill('1260');
  await expect(time).toHaveAttribute('aria-valuetext', /9:00\sPM/);

  await page.getByRole('button', { name: 'Use the simple view' }).click();
  await expect(page.getByTestId('room')).toHaveCount(0);
  await page.reload();
  await page.getByRole('button', { name: 'Open your 3D room' }).click();
  await expect(things).toBeVisible({ timeout: 60_000 });
  await things.getByRole('button', { name: /^Bills:/ }).click();
  await page.getByRole('link', { name: 'Open bills' }).click();
  await expect(page).toHaveURL(/\/bills$/);
  expect(errors).toEqual([]);
});
