import { expect, type Page } from '@playwright/test';

/** Adds a daily and a weekly chore, ticks today's off, and undoes it. Expects Household open. */
export async function choresRoundTrip(page: Page) {
  await page.getByRole('button', { name: 'New chore' }).click();
  let d = page.getByRole('dialog', { name: 'New chore' });
  await d.getByLabel('Chore').fill('Wash the dishes');
  await d.getByLabel('Category').selectOption('kitchen');
  await d.getByRole('radio', { name: 'Daily' }).click();
  await d.getByLabel('Reminder (optional)').fill('19:30');
  await d.getByRole('button', { name: 'Add chore' }).click();
  await expect(d).toBeHidden();

  await page.getByRole('button', { name: 'New chore' }).click();
  d = page.getByRole('dialog', { name: 'New chore' });
  await d.getByLabel('Chore').fill('Laundry');
  await d.getByLabel('Category').selectOption('laundry');
  await d.getByRole('radio', { name: 'Weekly' }).click();
  // Saturday is on by default; add Wednesday.
  await d.getByRole('button', { name: 'Wednesday' }).click();
  await d.getByRole('button', { name: 'Add chore' }).click();
  await expect(d).toBeHidden();

  const all = page.getByRole('region', { name: 'All chores' });
  await expect(all).toContainText('Every Wednesday and Saturday');
  await expect(all).toContainText('Every day, reminder at 19:30');

  const today = page.getByRole('region', { name: 'Today' });
  const dishes = today.getByRole('checkbox', { name: 'Done: Wash the dishes' });
  await dishes.click();
  await expect(dishes).toBeChecked();
  await expect(all).toContainText('last done');
  await dishes.click();
  await expect(dishes).not.toBeChecked();
  await dishes.click();
  await expect(dishes).toBeChecked();
}
