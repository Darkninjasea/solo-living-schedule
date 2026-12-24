import { expect, test } from '@playwright/test';
import { manilaDate, signIn } from './fixtures';

test.describe.configure({ mode: 'serial' });

test('signing in closes the day’s ring over a dashboard that is already usable', async ({
  page,
}) => {
  await signIn(page);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByTestId('arrival')).toHaveCount(0);
});

test('a link opened while signed out is remembered in full', async ({ page }) => {
  await page.goto('/schedule?tab=routines');
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel('Email or username').fill('ana@example.com');
  await page.getByLabel('Password', { exact: true }).fill('sinigang sa sampalok 2026');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/schedule\?tab=routines$/);
});

test('quick create opens each page’s own form', async ({ page }) => {
  await signIn(page);
  const create = page.getByRole('button', { name: 'Quick create' }).first();
  await create.click();
  await page.getByRole('menuitem', { name: /^Expense/ }).click();
  await expect(page.getByRole('dialog', { name: /expense/i })).toBeVisible();
  // The address is cleaned, so a reload doesn't open the form again.
  await expect(page).toHaveURL(/\/finance$/);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await create.click();
  await page.getByRole('menuitem', { name: /^Task/ }).click();
  const dialog = page.getByRole('dialog', { name: 'New task' });
  await dialog.getByLabel('Task', { exact: true }).fill('Call the harbor office');
  await dialog.getByRole('button', { name: 'Add task' }).click();
  await expect(dialog).toHaveCount(0);

  // A new form is empty, whatever was typed in the last one.
  await page.getByRole('button', { name: 'New task' }).click();
  await expect(dialog.getByLabel('Task', { exact: true })).toHaveValue('');
});

test('search finds records and pages with the keyboard', async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.keyboard.press('Control+k');
  const box = page.getByRole('combobox', { name: 'Find anything' });
  await box.fill('harbor');
  await expect(page.getByRole('option', { name: /Call the harbor office/ })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Edit task' })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.keyboard.press('Control+k');
  await box.fill('budget');
  await page.getByRole('option', { name: /Budget Planner/ }).click();
  await expect(page).toHaveURL(/\/budget$/);

  await page.keyboard.press('Control+k');
  await box.fill('zzzz nothing');
  await expect(page.getByText('Nothing matches “zzzz nothing”.')).toBeVisible();
});

test('events can be duplicated, filtered and marked done', async ({ page }) => {
  await signIn(page);
  const day = manilaDate(9);
  await page.goto(`/schedule?view=day&date=${day}`);
  await page.getByRole('button', { name: 'New event' }).click();
  const form = page.getByRole('dialog', { name: 'New event' });
  await form.getByLabel('Title').fill('Harbor walk');
  await form.getByLabel('Start time').fill('09:00');
  await form.getByLabel('End time').fill('10:00');
  await form.getByRole('button', { name: 'Add event' }).click();
  await expect(form).toHaveCount(0);

  const block = page.getByRole('button', { name: /^Harbor walk, 9:00/ });
  await block.click();
  await page.getByRole('button', { name: 'Duplicate' }).click();
  // Same title and times, one day later, ready to change before saving.
  await expect(form.getByLabel('Title')).toHaveValue('Harbor walk');
  await expect(form.getByLabel('Starts')).toHaveValue(manilaDate(10));
  await form.getByRole('button', { name: 'Add event' }).click();
  await expect(form).toHaveCount(0);

  await block.click();
  await page.getByRole('radio', { name: 'Completed' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /^Harbor walk, 9:00.*completed$/ })).toBeVisible();

  const filter = page.getByLabel('Filter the calendar');
  await filter.fill('dentist');
  await expect(page.getByText('Nothing matches here')).toBeVisible();
  await expect(block).toHaveCount(0);
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(block).toBeVisible();

  await page.goto(`/schedule?view=day&date=${manilaDate(10)}`);
  await expect(block).toBeVisible();
});

test('the sidebar collapses to icons and stays that way', async ({ page }) => {
  await signIn(page);
  const nav = page.getByRole('navigation', { name: 'Modules' });
  const wide = (await nav.boundingBox())!.width;
  await page.getByRole('button', { name: 'Collapse the sidebar' }).click();
  await expect.poll(async () => (await nav.boundingBox())!.width).toBeLessThan(wide / 2);
  // Every page keeps its name for screen readers.
  await nav.getByRole('link', { name: 'Tasks' }).click();
  await expect(page).toHaveURL(/\/tasks$/);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Expand the sidebar' })).toBeVisible();
});

test('alerts open beside the page and lead to the full history', async ({ page }) => {
  await signIn(page);
  await page.getByRole('button', { name: /^Latest alerts/ }).click();
  const panel = page.getByRole('dialog', { name: 'Latest notifications' });
  await panel.getByRole('link', { name: 'See the full history' }).click();
  await expect(page).toHaveURL(/\/notifications$/);
  await expect(panel).toHaveCount(0);
});

test('full motion plays even when the device asks for less', async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.goto('/login');
  await expect(page.locator('html')).toHaveClass(/full-motion/);
  const button = page.getByRole('button', { name: 'Sign in' });
  await expect(button).toBeVisible();
  // The rule that would cut every transition to nothing does not apply.
  const slowest = await button.evaluate((el) =>
    Math.max(...getComputedStyle(el).transitionDuration.split(',').map(parseFloat)),
  );
  expect(slowest).toBeGreaterThan(0.05);
  await context.close();
});

test('cards below the screen wait, then enter when reached; none stays hidden', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await signIn(page);
  await page.goto('/settings');
  const waiting = page.locator('[data-motion="wait"]');
  await expect(waiting.first()).toBeAttached();
  await page.evaluate(async () => {
    for (let y = 0; y <= document.documentElement.scrollHeight; y += 300) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 60));
    }
  });
  await expect(waiting).toHaveCount(0);
});

test('going back returns to the same place; a new page starts at its top', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await signIn(page);
  await page.goto('/settings');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.mouse.wheel(0, 700);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(400);
  await page.waitForTimeout(400);
  const place = await page.evaluate(() => window.scrollY);
  await page.getByRole('link', { name: 'Finance', exact: true }).first().click();
  await expect(page).toHaveURL(/\/finance$/);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await page.goBack();
  await expect
    .poll(() => page.evaluate((y) => Math.abs(window.scrollY - y), place))
    .toBeLessThan(5);
});

test('one day on its own is drawn under its sky; the week is not', async ({ page }) => {
  await signIn(page);
  await page.goto('/schedule?view=day');
  await expect(page.getByTestId('sky-light')).toBeVisible();
  await page.goto('/schedule?view=week');
  await expect(page.locator('[data-testid^="day-column-"]')).toHaveCount(7);
  await expect(page.getByTestId('sky-light')).toHaveCount(0);
});

test('alerts can be turned on, tested and turned off, and one opens its page', async ({
  browser,
}) => {
  const context = await browser.newContext({ permissions: ['notifications'] });
  // The browser maker's push service isn't reachable from a test, so its part is played here.
  await context.addInitScript(() => {
    let on: unknown = null;
    PushManager.prototype.getSubscription = async () => on as PushSubscription;
    PushManager.prototype.subscribe = async (options) => {
      const endpoint = 'https://fcm.googleapis.com/fcm/send/e2e';
      const key = options!.applicationServerKey as Uint8Array;
      on = {
        endpoint,
        options: { applicationServerKey: key.buffer },
        toJSON: () => ({
          endpoint,
          keys: { p256dh: `B${'A'.repeat(86)}`, auth: 'A'.repeat(22) },
        }),
        unsubscribe: async () => {
          on = null;
          return true;
        },
      };
      return on as PushSubscription;
    };
  });
  const page = await context.newPage();
  await signIn(page);
  await page.goto('/notifications');
  await page.getByRole('button', { name: 'Turn on alerts' }).click();
  await expect(page.getByRole('button', { name: 'Send a test' })).toBeVisible();
  await page.evaluate(() =>
    navigator.serviceWorker.dispatchEvent(
      new MessageEvent('message', { data: { type: 'sls-open', path: '/tasks' } }),
    ),
  );
  await expect(page).toHaveURL(/\/tasks$/);
  await page.goBack();
  await page.getByRole('button', { name: 'Turn off' }).click();
  await expect(page.getByRole('button', { name: 'Turn on alerts' })).toBeVisible();
  await context.close();
});
