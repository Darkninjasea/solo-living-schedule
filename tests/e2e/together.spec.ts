import { expect, test, type Browser, type Page } from '@playwright/test';
import { manilaDate } from './fixtures';

/** accounts.spec.ts leaves Cara (owner) and Dan (her partner) connected. */
const PASSWORD = 'adobo at kanin 2026';

async function signInAs(browser: Browser, login: string): Promise<Page> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto('/login');
  await page.getByLabel('Email or username').fill(login);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  // Signed in once the app's own menu shows (the sign-in page has a heading of its own).
  await expect(page.getByRole('navigation', { name: 'Modules' })).toBeVisible();
  return page;
}

/**
 * V2 Phase 2: private and shared records, roles, and the Together page, seen by both people.
 */
test('two partners plan together, keep private things private, and see each other’s activity', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const tomorrow = manilaDate(1);
  const cara = await signInAs(browser, 'cara');
  const dan = await signInAs(browser, 'dan.cruz');

  // Cara's Together page: Dan joined and added a task; his own errand from before is private.
  await cara.goto('/together');
  await expect(cara.getByRole('heading', { name: 'You & Dan Cruz' })).toBeVisible();
  await expect(cara.getByText('Dan’s role: Partner')).toBeVisible();
  const caraFeed = cara.getByRole('list', { name: 'What happened' });
  await expect(caraFeed.getByText('Dan Cruz joined your workspace')).toBeVisible();
  await expect(
    caraFeed.getByText('Dan Cruz added the task “Pick up the laundry” to your tasks'),
  ).toBeVisible();
  await expect(cara.getByText('Dan’s private errand')).toHaveCount(0);

  // She makes him a Household helper.
  await cara.goto('/settings#partner');
  const roles = cara.getByRole('radiogroup', { name: 'Role' });
  await expect(roles.getByRole('radio', { name: /^Partner/ })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await roles.getByRole('radio', { name: /Household helper/ }).click();
  await expect(cara.getByText('Your partner is now a Household helper')).toBeVisible();
  await expect(cara.getByRole('switch', { name: 'Manage meals' })).toBeChecked();

  // A private task of hers: a lock in her list.
  await cara.goto('/tasks');
  await cara.getByRole('button', { name: 'New task' }).click();
  const taskDialog = cara.getByRole('dialog');
  await taskDialog.getByLabel('Task', { exact: true }).fill('Birthday surprise for Dan');
  await expect(taskDialog.getByRole('radio', { name: 'Shared with Dan' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await taskDialog.getByRole('radio', { name: 'Only me' }).click();
  await taskDialog.getByRole('button', { name: 'Add task' }).click();
  const row = cara.locator('li', { hasText: 'Birthday surprise for Dan' });
  await expect(row.getByText('Private')).toBeVisible();

  // Dan, in his own life: shares a plan of his with Cara.
  await dan.reload();
  const switcher = dan.getByRole('radiogroup', { name: 'Whose life you’re looking at' }).first();
  await switcher.getByRole('radio', { name: 'My life' }).click();
  await dan.goto(`/schedule?date=${tomorrow}&view=day`);
  await dan.getByRole('button', { name: 'New event' }).first().click();
  const eventDialog = dan.getByRole('dialog');
  await eventDialog.getByLabel('Title', { exact: true }).fill('Basketball with friends');
  // His own plans start private now that he is someone's partner.
  await expect(eventDialog.getByRole('radio', { name: 'Only me' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await eventDialog.getByRole('radio', { name: 'Shared with Cara' }).click();
  await eventDialog.getByRole('button', { name: 'Add event' }).click();
  await expect(eventDialog).toHaveCount(0);

  // His Together page: her role change, never her private task.
  await dan.goto('/together');
  await expect(dan.getByRole('heading', { name: 'You & Cara Lim' })).toBeVisible();
  await expect(dan.getByText('Your role: Household helper')).toBeVisible();
  const danFeed = dan.getByRole('list', { name: 'What happened' });
  await expect(danFeed.getByText('Cara Lim made you a Household helper')).toBeVisible();
  await expect(danFeed.getByText('You added “Basketball with friends”')).toBeVisible();
  await expect(dan.getByText('Birthday surprise for Dan')).toHaveCount(0);
  // The shared modules are in his menu.
  await switcher.getByRole('radio', { name: /Cara/ }).click();
  const nav = dan.getByRole('navigation', { name: 'Modules' });
  await expect(nav.getByText('Shared with you')).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Grocery Manager' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Sleep Tracker' })).toHaveCount(0);
  await nav.getByRole('link', { name: 'Grocery Manager' }).click();
  await expect(dan.getByRole('heading', { name: 'Grocery Manager' })).toBeVisible();
  await dan.goto('/sleep');
  await expect(dan).toHaveURL(/\/$/);

  // Cara sees his shared plan on her shared calendar, marked as his.
  await cara.goto('/together');
  const week = cara.locator('section', {
    has: cara.getByRole('heading', { name: 'Shared calendar' }),
  });
  const item = week.getByTestId('together-item').filter({ hasText: 'Basketball with friends' });
  // On a Sunday, tomorrow is in next week (weeks start on Monday).
  if (new Date(`${manilaDate(0)}T00:00:00Z`).getUTCDay() === 0) {
    await week.getByRole('button', { name: 'Next week' }).click();
  }
  await expect(item).toHaveAttribute('data-side', 'theirs');
  await week.getByRole('radio', { name: /Dan’s/ }).click();
  await expect(
    week.getByTestId('together-item').filter({ hasText: 'Birthday surprise' }),
  ).toHaveCount(0);

  // "Plan" in a free slot starts a shared event.
  const free = cara.locator('section', {
    has: cara.getByRole('heading', { name: 'Free together' }),
  });
  const plan = free.getByRole('button', { name: /^Plan something/ }).first();
  if ((await plan.count()) > 0) {
    await plan.click();
    const d = cara.getByRole('dialog');
    await expect(d.getByRole('radio', { name: 'Shared with Dan' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await d.getByRole('button', { name: 'Cancel' }).click();
  }

  // Screenshots for a visual check, when asked for (SLS_SHOTS=dir).
  const shots = process.env.SLS_SHOTS;
  if (shots) {
    await cara.goto('/together');
    await expect(cara.getByRole('list', { name: 'What happened' })).toBeVisible();
    await cara.screenshot({ path: `${shots}/together-desktop.png`, fullPage: true });
    await dan.setViewportSize({ width: 390, height: 844 });
    await dan.goto('/together');
    await expect(dan.getByRole('list', { name: 'What happened' })).toBeVisible();
    await dan.screenshot({ path: `${shots}/together-phone.png`, fullPage: true });
    await cara.goto('/settings#partner');
    await cara.locator('#partner').screenshot({ path: `${shots}/partner-roles.png` });
  }

  await cara.context().close();
  await dan.context().close();
});
