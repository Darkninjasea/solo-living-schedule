import { expect, test, type Page } from '@playwright/test';
import { manilaDate, signIn } from './fixtures';

test.describe.configure({ mode: 'serial' });

const today = manilaDate(0);
const tomorrow = manilaDate(1);

async function fillEvent(page: Page, title: string, date: string, start: string, end: string) {
  await page.getByRole('button', { name: 'New event' }).click();
  const dialog = page.getByRole('dialog', { name: 'New event' });
  await dialog.getByLabel('Title').fill(title);
  await dialog.getByLabel('Starts').fill(date);
  await dialog.getByLabel('Start time').fill(start);
  await dialog.getByLabel('Ends').fill(date);
  await dialog.getByLabel('End time').fill(end);
  return dialog;
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test('tasks: quick add, complete, and overdue grouping', async ({ page }) => {
  await page
    .getByRole('navigation', { name: 'Modules' })
    .getByRole('link', { name: /^Tasks/ })
    .click();
  await expect(page.getByRole('heading', { name: 'Tasks', level: 1 })).toBeVisible();

  await page.getByLabel('New task').fill('Buy rice and eggs');
  await page.getByLabel('New task').press('Enter');
  const todayGroup = page.getByRole('region', { name: /^Today/ });
  await expect(todayGroup.getByText('Buy rice and eggs')).toBeVisible();

  // A task due yesterday lands in Overdue.
  await page.getByRole('button', { name: 'New task' }).click();
  const dialog = page.getByRole('dialog', { name: 'New task' });
  await dialog.getByLabel('Task').fill('Submit timesheet');
  await dialog.getByLabel('Due date').fill(manilaDate(-1));
  await dialog.getByLabel('Priority').selectOption('HIGH');
  await dialog.getByRole('button', { name: 'Add task' }).click();
  const overdue = page.getByRole('region', { name: /^Overdue/ });
  await expect(overdue.getByText('Submit timesheet')).toBeVisible();
  await expect(overdue.getByText('High')).toBeVisible();

  // Completing removes it from the open list and shows it under completed.
  await page.getByRole('checkbox', { name: 'Complete "Buy rice and eggs"' }).click();
  await expect(page.getByRole('region', { name: /^Today/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Show completed' }).click();
  await expect(
    page.getByRole('checkbox', { name: 'Mark "Buy rice and eggs" as not done' }),
  ).toBeChecked();

  // The dashboard reflects real progress.
  await page.goto('/');
  const widget = page.getByRole('region', { name: 'Tasks' });
  await expect(widget.getByText('50%')).toBeVisible();
  await expect(widget.getByText('Submit timesheet')).toBeVisible();
});

test('events: conflicts are warned about, never saved silently', async ({ page }) => {
  await page.goto(`/schedule?view=week&date=${tomorrow}`);
  let dialog = await fillEvent(page, 'Dentist', tomorrow, '10:00', '11:00');
  await dialog.getByLabel('Category').selectOption({ label: 'Appointments' });
  await dialog.getByRole('button', { name: 'Add event' }).click();
  await expect(page.getByRole('button', { name: /^Dentist, 10:00/ })).toBeVisible();

  dialog = await fillEvent(page, 'Team call', tomorrow, '10:30', '11:30');
  await dialog.getByRole('button', { name: 'Add event' }).click();
  const conflict = page.getByRole('dialog', { name: 'This overlaps something else' });
  await expect(conflict.getByRole('listitem').getByText('Dentist', { exact: true })).toBeVisible();

  // Going back saves nothing.
  await conflict.getByRole('button', { name: 'Go back' }).click();
  await expect(conflict).toBeHidden();
  await dialog.getByRole('button', { name: 'Add event' }).click();
  await page
    .getByRole('dialog', { name: 'This overlaps something else' })
    .getByRole('button', { name: 'Save anyway' })
    .click();
  await expect(
    page.getByRole('button', { name: /^Team call, .*overlaps another item/ }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: /^Dentist, .*overlaps another item/ }),
  ).toBeVisible();
});

test('events: drag to reschedule in the week view', async ({ page }) => {
  await page.goto(`/schedule?view=week&date=${tomorrow}`);
  const block = page.getByRole('button', { name: /^Dentist, 10:00/ });
  // Bring the block to the top of the grid so the three-hour drag stays on screen, whatever time
  // of day the calendar first scrolled to.
  await block.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  const box = (await block.boundingBox())!;
  const saved = page.waitForResponse(
    (r) => r.url().includes('/occurrences/') && r.request().method() === 'PUT',
  );
  await page.mouse.move(box.x + box.width / 2, box.y + 8);
  await page.mouse.down();
  // 48 px per hour: drag down by three hours (to 1:00 PM).
  for (let i = 1; i <= 12; i++) await page.mouse.move(box.x + box.width / 2, box.y + 8 + i * 12);
  await page.mouse.up();
  expect((await saved).status()).toBe(200);
  await page.reload();
  await expect(page.getByRole('button', { name: /^Dentist, 1:00\s?PM/ })).toBeVisible();
});

test('routines: create a morning routine and check off steps for today', async ({ page }) => {
  await page.goto('/schedule?tab=routines');
  await page.getByRole('button', { name: 'New morning routine' }).click();
  const dialog = page.getByRole('dialog', { name: 'New routine' });
  await dialog.getByLabel('Starts').fill(manilaDate(-1));
  await dialog.getByLabel('Ends').fill(manilaDate(-1));
  await dialog.getByLabel('Step 1', { exact: true }).fill('Drink a glass of water');
  await dialog.getByRole('button', { name: 'Add step' }).click();
  await dialog.getByLabel('Step 2', { exact: true }).fill('Stretch');
  await dialog.getByRole('button', { name: 'Add routine' }).click();

  const card = page.getByRole('article', { name: 'Morning routine' });
  await expect(card.getByText('Drink a glass of water')).toBeVisible();
  await card.getByRole('checkbox').first().click();
  await expect(card.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');

  await page.reload();
  const reloaded = page.getByRole('article', { name: 'Morning routine' });
  await expect(reloaded.getByRole('checkbox').first()).toBeChecked();
  await expect(reloaded.getByRole('checkbox').nth(1)).not.toBeChecked();

  // A second identical routine is refused as a duplicate.
  await page.getByRole('button', { name: 'New morning routine' }).click();
  const again = page.getByRole('dialog', { name: 'New routine' });
  await again.getByLabel('Starts').fill(manilaDate(-1));
  await again.getByLabel('Ends').fill(manilaDate(-1));
  await again.getByRole('button', { name: 'Add routine' }).click();
  // The duplicate is refused outright, before any overlap prompt.
  await expect(again.getByText(/already repeats at this time/)).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'This overlaps something else' })).toHaveCount(0);
});

test('reminders become notifications with an unread badge', async ({ page }) => {
  test.setTimeout(60_000);
  // An event starting in 10 minutes with a 15-minute reminder is already due.
  const start = new Date(Math.ceil((Date.now() + 10 * 60_000) / 60_000) * 60_000);
  const end = new Date(start.getTime() + 30 * 60_000);
  const hm = (d: Date) =>
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Manila',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(d);
  const date = (d: Date) =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Manila',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);

  await page.goto(`/schedule?view=day&date=${date(start)}`);
  await page.getByRole('button', { name: 'New event' }).click();
  const dialog = page.getByRole('dialog', { name: 'New event' });
  await dialog.getByLabel('Title').fill('Call Mama');
  await dialog.getByLabel('Starts').fill(date(start));
  await dialog.getByLabel('Start time').fill(hm(start));
  await dialog.getByLabel('Ends').fill(date(end));
  await dialog.getByLabel('End time').fill(hm(end));
  await dialog.getByLabel('Reminder').selectOption({ label: '15 minutes before' });
  await dialog.getByRole('button', { name: 'Add event' }).click();
  const conflict = page.getByRole('dialog', { name: 'This overlaps something else' });
  // Near 6 AM or another planned hour the app asks first: wait for its answer either way.
  await expect(async () => {
    expect((await conflict.isVisible()) || (await dialog.isHidden())).toBe(true);
  }).toPass();
  if (await conflict.isVisible())
    await conflict.getByRole('button', { name: 'Save anyway' }).click();
  await expect(dialog).toBeHidden();

  // The job runs every 5 seconds in this test server; the badge polls every 30 seconds.
  await expect(page.getByTestId('unread-badge')).toBeVisible({ timeout: 45_000 });
  await page
    .getByRole('navigation', { name: 'Modules' })
    .getByRole('link', { name: /^Notifications/ })
    .click();
  const item = page.getByRole('button', { name: /Call Mama starts in 15 minutes/ });
  // Just after midnight another notice (a task turning overdue) can light the badge first;
  // the list refreshes when the next poll sees the count rise.
  await expect(item).toBeVisible({ timeout: 40_000 });
  await item.click();
  await expect(page).toHaveURL(/\/schedule\?view=day/);
  // Opening it marked it read (other notices, like the one above, may still be unread).
  await page.goto('/notifications');
  await expect(page.getByRole('button', { name: /Call Mama starts in 15 minutes/ })).toBeVisible();
  await expect(
    page.getByRole('button', { name: /Call Mama starts in 15 minutes \(unread\)/ }),
  ).toHaveCount(0);
});

test('week start preference changes the week view', async ({ page }) => {
  await page.goto('/settings#region');
  await page.getByLabel('Week starts on').selectOption('0');
  await expect(page.getByText('Week start saved')).toBeVisible();
  await page.goto(`/schedule?view=week&date=${today}`);
  const firstHeader = page.locator('[data-testid^="day-column-"]').first();
  const firstDay = (await firstHeader.getAttribute('data-testid'))!.replace('day-column-', '');
  expect(new Date(`${firstDay}T00:00:00Z`).getUTCDay()).toBe(0);
});
