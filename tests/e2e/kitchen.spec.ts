import { expect, test } from '@playwright/test';
import { signIn } from './fixtures';
import { addAdobo, cookAdobo } from './recipe-steps';
import { logManualSnack, logRiceAndWater, setTargetsAndFood } from './nutrition-steps';
import { addTinola, groceriesAndEat, planTinolaToday } from './meal-steps';
import { shopAndConfirm, useEggs } from './grocery-steps';
import { choresRoundTrip } from './household-steps';
import { habitAndGoal } from './habit-steps';

test('recipes: add, scale and cook step by step', async ({ page }) => {
  await signIn(page);
  await page.goto('/recipes');
  await addAdobo(page);
  await expect(
    page.getByRole('list', { name: 'Recipes' }).getByText('Chicken adobo'),
  ).toBeVisible();
  await cookAdobo(page);

  await page.getByRole('button', { name: 'Add Chicken adobo to favorites' }).click();
  await page.getByText('Favorites only').click();
  await expect(
    page.getByRole('button', { name: 'Remove Chicken adobo from favorites' }),
  ).toBeVisible();
  await page.getByLabel('Search recipes').fill('garlic');
  await expect(
    page.getByRole('list', { name: 'Recipes' }).getByText('Chicken adobo'),
  ).toBeVisible();
});

test('nutrition: targets, my foods, a logged snapshot, water and the week', async ({ page }) => {
  await signIn(page);
  await page.goto('/nutrition');
  await expect(page.getByRole('heading', { name: 'Nutrition Tracker' })).toBeVisible();
  await setTargetsAndFood(page);
  await logRiceAndWater(page);
  await logManualSnack(page);
  const week = page.getByRole('region', { name: 'Weekly report' });
  await expect(week.getByText('1 of 7 days logged')).toBeVisible();

  // Removing an entry updates the totals.
  await page
    .getByRole('region', { name: 'Snacks' })
    .getByRole('button', { name: 'Remove Banana cue' })
    .click();
  await expect(page.getByText('1,692 kcal left of 2,000 kcal')).toBeVisible();

  await page.getByRole('button', { name: 'Previous day' }).click();
  await expect(
    page.getByRole('region', { name: 'Lunch' }).getByText('Nothing logged.'),
  ).toBeVisible();

  // The dashboard shows today's totals against the targets.
  await page.goto('/');
  const widget = page.getByRole('region', { name: 'Calories & protein' });
  await expect(
    widget.getByRole('progressbar', { name: 'Calories: 308 kcal of 2,000 kcal' }),
  ).toBeVisible();
  await expect(widget).toContainText('580 ml water');
});

test('meal planner: plan a recipe, see the grocery list, confirm it as eaten', async ({ page }) => {
  await signIn(page);
  await page.goto('/recipes');
  await addTinola(page);
  await page.goto('/meals');
  await expect(page.getByRole('heading', { name: 'Meal Planner' })).toBeVisible();
  await planTinolaToday(page);
  // Planned is not eaten: the Nutrition Tracker has nothing for dinner yet.
  await page.goto('/nutrition');
  await expect(
    page.getByRole('region', { name: 'Dinner' }).getByText('Nothing logged.'),
  ).toBeVisible();
  await page.goto('/meals');
  await groceriesAndEat(page, '/nutrition');

  // Month view shows the meal; picking the day returns to the week.
  await page.goto('/meals');
  await page.getByRole('radio', { name: 'Month' }).click();
  await page.getByRole('button', { name: /: 1 meal$/ }).click();
  await expect(page.getByRole('radio', { name: 'Week' })).toBeChecked();
});

test('groceries: estimates stay estimates until a purchase is confirmed', async ({ page }) => {
  await signIn(page);
  await page.goto('/groceries');
  await expect(page.getByRole('heading', { name: 'Grocery Manager' })).toBeVisible();
  await shopAndConfirm(page);
  await useEggs(page);
  // One expense in Finance, for what was paid; the estimates never reached it.
  await page.goto('/finance');
  const entries = page.getByRole('list', { name: 'Entries' });
  await expect(entries.getByRole('button', { name: /Saturday market/ })).toHaveCount(1);
  await expect(entries).toContainText('₱102.50');
  await expect(entries).not.toContainText('₱206.00');
});

test('household: daily and weekly chores, ticked off today', async ({ page }) => {
  await signIn(page);
  await page.goto('/household');
  await expect(page.getByRole('heading', { name: 'Household', level: 1 })).toBeVisible();
  await choresRoundTrip(page);
  await page.getByRole('button', { name: 'History of Wash the dishes' }).click();
  await expect(
    page.getByRole('dialog', { name: 'Wash the dishes: done' }).getByRole('listitem'),
  ).toHaveCount(1);
});

test('habits and goals: a streak, a calendar and a goal that counts the habit', async ({
  page,
}) => {
  await signIn(page);
  await page.goto('/habits');
  await expect(page.getByRole('heading', { name: 'Habit Tracker' })).toBeVisible();
  await habitAndGoal(page, '/goals');
});
