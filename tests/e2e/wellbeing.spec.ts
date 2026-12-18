import { expect, test } from '@playwright/test';
import { signIn } from './fixtures';
import { sleepRoundTrip } from './sleep-steps';
import { healthRoundTrip } from './health-steps';

test('sleep: a night across midnight, a CSV import and its removal, a goal and a reminder', async ({
  page,
}) => {
  await signIn(page);
  await page.goto('/sleep');
  await expect(page.getByRole('heading', { name: 'Sleep Tracker' })).toBeVisible();
  await sleepRoundTrip(page);
});

test('health: emergency stop, a rule-based check, records, a reading, an appointment and deletion', async ({
  page,
}) => {
  await signIn(page);
  await page.goto('/health');
  await expect(page.getByRole('heading', { name: 'Health Checker AI', level: 1 })).toBeVisible();
  await healthRoundTrip(page);
});
