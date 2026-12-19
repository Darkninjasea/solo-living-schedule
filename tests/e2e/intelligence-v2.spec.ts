import { expect, test, type Browser, type Page } from '@playwright/test';
import { manilaDate } from './fixtures';

/** accounts.spec.ts and together.spec.ts leave Cara (owner) and Dan (Household helper). */
const PASSWORD = 'adobo at kanin 2026';
const day = manilaDate(2);

async function signInAs(browser: Browser, login: string): Promise<Page> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto('/login');
  await page.getByLabel('Email or username').fill(login);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('navigation', { name: 'Modules' })).toBeVisible();
  return page;
}

async function addEvent(page: Page, title: string, start: string, end: string) {
  await page.getByRole('button', { name: 'New event' }).click();
  const dialog = page.getByRole('dialog', { name: 'New event' });
  await dialog.getByLabel('Title').fill(title);
  await dialog.getByLabel('Starts').fill(day);
  await dialog.getByLabel('Start time').fill(start);
  await dialog.getByLabel('Ends').fill(day);
  await dialog.getByLabel('End time').fill(end);
  await dialog.getByRole('button', { name: 'Add event' }).click();
  const clash = page.getByRole('dialog', { name: 'This overlaps something else' });
  await expect(dialog.or(clash).first()).toBeVisible();
  await page.waitForTimeout(500);
  if (await clash.isVisible()) await clash.getByRole('button', { name: 'Save anyway' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(clash).toHaveCount(0);
}

/**
 * V2 Phase 5: the dashboard's day sentence and new widgets with resizing, the schedule optimiser
 * applying a move only when asked, and meal suggestions.
 */
test('intelligence: a better day, meal ideas and a dashboard to arrange', async ({ browser }) => {
  test.setTimeout(150_000);
  const cara = await signInAs(browser, 'cara');

  // Two things at once, two days from now.
  await cara.goto(`/schedule?date=${day}&view=day`);
  await addEvent(cara, 'Haircut', '15:00', '16:00');
  await addEvent(cara, 'Video call', '15:30', '16:00');

  await cara.getByRole('button', { name: 'Better day' }).click();
  let dialog = cara.getByRole('dialog', { name: 'A better day' });
  await expect(dialog.getByTestId('optimize-headline')).toContainText('1 overlap found');
  await expect(dialog.getByText('Move “Video call” to 4:00 PM')).toBeVisible();
  await dialog.getByRole('button', { name: 'Apply: Move “Video call” to 4:00 PM' }).click();
  // The panel checks the day again: it works now.
  await expect(cara.getByText('Moved “Video call” to 4:00 PM')).toBeVisible();
  await expect(dialog.getByTestId('optimize-headline')).toHaveText(/already works/);
  await dialog.getByRole('button', { name: 'Close' }).last().click();
  // The day works now.
  await cara.getByRole('button', { name: 'Better day' }).click();
  dialog = cara.getByRole('dialog', { name: 'A better day' });
  await expect(dialog.getByTestId('optimize-headline')).toHaveText(/already works/);
  await dialog.getByRole('button', { name: 'Close' }).last().click();

  // Meal suggestions come from the recipes; nothing is planned until asked.
  await cara.goto('/meals');
  await cara.getByRole('button', { name: 'Suggest meals' }).click();
  dialog = cara.getByRole('dialog', { name: 'Suggest meals' });
  await expect(dialog.getByRole('radio', { name: 'Both of you' })).toBeVisible();
  await expect(
    dialog.getByText(/Add a few recipes first|already planned|from your recipes|estimates/),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  // The dashboard: the day in a sentence, the partner's activity, and a widget made bigger.
  await cara.goto('/');
  await expect(cara.getByTestId('daily-summary')).toBeVisible();
  await expect(cara.getByRole('heading', { name: 'Partner activity' })).toBeVisible();
  await expect(cara.getByRole('heading', { name: 'Wellness this week' })).toBeVisible();
  await cara.getByRole('button', { name: 'Customize' }).click();
  await cara
    .getByRole('radiogroup', { name: 'Size of Tasks' })
    .getByRole('radio', { name: 'Full width' })
    .click();
  await cara.getByRole('button', { name: 'Done' }).click();
  await expect(cara.locator('section[aria-labelledby="widget-tasks-progress"]')).toHaveAttribute(
    'data-size',
    'lg',
  );

  const shots = process.env.SLS_SHOTS;
  if (shots) {
    await cara.screenshot({ path: `${shots}/dashboard.png`, fullPage: true });
    await cara.goto(`/schedule?date=${day}&view=day&optimize=1`);
    await expect(cara.getByRole('dialog', { name: 'A better day' })).toBeVisible();
    await cara.screenshot({ path: `${shots}/better-day.png` });
  }
});
