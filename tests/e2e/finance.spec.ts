import { expect, test, type Page } from '@playwright/test';
import { manilaDate, signIn } from './fixtures';

test.describe.configure({ mode: 'serial' });

const today = manilaDate(0);

const nav = (page: Page) => page.getByRole('navigation', { name: 'Modules' });

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test('finance: add expense and income, see totals and charts, export CSV', async ({ page }) => {
  await nav(page)
    .getByRole('link', { name: /^Finance/ })
    .click();
  await expect(page.getByRole('heading', { name: 'Finance', level: 1 })).toBeVisible();

  await page.getByRole('button', { name: 'Add expense' }).click();
  let dialog = page.getByRole('dialog', { name: 'Add expense' });
  await dialog.getByLabel('Amount (₱)').fill('1,250.50');
  await dialog.getByLabel('Description').fill('Weekly groceries');
  await dialog.getByLabel('Category').selectOption({ label: 'Groceries' });
  await dialog.getByLabel('Payment method').selectOption({ label: 'GCash' });
  await dialog.getByRole('button', { name: 'Add expense' }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole('button', { name: 'Add income' }).click();
  dialog = page.getByRole('dialog', { name: 'Add income' });
  await dialog.getByLabel('Amount (₱)').fill('abc');
  await dialog.getByLabel('Description').fill('Freelance logo');
  await dialog.getByRole('button', { name: 'Add income' }).click();
  await expect(dialog.getByText('Use an amount like 250 or 250.75')).toBeVisible();
  await dialog.getByLabel('Amount (₱)').fill('5000');
  await dialog.getByLabel('Category').selectOption({ label: 'Freelance' });
  await dialog.getByRole('button', { name: 'Add income' }).click();
  await expect(dialog).toBeHidden();

  const entries = page.getByRole('list', { name: 'Entries' });
  await expect(entries.getByText('Weekly groceries')).toBeVisible();
  await expect(entries.getByText('Groceries, GCash')).toBeVisible();
  await expect(entries.getByText('+₱5,000.00')).toBeVisible();
  await expect(
    page.getByRole('list', { name: 'Spending by category' }).getByText('Groceries'),
  ).toBeVisible();

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe(`transactions-${today.slice(0, 7)}.csv`);
});

test('budget: plan the month and get a daily allowance', async ({ page }) => {
  await page.goto('/budget');
  await page.getByRole('button', { name: /Plan this month|Edit plan/ }).click();
  const dialog = page.getByRole('dialog', { name: /^Budget for/ });
  await dialog.getByLabel('Planned income (₱)').fill('30000');
  await dialog.getByLabel('Planned savings (₱)').fill('5000');
  await dialog.getByRole('button', { name: 'Add category' }).click();
  await dialog.getByLabel('Category 1').selectOption({ label: 'Food' });
  await dialog.getByLabel('Amount for Food').fill('3000');
  await dialog.getByRole('button', { name: 'Save budget' }).click();
  await expect(dialog).toBeHidden();

  const living = page.getByRole('region', { name: 'Living budget' });
  await expect(living.getByText('Planned income')).toBeVisible();
  await expect(living.getByText('₱30,000.00')).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Daily allowance' }).getByText('a day'),
  ).toBeVisible();
  await expect(page.getByRole('region', { name: 'Categories' }).getByText('Food')).toBeVisible();
});

test('bills: add, pay once with a linked expense, undo from history', async ({ page }) => {
  await page.goto('/bills');
  await page.getByRole('button', { name: 'New bill' }).click();
  const dialog = page.getByRole('dialog', { name: 'New bill' });
  await dialog.getByLabel('Name').fill('Meralco');
  await dialog.getByLabel('Category').selectOption({ label: 'Electricity' });
  await dialog.getByLabel('Amount (₱)').fill('2300');
  await dialog.getByLabel('First due date').fill(today);
  await dialog.getByRole('button', { name: 'Add bill' }).click();
  await expect(dialog).toBeHidden();

  const soon = page.getByRole('region', { name: 'Due soon' });
  await expect(soon.getByText('Meralco')).toBeVisible();
  await expect(soon.getByText('Due today')).toBeVisible();

  await soon.getByRole('button', { name: 'Pay' }).click();
  const pay = page.getByRole('dialog', { name: 'Pay Meralco' });
  await pay.getByRole('button', { name: 'Record payment' }).click();
  await expect(pay).toBeHidden();
  await expect(page.getByRole('region', { name: 'Later' }).getByText('Meralco')).toBeVisible();

  // The payment became exactly one expense in Finance, marked as a bill.
  await page.goto('/finance');
  const entries = page.getByRole('list', { name: 'Entries' });
  await expect(entries.getByRole('button', { name: /Meralco/ })).toHaveCount(1);
  await entries.getByRole('button', { name: /Meralco/ }).click();
  await expect(page.getByRole('dialog', { name: 'Bill payment' })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.goto('/bills');
  await page.getByRole('button', { name: 'More for Meralco' }).click();
  await page.getByRole('menuitem', { name: 'History' }).click();
  const history = page.getByRole('dialog', { name: 'Meralco' });
  await history.getByRole('button', { name: 'Undo' }).click();
  await history.getByRole('button', { name: 'Confirm undo' }).click();
  await expect(page.getByText('Payment undone')).toBeVisible();
  await expect(history.getByText('No payments yet.')).toBeVisible();
});

test('savings: goals keep a ledger and never go below zero', async ({ page }) => {
  await page.goto('/savings');
  await page.getByRole('button', { name: 'New goal' }).click();
  const dialog = page.getByRole('dialog', { name: 'New savings goal' });
  await dialog.getByLabel('Name').fill('Emergency fund');
  await dialog.getByLabel('Target (₱)').fill('60000');
  await dialog.getByText('This is an emergency fund').click();
  await dialog.getByRole('button', { name: 'Add goal' }).click();
  await expect(dialog).toBeHidden();

  const goal = page.getByRole('listitem').filter({ hasText: 'Emergency fund' }).first();
  await goal.getByRole('button', { name: 'Add money' }).click();
  let entry = page.getByRole('dialog', { name: 'Emergency fund' });
  await entry.getByLabel('Amount (₱)').fill('15000');
  await entry.getByRole('button', { name: 'Add to savings' }).click();
  await expect(entry).toBeHidden();
  await expect(goal.getByText('₱15,000.00')).toBeVisible();
  await expect(goal.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25');

  await goal.getByRole('button', { name: 'Withdraw' }).click();
  entry = page.getByRole('dialog', { name: 'Emergency fund' });
  await entry.getByLabel('Amount (₱)').fill('20000');
  await entry.getByRole('button', { name: 'Record withdrawal' }).click();
  await expect(entry.getByText(/withdraw at most ₱15,000.00/)).toBeVisible();
});

test('dashboard shows the finance widgets from real records', async ({ page }) => {
  await expect(
    page.getByRole('region', { name: 'Daily allowance' }).getByText('to spend today'),
  ).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Monthly budget' }).getByText('left to live on'),
  ).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Savings' }).getByText('Emergency fund'),
  ).toBeVisible();
  await expect(page.getByRole('region', { name: 'Upcoming bills' })).toBeVisible();
});
