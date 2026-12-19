import { expect, test, type Browser, type Page } from '@playwright/test';
import { manilaDate } from './fixtures';

/** accounts.spec.ts and together.spec.ts leave Cara (owner) and Dan (Household helper). */
const PASSWORD = 'adobo at kanin 2026';
const tomorrow = manilaDate(1);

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
 * V2 Phase 3: repeating tasks with comments and history, the agenda and free-time suggestions,
 * the shared household checklist, measured habits and achievements, and a shared challenge.
 */
test('core life management for two', async ({ browser }) => {
  test.setTimeout(180_000);
  const cara = await signInAs(browser, 'cara');

  // A repeating task: completing it brings the next one.
  await cara.goto('/tasks');
  await cara.getByRole('button', { name: 'New task' }).click();
  let dialog = cara.getByRole('dialog');
  await dialog.getByLabel('Task', { exact: true }).fill('Water the plants');
  await dialog.getByLabel('Due date').fill(manilaDate(0));
  await dialog.getByLabel('Repeats').selectOption('daily');
  await dialog.getByRole('button', { name: 'Add task' }).click();
  const row = cara.getByTestId('task-row').filter({ hasText: 'Water the plants' });
  await expect(row.getByText('Every day')).toBeVisible();
  await row.getByRole('checkbox', { name: 'Complete "Water the plants"' }).click();
  await expect(cara.getByText(/Next one: tomorrow/)).toBeVisible();
  // The next one is open, due tomorrow.
  await expect(
    cara.getByTestId('task-row').filter({ hasText: 'Water the plants' }).getByText('Tomorrow'),
  ).toBeVisible();

  // Comments and history on a task.
  await cara
    .getByTestId('task-row')
    .filter({ hasText: 'Water the plants' })
    .getByRole('button', { name: 'Water the plants' })
    .first()
    .click();
  dialog = cara.getByRole('dialog');
  await dialog.getByRole('radio', { name: 'Comments' }).click();
  await dialog.getByLabel('Add a comment').fill('Use the blue watering can');
  await dialog.getByRole('button', { name: 'Comment' }).click();
  await expect(dialog.getByText('Use the blue watering can')).toBeVisible();
  await dialog.getByRole('radio', { name: 'History' }).click();
  await expect(dialog.getByText('created it')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).last().click();

  // The agenda, and free times offered when something overlaps.
  await cara.goto(`/schedule?date=${tomorrow}&view=day`);
  await cara.getByRole('button', { name: 'New event' }).click();
  dialog = cara.getByRole('dialog', { name: 'New event' });
  await dialog.getByLabel('Title').fill('Market run');
  await dialog.getByLabel('Starts').fill(tomorrow);
  await dialog.getByLabel('Start time').fill('10:00');
  await dialog.getByLabel('Ends').fill(tomorrow);
  await dialog.getByLabel('End time').fill('11:00');
  await dialog.getByRole('button', { name: 'Add event' }).click();
  await expect(dialog).toHaveCount(0);
  await cara.getByRole('button', { name: 'New event' }).click();
  dialog = cara.getByRole('dialog', { name: 'New event' });
  await dialog.getByLabel('Title').fill('Call the plumber');
  await dialog.getByLabel('Starts').fill(tomorrow);
  await dialog.getByLabel('Start time').fill('10:30');
  await dialog.getByLabel('Ends').fill(tomorrow);
  await dialog.getByLabel('End time').fill('11:00');
  await dialog.getByRole('button', { name: 'Add event' }).click();
  const clash = cara.getByRole('dialog', { name: 'This overlaps something else' });
  await expect(clash.getByText('Free at these times instead')).toBeVisible();
  await clash.getByRole('list', { name: 'Free times' }).getByRole('button').first().click();
  await expect(clash).toHaveCount(0);
  await expect(cara.getByText('Event added').last()).toBeVisible();
  await cara
    .getByRole('radiogroup', { name: 'Calendar view' })
    .getByRole('radio', { name: 'Agenda' })
    .click();
  const agenda = cara.getByRole('list', { name: 'Agenda' });
  await expect(agenda.getByTestId('agenda-item').filter({ hasText: 'Market run' })).toBeVisible();
  await expect(
    agenda.getByTestId('agenda-item').filter({ hasText: 'Call the plumber' }),
  ).toBeVisible();

  // The shared household checklist: taking turns.
  await cara.goto('/household');
  await expect(cara.getByRole('heading', { name: 'Shared household checklist' })).toBeVisible();
  await cara.getByRole('button', { name: 'Add Wash dishes' }).click();
  await expect(cara.getByText('Added Wash dishes')).toBeVisible();
  const today = cara.getByRole('region', { name: 'Today' });
  await expect(
    today.locator('li', { hasText: 'Wash dishes' }).getByText('Your turn'),
  ).toBeVisible();

  // A measured habit and its first achievement.
  await cara.goto('/habits');
  await cara.getByRole('button', { name: 'New habit' }).click();
  dialog = cara.getByRole('dialog');
  await dialog.getByLabel('Habit', { exact: true }).fill('Read');
  await dialog.getByLabel('Area').selectOption('reading');
  await dialog.getByLabel('Measured in').selectOption('pages');
  await dialog.getByLabel('Each day (optional)').fill('20');
  await dialog.getByRole('button', { name: /Add habit|Save/ }).click();
  const card = cara.getByRole('listitem', { name: 'Read', exact: true });
  await expect(card.getByText(/Today: 0 of 20 pages/)).toBeVisible();
  await card.getByLabel('Add pages for Read').fill('25');
  await card.getByRole('button', { name: 'Add' }).click();
  await expect(cara.getByText('Read: done for today')).toBeVisible();
  const achievements = cara.locator('#achievements');
  await expect(
    achievements
      .getByRole('listitem')
      .filter({ hasText: 'First step' })
      .getByText(/Earned/),
  ).toBeVisible();

  // A shared challenge, from an idea.
  await cara.goto('/together');
  const panel = cara.locator('#challenges');
  await panel.getByRole('button', { name: 'New challenge' }).click();
  dialog = cara.getByRole('dialog', { name: 'New challenge' });
  await dialog.getByRole('button', { name: 'Sleep before 11 PM' }).click();
  await dialog.getByRole('button', { name: 'Start challenge' }).click();
  await expect(cara.getByText('Started “Sleep before 11 PM” with Dan')).toBeVisible();
  const challenge = panel.getByRole('listitem', { name: 'Sleep before 11 PM' });
  await challenge.getByRole('button', { name: 'Done today' }).click();
  await expect(challenge.getByText('done today').first()).toBeVisible();

  // Dan sees it, with Cara's day done, and does his.
  const dan = await signInAs(browser, 'dan.cruz');
  await dan.goto('/notifications');
  await expect(
    dan.getByText('Cara Lim started a challenge with you: “Sleep before 11 PM”'),
  ).toBeVisible();
  await dan.goto('/together');
  const his = dan.locator('#challenges').getByRole('listitem', { name: 'Sleep before 11 PM' });
  await expect(his.getByText('1/7 days').first()).toBeVisible();
  await his.getByRole('button', { name: 'Done today' }).click();
  await expect(his.getByRole('button', { name: 'Undo today' })).toBeVisible();

  // Screenshots for a visual check, when asked for (SLS_SHOTS=dir).
  const shots = process.env.SLS_SHOTS;
  if (shots) {
    await cara.goto('/habits');
    await expect(cara.locator('#achievements')).toBeVisible();
    await cara.screenshot({ path: `${shots}/habits.png`, fullPage: true });
    await cara.goto('/household');
    await cara.screenshot({ path: `${shots}/household.png`, fullPage: true });
    await cara.goto('/together');
    await cara.locator('#challenges').screenshot({ path: `${shots}/challenges.png` });
    await cara.goto(`/schedule?date=${manilaDate(0)}&view=agenda`);
    await expect(cara.getByRole('list', { name: 'Agenda' })).toBeVisible();
    await cara.screenshot({ path: `${shots}/agenda.png`, fullPage: true });
  }

  await cara.context().close();
  await dan.context().close();
});
