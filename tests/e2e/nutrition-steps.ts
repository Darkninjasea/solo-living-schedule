import { expect, type Page } from '@playwright/test';

/** Shared with the Claude edition spec: works on both builds. Expects the Nutrition page open. */
export async function setTargetsAndFood(page: Page) {
  await page.getByRole('button', { name: 'Targets' }).click();
  const t = page.getByRole('dialog', { name: 'Daily targets' });
  await t.getByLabel('Calories (kcal)').fill('2000');
  await t.getByLabel('Protein (g)').fill('80');
  await t.getByLabel('Water (ml)').fill('2000');
  await t.getByRole('button', { name: 'Save targets' }).click();
  await expect(t).toBeHidden();

  await page.getByRole('button', { name: 'My foods' }).click();
  await page
    .getByRole('dialog', { name: 'My foods' })
    .getByRole('button', { name: 'Add food' })
    .click();
  const add = page.getByRole('dialog', { name: 'Add a food' });
  await add.getByLabel('Name', { exact: true }).fill('White rice');
  await add.getByLabel('Form').selectOption('COOKED');
  await add.getByLabel('One serving is').fill('1 cup (158 g)');
  await add.getByLabel('Calories (kcal)').fill('205');
  await add.getByLabel('Protein (g)').fill('4.3');
  await add.getByLabel('Carbohydrates (g)').fill('44.5');
  await add.getByLabel('Fat (g)').fill('0.4');
  await add.getByLabel('Fiber (g)').fill('0.6');
  await add.getByRole('button', { name: 'Add food' }).click();
  const foods = page.getByRole('dialog', { name: 'My foods' });
  await expect(foods.getByRole('list', { name: 'Saved foods' })).toContainText('White rice');
  await foods.getByRole('button', { name: 'Done' }).click();
  await expect(foods).toBeHidden();
}

export async function logRiceAndWater(page: Page) {
  await page.getByRole('button', { name: 'Add to lunch' }).click();
  const log = page.getByRole('dialog', { name: 'Log food' });
  await log.getByRole('radio', { name: /White rice/ }).click();
  await log.getByLabel('Servings').fill('1.5');
  await expect(log.getByText('308 kcal, 6.5 g protein')).toBeVisible();
  await log.getByRole('button', { name: 'Log food' }).click();
  await expect(log).toBeHidden();

  await expect(page.getByRole('region', { name: 'Lunch' }).getByText('White rice')).toBeVisible();
  await expect(page.getByText('1,692 kcal left of 2,000 kcal')).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Protein: 6.5 g of 80 g' })).toBeVisible();

  const water = page.getByRole('region', { name: 'Water' });
  await water.getByRole('button', { name: 'Add 250 ml' }).click();
  await water.getByLabel('Other amount in ml').fill('330');
  await water.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(water.getByRole('progressbar', { name: 'Today: 580 ml of 2,000 ml' })).toBeVisible();
}

/** A manual entry with estimated numbers is labelled as an estimate. */
export async function logManualSnack(page: Page) {
  await page.getByRole('button', { name: 'Add to snacks' }).click();
  const log = page.getByRole('dialog', { name: 'Log food' });
  await log.getByRole('radio', { name: 'Enter manually' }).click();
  await log.getByLabel('Food', { exact: true }).fill('Banana cue');
  await log.getByLabel('Calories (kcal)').fill('210');
  await log.getByLabel('Protein (g)').fill('1.2');
  await log.getByLabel('Carbohydrates (g)').fill('45');
  await log.getByLabel('Fat (g)').fill('4');
  await log.getByLabel('Fiber (g)').fill('2.5');
  await log.getByRole('button', { name: 'Log food' }).click();
  await expect(log).toBeHidden();
  const snacks = page.getByRole('region', { name: 'Snacks' });
  await expect(snacks.getByText('Banana cue')).toBeVisible();
  await expect(snacks.getByText('Estimate')).toBeVisible();
  await expect(page.getByText('Some of these numbers are estimates')).toBeVisible();
}
