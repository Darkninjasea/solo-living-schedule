import { expect, type Page } from '@playwright/test';

/** A daily habit marked done today, then a goal that counts it. Expects the Habit Tracker open. */
export async function habitAndGoal(page: Page, goalsPath: string) {
  await page.getByRole('button', { name: 'New habit' }).click();
  const d = page.getByRole('dialog', { name: 'New habit' });
  await d.getByLabel('Habit').fill('Walk 20 minutes');
  await d.getByLabel('Area').selectOption('exercise');
  await d.getByRole('button', { name: 'Sunday' }).click();
  await d.getByRole('button', { name: 'Add habit' }).click();
  await expect(d).toBeHidden();

  const card = page.getByRole('listitem', { name: 'Walk 20 minutes' });
  await expect(card).toContainText('every day, rest on sun');
  await expect(card).toContainText('0-day streak');
  await card.getByRole('button', { name: 'Mark Walk 20 minutes done today' }).click();
  await expect(card).toContainText('1-day streak');
  await expect(card.getByRole('button', { name: 'Undo Walk 20 minutes today' })).toBeVisible();

  await card
    .getByRole('button', { name: /^Walk 20 minutes/ })
    .first()
    .click();
  const cal = page.getByRole('dialog', { name: 'Walk 20 minutes' });
  await expect(cal.getByText(/1 done/)).toBeVisible();
  await cal.getByRole('button', { name: 'Done', exact: true }).click();

  await page.goto(goalsPath);
  await page.getByRole('button', { name: 'New goal' }).click();
  const g = page.getByRole('dialog', { name: 'New goal' });
  await g.getByLabel('Goal').fill('Walks this week');
  await g.getByRole('radio', { name: 'Each week' }).click();
  await g.getByLabel('Target').fill('5');
  await g.getByLabel('Unit').fill('walks');
  await g
    .getByLabel('Count a habit too (optional)')
    .selectOption({ label: 'Walk 20 minutes (each done day counts as 1)' });
  await g.getByRole('button', { name: 'Add goal' }).click();
  await expect(g).toBeHidden();
  const goal = page.getByRole('listitem', { name: 'Walks this week' });
  await expect(goal).toContainText('This week: 1 of 5 walks');

  await goal.getByRole('button', { name: 'Add progress' }).click();
  const detail = page.getByRole('dialog', { name: 'Walks this week' });
  await detail.getByLabel('Amount (walks)').fill('4');
  await detail.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(detail).toContainText('This week: 5 of 5 walks');
  await detail.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(goal.getByText('Reached')).toBeVisible();
}
