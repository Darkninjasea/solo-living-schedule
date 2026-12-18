import { expect, type Page } from '@playwright/test';

/** A recipe with per-serving nutrition and ingredient costs. Expects the Recipe Library open. */
export async function addTinola(page: Page) {
  await page.getByRole('button', { name: 'New recipe' }).click();
  const d = page.getByRole('dialog', { name: 'New recipe' });
  await d.getByLabel('Name').fill('Tinola');
  await d.getByLabel('Servings').fill('4');
  await d.getByLabel('Ingredient 1', { exact: true }).fill('Chicken');
  await d.getByLabel('Quantity 1').fill('1');
  await d.getByLabel('Unit 1').selectOption('kg');
  await d.getByLabel('Estimated cost 1').fill('260');
  await d.getByRole('button', { name: 'Add ingredient' }).click();
  await d.getByLabel('Ingredient 2', { exact: true }).fill('Sayote');
  await d.getByLabel('Quantity 2').fill('2');
  await d.getByLabel('Unit 2').selectOption('piece');
  await d.getByLabel('Estimated cost 2').fill('40');
  await d.getByLabel('Step 1', { exact: true }).fill('Simmer everything.');
  await d.getByLabel('Calories (kcal)').fill('300');
  await d.getByLabel('Protein (g)').fill('28');
  await d.getByLabel('Carbs (g)').fill('8');
  await d.getByLabel('Fat (g)').fill('16');
  await d.getByLabel('Fiber (g)').fill('2');
  await d.getByRole('button', { name: 'Add recipe' }).click();
  await expect(d).toBeHidden();
}

/** Plans Tinola for today's dinner from the week view. Expects the Meal Planner open. */
export async function planTinolaToday(page: Page) {
  const today = page.getByRole('region').filter({ has: page.getByText('Today', { exact: true }) });
  await today.getByRole('button', { name: /^Plan dinner for / }).click();
  const d = page.getByRole('dialog', { name: 'Plan a meal' });
  await d.getByLabel('Recipe').selectOption({ label: 'Tinola' });
  await d.getByLabel('Servings').fill('2');
  await expect(d.getByText('Estimated 600 kcal, ₱150.00 in ingredients.')).toBeVisible();
  await d.getByRole('button', { name: 'Plan meal' }).click();
  await expect(d).toBeHidden();
  await expect(today.getByRole('button', { name: /Tinola/ })).toBeVisible();
  return today;
}

/** Grocery list, then confirm the meal as eaten and check it reached the Nutrition Tracker. */
export async function groceriesAndEat(page: Page, nutritionPath: string) {
  await page.getByRole('button', { name: 'Grocery list' }).click();
  const g = page.getByRole('dialog', { name: 'Grocery list from your plan' });
  await expect(g.getByRole('row', { name: /Chicken/ })).toContainText('0.5 kg');
  await expect(g.getByRole('row', { name: /Sayote/ })).toContainText('1 piece');
  await expect(g.getByText('₱150.00')).toBeVisible();
  await g.getByRole('button', { name: 'Done' }).click();

  const today = page.getByRole('region').filter({ has: page.getByText('Today', { exact: true }) });
  await today.getByRole('button', { name: /Tinola/ }).click();
  await page
    .getByRole('dialog', { name: 'Tinola' })
    .getByRole('button', { name: 'Mark as eaten' })
    .click();
  const eaten = page.getByRole('dialog', { name: 'Did you eat Tinola?' });
  await eaten.getByLabel('Servings eaten').fill('1');
  await expect(eaten.getByText('Adds 300 kcal (estimate) to dinner.')).toBeVisible();
  await eaten.getByRole('button', { name: 'Mark as eaten' }).click();
  await expect(eaten).toBeHidden();
  await expect(today.getByRole('button', { name: /Tinola/ })).toContainText('Eaten');
  await expect(page.getByRole('region', { name: 'Meal history' })).toContainText(
    '1 eaten, 0 skipped',
  );

  await page.goto(nutritionPath);
  await expect(page.getByRole('region', { name: 'Dinner' }).getByText('Tinola')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Dinner' })).toContainText('300 kcal');
}
