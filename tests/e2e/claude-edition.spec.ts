import { expect, test, type Page } from '@playwright/test';
import { manilaDate } from './fixtures';
import { addAdobo, cookAdobo } from './recipe-steps';
import { logManualSnack, logRiceAndWater, setTargetsAndFood } from './nutrition-steps';
import { addTinola, groceriesAndEat, planTinolaToday } from './meal-steps';
import { shopAndConfirm, useEggs } from './grocery-steps';
import { choresRoundTrip } from './household-steps';
import { habitAndGoal } from './habit-steps';
import { sleepRoundTrip } from './sleep-steps';
import { healthRoundTrip } from './health-steps';
import { intelligenceRoundTrip } from './intelligence-steps';

/**
 * The Claude edition (apps/web, `--mode claude-local`): the same screens with no server.
 * Data lives in the page's storage layer; here it is localStorage standing in for Claude's
 * private per-user storage. Every test starts from an empty store.
 */

const today = manilaDate(0);

/**
 * This file also runs against the on-device edition (`--mode device`, the GitHub Pages app),
 * which shows the same screens with its own wording about where data is kept and no Claude.
 */
const onDevice = () => test.info().project.name === 'device-edition';

const hm = (d: Date) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Manila',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(d);

const nav = (page: Page) => page.getByRole('navigation', { name: 'Modules' });

async function openSchedule(page: Page) {
  await nav(page)
    .getByRole('link', { name: /^Daily Schedule/ })
    .click();
  await expect(page.getByRole('heading', { name: 'Daily Schedule', level: 1 })).toBeVisible();
}

async function addEvent(page: Page, title: string, start: string, end: string, date = today) {
  await page.getByRole('button', { name: 'New event' }).click();
  const dialog = page.getByRole('dialog', { name: 'New event' });
  await dialog.getByLabel('Title').fill(title);
  await dialog.getByLabel('Starts').fill(date);
  await dialog.getByLabel('Start time').fill(start);
  await dialog.getByLabel('Ends').fill(date);
  await dialog.getByLabel('End time').fill(end);
  return dialog;
}

test('opens straight to the dashboard: no sign-in, no password, nothing invented', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page).toHaveURL(/#dashboard$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(
    page.getByText(onDevice() ? 'Saved on this device' : 'Saved in your Claude account'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
  // Empty storage means empty widgets, not sample figures.
  await expect(page.getByRole('region', { name: 'Account security' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: "Today's schedule" })).toBeVisible();
});

test('Together explains that this edition has no partner', async ({ page }) => {
  await page.goto('/#together');
  await expect(page.getByRole('heading', { name: 'Together', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Share your days with someone' })).toBeVisible();
  // No sharing choice in the forms: there is nobody to share with.
  await page.goto('/#tasks');
  await page.getByRole('button', { name: 'New task' }).click();
  await expect(page.getByRole('dialog').getByText('Who can see it')).toHaveCount(0);
});

test('pages keep a plain #name, so a link or reload reopens the same page', async ({ page }) => {
  await page.goto('/');
  await nav(page)
    .getByRole('link', { name: /^Tasks/ })
    .click();
  await expect(page).toHaveURL(/#tasks$/);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Tasks', level: 1 })).toBeVisible();

  await page.goto('/#schedule');
  await expect(page.getByRole('heading', { name: 'Daily Schedule', level: 1 })).toBeVisible();

  await nav(page)
    .getByRole('link', { name: /^Dashboard/ })
    .click();
  await nav(page)
    .getByRole('link', { name: /^Settings/ })
    .click();
  // "settings" is reserved by Claude, so the settings page is #preferences.
  await expect(page).toHaveURL(/#preferences$/);
  await page.goBack();
  await expect(page).toHaveURL(/#dashboard$/);
});

test('tasks and routines are saved and survive a reload', async ({ page }) => {
  await page.goto('/#tasks');
  await page.getByLabel('New task').fill('Pay the water bill');
  await page.getByLabel('New task').press('Enter');
  await expect(
    page.getByRole('region', { name: /^Today/ }).getByText('Pay the water bill'),
  ).toBeVisible();

  await openSchedule(page);
  await page
    .getByRole('tab', { name: 'Routines' })
    .or(page.getByRole('radio', { name: 'Routines' }))
    .first()
    .click();
  await page.getByRole('button', { name: 'New morning routine' }).click();
  const dialog = page.getByRole('dialog', { name: 'New routine' });
  await dialog.getByLabel('Starts').fill(manilaDate(-1));
  await dialog.getByLabel('Ends').fill(manilaDate(-1));
  await dialog.getByLabel('Step 1', { exact: true }).fill('Make the bed');
  await dialog.getByRole('button', { name: 'Add step' }).click();
  await dialog.getByLabel('Step 2', { exact: true }).fill('Water the plants');
  await dialog.getByRole('button', { name: 'Add routine' }).click();

  const card = page.getByRole('article', { name: 'Morning routine' });
  await card.getByRole('checkbox').first().click();
  await expect(card.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Daily Schedule', level: 1 })).toBeVisible();
  await page
    .getByRole('tab', { name: 'Routines' })
    .or(page.getByRole('radio', { name: 'Routines' }))
    .first()
    .click();
  const reloaded = page.getByRole('article', { name: 'Morning routine' });
  await expect(reloaded.getByRole('checkbox').first()).toBeChecked();
  await expect(reloaded.getByRole('checkbox').nth(1)).not.toBeChecked();

  // The same routine again is refused as a duplicate.
  await page.getByRole('button', { name: 'New morning routine' }).click();
  const again = page.getByRole('dialog', { name: 'New routine' });
  await again.getByLabel('Starts').fill(manilaDate(-1));
  await again.getByLabel('Ends').fill(manilaDate(-1));
  await again.getByRole('button', { name: 'Add routine' }).click();
  await expect(again.getByText(/already repeats at this time/)).toBeVisible();

  await page.goto('/#tasks');
  await expect(page.getByText('Pay the water bill')).toBeVisible();
});

test('overlapping events are warned about and only saved when confirmed', async ({ page }) => {
  await page.goto('/#schedule');
  let dialog = await addEvent(page, 'Dentist', '20:00', '21:00');
  await dialog.getByRole('button', { name: 'Add event' }).click();
  await expect(page.getByRole('button', { name: /^Dentist, / })).toBeVisible();

  dialog = await addEvent(page, 'Team call', '20:30', '21:30');
  await dialog.getByRole('button', { name: 'Add event' }).click();
  const conflict = page.getByRole('dialog', { name: 'This overlaps something else' });
  await expect(conflict.getByRole('listitem').getByText('Dentist', { exact: true })).toBeVisible();
  await conflict.getByRole('button', { name: 'Go back' }).click();
  await expect(page.getByRole('button', { name: /^Team call, / })).toHaveCount(0);

  await dialog.getByRole('button', { name: 'Add event' }).click();
  await conflict.getByRole('button', { name: 'Save anyway' }).click();
  await expect(
    page.getByRole('button', { name: /^Team call, .*overlaps another item/ }),
  ).toBeVisible();
});

test('a due reminder becomes a notification with an unread badge', async ({ page }) => {
  // Starts in 10 minutes with a 15-minute reminder, so the reminder is already due.
  const start = new Date(Math.ceil((Date.now() + 10 * 60_000) / 60_000) * 60_000);
  const end = new Date(start.getTime() + 30 * 60_000);
  const ymd = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(d);
  const startDate = ymd(start);
  const endDate = ymd(end);

  await page.goto('/#schedule');
  await page.getByRole('button', { name: 'New event' }).click();
  const dialog = page.getByRole('dialog', { name: 'New event' });
  await dialog.getByLabel('Title').fill('Call Mama');
  await dialog.getByLabel('Starts').fill(startDate);
  await dialog.getByLabel('Start time').fill(hm(start));
  await dialog.getByLabel('Ends').fill(endDate);
  await dialog.getByLabel('End time').fill(hm(end));
  await dialog.getByLabel('Reminder').selectOption({ label: '15 minutes before' });
  await dialog.getByRole('button', { name: 'Add event' }).click();
  await expect(dialog).toBeHidden();

  // Reminders are checked when the app opens and every minute while it is open. (The
  // automation engine may add today's briefing or review too, so only "at least one".)
  await page.reload();
  await expect(page.getByTestId('unread-badge')).toHaveText(/^[1-9]/, { timeout: 20_000 });
  await nav(page)
    .getByRole('link', { name: /^Notifications/ })
    .click();
  await expect(page.getByText('Call Mama starts in 15 minutes')).toBeVisible();
});

test('settings: name, week start and where data lives; no password or devices', async ({
  page,
}) => {
  await page.goto('/#preferences');
  await expect(page.getByRole('heading', { name: 'Your data' })).toBeVisible();
  await expect(
    page.getByText(
      onDevice() ? /saved on this device only/ : /saved privately in your Claude account/,
    ),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Password' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Signed-in devices' })).toHaveCount(0);

  await page.getByLabel('Name').fill('Ana');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByText('Name saved')).toBeVisible();

  await page.getByLabel('Week starts on').selectOption('0');
  await expect(page.getByText('Week start saved')).toBeVisible();

  await page.reload();
  await expect(page.getByLabel('Name')).toHaveValue('Ana');
  await page.goto('/#schedule');
  await page
    .getByRole('radio', { name: 'Week' })
    .or(page.getByRole('tab', { name: 'Week' }))
    .first()
    .click();
  const first = page.locator('[data-testid^="day-column-"]').first();
  const day = (await first.getAttribute('data-testid'))!.replace('day-column-', '');
  expect(new Date(`${day}T00:00:00Z`).getUTCDay()).toBe(0);
});

test('finance works without a server: expenses, a bill paid once, the budget', async ({ page }) => {
  await page.goto('/#finance');
  await page.getByRole('button', { name: 'Add expense' }).click();
  const expense = page.getByRole('dialog', { name: 'Add expense' });
  await expense.getByLabel('Amount (₱)').fill('320');
  await expense.getByLabel('Description').fill('Jeepney and lunch');
  await expense.getByRole('button', { name: 'Add expense' }).click();
  await expect(
    page.getByRole('list', { name: 'Entries' }).getByText('Jeepney and lunch'),
  ).toBeVisible();

  await page.goto('/#bills');
  await page.getByRole('button', { name: 'New bill' }).click();
  const bill = page.getByRole('dialog', { name: 'New bill' });
  await bill.getByLabel('Name').fill('PLDT');
  await bill.getByLabel('Category').selectOption({ label: 'Internet' });
  await bill.getByLabel('Amount (₱)').fill('1699');
  await bill.getByLabel('First due date').fill(today);
  await bill.getByRole('button', { name: 'Add bill' }).click();
  await page.getByRole('button', { name: 'Pay' }).click();
  await page
    .getByRole('dialog', { name: 'Pay PLDT' })
    .getByRole('button', { name: 'Record payment' })
    .click();
  await expect(page.getByRole('region', { name: 'Later' }).getByText('PLDT')).toBeVisible();

  await page.reload();
  await page.goto('/#budget');
  const living = page.getByRole('region', { name: 'Living budget' });
  await expect(living.getByText('Bills due this month')).toBeVisible();
  // The bill is reserved once, and its payment isn't counted again as spending.
  await expect(living.getByText('Bills due this month').locator('..').locator('..')).toContainText(
    '₱1,699.00',
  );
  await expect(living.getByText('Spent from it').locator('..').locator('..')).toContainText(
    '₱320.00',
  );
  await page.goto('/#finance');
  await expect(
    page.getByRole('list', { name: 'Entries' }).getByRole('button', { name: /PLDT/ }),
  ).toHaveCount(1);
});

test('recipes work without a server and survive a reload', async ({ page }) => {
  await page.goto('/#recipes');
  await addAdobo(page);
  await page.reload();
  await cookAdobo(page);
});

test('nutrition works without a server and survives a reload', async ({ page }) => {
  await page.goto('/#nutrition');
  await setTargetsAndFood(page);
  await logRiceAndWater(page);
  await logManualSnack(page);
  await page.reload();
  await expect(page.getByRole('region', { name: 'Lunch' }).getByText('White rice')).toBeVisible();
  await expect(
    page
      .getByRole('region', { name: 'Water' })
      .getByRole('progressbar', { name: 'Today: 580 ml of 2,000 ml' }),
  ).toBeVisible();
});

test('meal planner works without a server: a plan only counts once confirmed', async ({ page }) => {
  await page.goto('/#recipes');
  await addTinola(page);
  await page.goto('/#meals');
  await planTinolaToday(page);
  await page.reload();
  await groceriesAndEat(page, '/#nutrition');
});

test('groceries work without a server: one expense on confirmation, then inventory', async ({
  page,
}) => {
  await page.goto('/#groceries');
  await shopAndConfirm(page);
  await page.reload();
  await page.getByRole('radio', { name: 'Inventory' }).click();
  await useEggs(page);
  await page.goto('/#finance');
  await expect(
    page.getByRole('list', { name: 'Entries' }).getByRole('button', { name: /Saturday market/ }),
  ).toHaveCount(1);
});

test('household chores work without a server and survive a reload', async ({ page }) => {
  await page.goto('/#household');
  await choresRoundTrip(page);
  await page.reload();
  await expect(
    page
      .getByRole('region', { name: 'Today' })
      .getByRole('checkbox', { name: 'Done: Wash the dishes' }),
  ).toBeChecked();
});

test('habits and goals work without a server and survive a reload', async ({ page }) => {
  await page.goto('/#habits');
  await habitAndGoal(page, '/#goals');
  await page.reload();
  await expect(
    page.getByRole('listitem', { name: 'Walks this week' }).getByText('Reached'),
  ).toBeVisible();
});

test('sleep works without a server and survives a reload', async ({ page }) => {
  await page.goto('/#sleep');
  await expect(page.getByRole('heading', { name: 'Sleep Tracker' })).toBeVisible();
  await sleepRoundTrip(page);
  await page.reload();
  await expect(page.getByRole('region', { name: 'Last night', exact: true })).toContainText(
    '7h 00m',
  );
  await expect(
    page.getByRole('region', { name: 'Sleep reminders' }).getByRole('listitem'),
  ).toHaveText(/Bedtime at 10:30\sPM, every day/);
});

test('health works without a server', async ({ page }) => {
  await page.goto('/#health');
  await expect(page.getByRole('heading', { name: 'Health Checker AI', level: 1 })).toBeVisible();
  await healthRoundTrip(page);
});

test('the Health Checker uses Claude only after consent, and filters what it says', async ({
  page,
}) => {
  test.skip(onDevice(), 'The on-device edition has no Claude.');
  // A stand-in for Claude's `sample` capability, as the runtime would provide it.
  await page.addInitScript(() => {
    const prompts: string[] = [];
    (window as unknown as { __prompts: string[] }).__prompts = prompts;
    (window as unknown as { claude: unknown }).claude = {
      use: async (name: string) =>
        name === 'sample'
          ? {
              json: async (input: string) => {
                prompts.push(input);
                const followUp = input.includes('Q: Do you have a cough?');
                return {
                  summary: followUp
                    ? 'A sore throat with a dry cough.'
                    : 'A sore throat for two days.',
                  followUpQuestions: followUp ? [] : ['Do you have a cough?'],
                  possibleCauses: [
                    { name: 'A common cold', explanation: 'Often settles within a week.' },
                    { name: 'Strep throat', explanation: 'You definitely have strep throat.' },
                  ],
                  warningSigns: ['Trouble swallowing saliva'],
                  careLevel: 'ROUTINE',
                  careAdvice: 'Rest and drink fluids. It is nothing to worry about.',
                  selfCare: ['Warm drinks'],
                  appointmentSummary: 'I have had a sore throat for two days.',
                  uncertainty: 'I cannot examine you.',
                };
              },
            }
          : null,
    };
  });
  await page.goto('/#health');
  const form = page.getByRole('region', { name: 'Check a symptom' });
  const consent = form.getByRole('group', { name: 'AI consent' });
  await expect(consent).toContainText('AI checks are off');
  await expect(consent).toContainText('sent to Claude');
  await form.getByLabel("What's wrong?").fill('Sore throat');
  await form.getByLabel('For how long').fill('2');
  await form.getByRole('button', { name: 'Check', exact: true }).click();
  const result = page.getByRole('region', { name: 'Check result' });
  await expect(result.getByText('Safety rules only', { exact: true })).toBeVisible();
  await expect(result).toContainText('You have not agreed to send checks to the AI');
  expect(
    await page.evaluate(() => (window as unknown as { __prompts: string[] }).__prompts.length),
  ).toBe(0);

  await consent.getByRole('button', { name: 'I agree, use AI for checks' }).click();
  await expect(consent).toContainText('AI checks are on');
  await form.getByRole('button', { name: 'Check', exact: true }).click();
  await expect(result.getByText('AI answer, checked by safety rules')).toBeVisible();
  await expect(result).toContainText('A common cold.');
  await expect(result).not.toContainText('definitely');
  await expect(result).not.toContainText('nothing to worry about');
  await expect(result).toContainText('The app removed 2 AI statements');

  await result.getByLabel('Do you have a cough?').fill('Yes, a dry one');
  await result.getByRole('button', { name: 'Continue' }).click();
  await expect(result).toContainText('A sore throat with a dry cough.');
  const prompts = await page.evaluate(
    () => (window as unknown as { __prompts: string[] }).__prompts,
  );
  expect(prompts).toHaveLength(2);
  expect(prompts[1]).toContain('A: Yes, a dry one');
  expect(prompts[1]).toContain('Never diagnose');

  // Emergency signs are never sent to Claude.
  await form.getByLabel("What's wrong?").fill('My lips are swelling and I cannot breathe');
  await form.getByRole('button', { name: 'Check', exact: true }).click();
  await expect(page.getByRole('alert', { name: 'Emergency' })).toBeVisible();
  expect(
    await page.evaluate(() => (window as unknown as { __prompts: string[] }).__prompts.length),
  ).toBe(2);
});

test('intelligence works without a server or Claude: reports, automations, quick answers', async ({
  page,
}) => {
  // "settings" is reserved by Claude, so the settings page is #preferences.
  await intelligenceRoundTrip(page, async (path) => {
    await page.goto(`/#${path === '/settings' ? 'preferences' : path.slice(1)}`);
  });
});
