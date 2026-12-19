import { expect, test, type Browser, type Page } from '@playwright/test';
import { manilaDate } from './fixtures';

/** accounts.spec.ts and together.spec.ts leave Cara (owner) and Dan (Household helper). */
const PASSWORD = 'adobo at kanin 2026';
const today = manilaDate(0);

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

/**
 * V2 Phase 4: the private wellness page, a shared expense split and settled between the two,
 * and a meal planned for both that each person marks for themselves.
 */
test('personal management for two', async ({ browser }) => {
  test.setTimeout(180_000);
  const cara = await signInAs(browser, 'cara');

  // Wellness: a check-in with a private journal, exercise and water, then the week.
  await cara.goto('/wellness');
  await expect(cara.getByRole('heading', { name: 'Wellness', level: 1 })).toBeVisible();
  const checkin = cara.locator('#checkin');
  const scale = (name: string) => checkin.getByRole('radiogroup', { name });
  await scale('Mood').getByRole('radio', { name: '4: Good' }).click();
  await scale('Energy').getByRole('radio', { name: '3: Okay' }).click();
  await scale('Stress').getByRole('radio', { name: '2: A little' }).click();
  await checkin.getByLabel('Journal (optional)').fill('A calm Saturday.');
  await checkin.getByRole('button', { name: 'Check in' }).click();
  await expect(cara.getByText('Checked in for today')).toBeVisible();
  await expect(checkin.getByRole('button', { name: 'Update check-in' })).toBeVisible();

  await cara.locator('#exercise-activity').selectOption('walking');
  await cara.locator('#exercise-minutes').fill('40');
  await cara.getByRole('button', { name: 'Log exercise' }).click();
  await expect(cara.getByText('Logged 40 min of walking')).toBeVisible();
  await cara.getByRole('button', { name: '+ 250 ml' }).click();
  await expect(cara.getByText('0.3 L').first()).toBeVisible();
  const week = cara.getByRole('region', { name: 'This week' });
  await expect(week.getByText('40 / 150')).toBeVisible();
  await expect(week.getByText('110 active minutes to your weekly goal')).toBeVisible();
  await expect(week.getByText(/not medical advice/)).toBeVisible();

  // Shared expenses: Cara pays for groceries and splits them equally.
  await cara.goto('/shared-expenses');
  await cara.getByRole('button', { name: 'Add expense' }).click();
  let dialog = cara.getByRole('dialog', { name: 'Add a shared expense' });
  await dialog.getByLabel('What was it').fill('Groceries at the market');
  await dialog.getByLabel('Amount (₱)').fill('1200');
  await expect(dialog.getByText('Your share ₱600.00 · Dan’s share ₱600.00')).toBeVisible();
  await dialog.getByLabel('Also add my share to my own expenses').click();
  await dialog.getByRole('button', { name: 'Add expense' }).click();
  await expect(cara.getByTestId('balance')).toHaveText('Dan owes you ₱600.00');
  await expect(cara.getByText('In your expenses')).toBeVisible();

  // A meal for both of them, planned by Cara.
  await cara.goto(`/meals?date=${today}`);
  await cara.getByRole('button', { name: 'Plan a meal' }).click();
  dialog = cara.getByRole('dialog', { name: 'Plan a meal' });
  await dialog.getByRole('radio', { name: 'Something else' }).click();
  await dialog.locator('#plan-meal').selectOption('LUNCH');
  await dialog.locator('#plan-title').fill('Pancit canton');
  await expect(dialog.getByRole('radio', { name: 'Both of you' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await dialog.getByLabel('Servings').fill('2');
  await dialog.getByRole('button', { name: 'Plan meal' }).click();
  await expect(cara.getByText('Pancit canton planned')).toBeVisible();

  // Dan settles up and marks his own portion of the meal.
  const dan = await signInAs(browser, 'dan.cruz');
  await dan.goto('/shared-expenses');
  await expect(dan.getByTestId('balance')).toHaveText('You owe Cara ₱600.00');
  await dan.getByRole('button', { name: 'Settle up' }).click();
  dialog = dan.getByRole('dialog', { name: 'Settle up' });
  await expect(dialog.getByLabel('Amount (₱)')).toHaveValue('600.00');
  await dialog.getByLabel('Note (optional)').fill('GCash');
  await dialog.getByRole('button', { name: 'Record payment' }).click();
  await expect(dan.getByTestId('balance')).toHaveText('You’re all settled up');

  await dan.goto(`/meals?date=${today}&space=workspace`);
  await dan
    .getByRole('button', { name: /Pancit canton/ })
    .first()
    .click();
  dialog = dan.getByRole('dialog', { name: 'Pancit canton' });
  await dialog.getByRole('button', { name: 'I ate this' }).click();
  dialog = dan.getByRole('dialog', { name: 'Did you eat Pancit canton?' });
  await dialog.getByLabel('Servings eaten').fill('1');
  await dialog.getByRole('button', { name: 'Mark as eaten' }).click();
  await expect(dialog).toHaveCount(0);

  // Cara sees who has eaten, and that she still can.
  await cara.reload();
  await cara
    .getByRole('button', { name: /Pancit canton/ })
    .first()
    .click();
  dialog = cara.getByRole('dialog', { name: 'Pancit canton' });
  const eaters = dialog.getByRole('list', { name: 'Who it’s for' });
  await expect(eaters.getByRole('listitem').filter({ hasText: 'Dan' })).toContainText('Eaten');
  await expect(eaters.getByRole('listitem').filter({ hasText: 'You' })).toContainText('Not yet');
  await expect(dialog.getByRole('button', { name: 'I ate this' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).last().click();

  // Wellness stays Cara's: Dan, in Cara's workspace, doesn't get her page.
  await dan.goto('/wellness?space=workspace');
  await expect(dan.getByRole('heading', { name: 'Wellness', level: 1 })).toHaveCount(0);

  // Screenshots for a visual check, when asked for (SLS_SHOTS=dir).
  const shots = process.env.SLS_SHOTS;
  if (shots) {
    await cara.goto('/wellness');
    await expect(cara.getByText('40 / 150')).toBeVisible();
    await cara.screenshot({ path: `${shots}/wellness.png`, fullPage: true });
    await cara.goto('/shared-expenses');
    await expect(cara.getByTestId('balance')).toBeVisible();
    await cara.screenshot({ path: `${shots}/shared-expenses.png`, fullPage: true });
  }
});
