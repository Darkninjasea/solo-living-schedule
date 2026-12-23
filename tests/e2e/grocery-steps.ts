import { expect, type Page } from '@playwright/test';

/** A shopping trip from list to Finance and inventory. Expects the Grocery Manager open. */
export async function shopAndConfirm(page: Page) {
  await page.getByRole('button', { name: 'New list' }).click();
  const create = page.getByRole('dialog', { name: 'New shopping list' });
  await create.getByLabel('Name').fill('Saturday market');
  await create.getByRole('button', { name: 'Create list' }).click();
  await expect(create).toBeHidden();

  const list = page.getByRole('region', { name: 'Saturday market' });
  await list.getByLabel('Item', { exact: true }).fill('Eggs');
  await list.getByLabel('Quantity').fill('12');
  await list.getByLabel('Unit').selectOption('piece');
  await list.getByLabel('Estimated ₱').fill('96');
  await list.getByLabel('Goes in').selectOption('FRIDGE');
  await list.getByRole('button', { name: 'Add item' }).click();
  await expect(list.getByRole('list', { name: 'Items' })).toContainText('Eggs');
  await list.getByLabel('Item', { exact: true }).fill('Rice');
  await list.getByLabel('Quantity').fill('2');
  await list.getByLabel('Unit').selectOption('kg');
  await list.getByLabel('Estimated ₱').fill('110');
  await list.getByLabel('Goes in').selectOption('PANTRY');
  await list.getByRole('button', { name: 'Add item' }).click();
  await expect(list.getByRole('list', { name: 'Items' })).toContainText('Rice');
  await expect(list.getByText('₱206.00')).toBeVisible();

  await list.getByRole('checkbox', { name: 'Bought Eggs' }).click();
  const paid = list.getByLabel('Price paid for Eggs');
  await paid.fill('102.50');
  await paid.press('Enter');
  await expect(list.getByText('₱102.50')).toBeVisible();

  await list.getByRole('button', { name: 'Confirm purchase' }).click();
  const confirm = page.getByRole('dialog', { name: 'Confirm purchase' });
  await expect(confirm.getByLabel('Amount paid (₱)')).toHaveValue('102.50');
  await confirm.getByRole('button', { name: 'Confirm purchase' }).click();
  await expect(confirm).toBeHidden();
  await expect(list.getByText('Purchase confirmed.')).toBeVisible();
  await expect(list.getByRole('button', { name: 'Confirm purchase' })).toHaveCount(0);

  await page.getByRole('radio', { name: 'Inventory' }).click();
  const stock = page.getByRole('list', { name: 'Inventory' });
  await expect(stock.getByRole('listitem').filter({ hasText: 'Eggs' })).toContainText('12 piece');
  await expect(stock).not.toContainText('Rice');
}

/** Using stock down to its warning level shows the warning. Expects the Inventory tab open. */
export async function useEggs(page: Page) {
  const eggs = page
    .getByRole('list', { name: 'Inventory' })
    .getByRole('listitem')
    .filter({ hasText: 'Eggs' });
  await eggs.getByRole('button', { name: 'Edit Eggs' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit Eggs' });
  await edit.getByLabel('Warn when at or below (optional)').fill('3');
  await edit.getByRole('button', { name: 'Save item' }).click();
  await expect(edit).toBeHidden();
  await eggs.getByRole('button', { name: 'Use or add' }).click();
  const use = page.getByRole('dialog', { name: 'Eggs' });
  await use.getByLabel('How much (piece)').fill('10');
  await use.getByRole('button', { name: 'Save' }).click();
  await expect(use).toBeHidden();
  await expect(eggs).toContainText('2 piece');
  await expect(eggs.getByText('Running low')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Check your stock' })).toContainText(
    '1 running low',
  );

  // The shelves show it too, and one tap puts it on a shopping list, once.
  const shelves = page.getByRole('region', { name: 'Your kitchen shelves' });
  await shelves.getByRole('button', { name: 'Add Eggs to your shopping list' }).click();
  await expect(shelves.getByRole('button', { name: 'Eggs, low and on your list' })).toBeVisible();
  await page.getByRole('radio', { name: 'Shopping lists' }).click();
  await page.getByRole('button', { name: /^Groceries/ }).click();
  await expect(
    page.getByRole('region', { name: 'Groceries' }).getByRole('list', { name: 'Items' }),
  ).toContainText('Eggs');
  await page.getByRole('radio', { name: 'Inventory' }).click();
}
