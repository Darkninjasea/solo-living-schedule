import { expect, type Page } from '@playwright/test';

/** Shared with the Claude edition spec: works on both builds. */
export async function addAdobo(page: Page) {
  await page.getByRole('button', { name: 'New recipe' }).click();
  const d = page.getByRole('dialog', { name: 'New recipe' });
  await d.getByLabel('Name').fill('Chicken adobo');
  await d.getByLabel('Servings').fill('2');
  await d.getByLabel('Ingredient 1', { exact: true }).fill('Chicken thighs');
  await d.getByLabel('Quantity 1').fill('0.5');
  await d.getByLabel('Unit 1').selectOption('kg');
  await d.getByRole('button', { name: 'Add ingredient' }).click();
  await d.getByLabel('Ingredient 2', { exact: true }).fill('Garlic');
  await d.getByLabel('Quantity 2').fill('3');
  await d.getByLabel('Unit 2').selectOption('clove');
  await d.getByLabel('Step 1', { exact: true }).fill('Brown the chicken.');
  await d.getByRole('button', { name: 'Add step' }).click();
  await d.getByLabel('Step 2', { exact: true }).fill('Simmer with soy and vinegar.');
  await d.getByLabel('Timer for step 2 (minutes)').fill('30');
  await d.getByRole('button', { name: 'Add recipe' }).click();
  await expect(d).toBeHidden();
}

export async function cookAdobo(page: Page) {
  await page.getByRole('button', { name: 'Chicken adobo', exact: true }).click();
  const view = page.getByRole('dialog', { name: 'Chicken adobo' });
  await expect(view.getByText('0.5 kg')).toBeVisible();
  await view.getByRole('button', { name: 'More servings' }).click();
  await view.getByRole('button', { name: 'More servings' }).click();
  await expect(view.getByText('1 kg')).toBeVisible();
  await expect(view.getByText('6 clove')).toBeVisible();
  await view.getByRole('button', { name: 'Start cooking' }).click();
  const cook = page.getByRole('dialog', { name: 'Chicken adobo' });
  await expect(cook.getByText('Cooking 4 servings')).toBeVisible();
  await cook.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(cook.getByText('Brown the chicken.')).toBeVisible();
  await cook.getByRole('button', { name: 'Next step' }).click();
  await expect(cook.getByText('Step 2 of 2')).toBeVisible();
  await expect(cook.getByText('30:00')).toBeVisible();
  await expect(cook.getByRole('button', { name: 'Start timer' })).toBeVisible();
  await cook.getByRole('button', { name: 'Done' }).click();
}
