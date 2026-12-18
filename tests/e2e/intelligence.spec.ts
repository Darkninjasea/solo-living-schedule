import { expect, test } from '@playwright/test';
import { signIn } from './fixtures';
import { intelligenceRoundTrip } from './intelligence-steps';

test('intelligence without AI: reports, automations, quick answers and the cooking guide', async ({
  page,
}) => {
  await signIn(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Suggestions' })).toBeVisible();
  await intelligenceRoundTrip(page, async (path) => {
    await page.goto(path);
  });
});
