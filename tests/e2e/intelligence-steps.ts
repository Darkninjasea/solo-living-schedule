import { expect, type Page } from '@playwright/test';

/**
 * Phase 6 without an AI: calculated reports and suggestions, automation rules with a manual
 * run, quick answers, the cooking guide, and honest notices where AI would be needed.
 * `go` opens an app path ("/reports"), so the same steps run in both editions.
 */
export async function intelligenceRoundTrip(page: Page, go: (path: string) => Promise<void>) {
  // Settings: AI stays off until chosen; automations can run now and be switched off.
  await go('/settings');
  const ai = page.getByRole('region', { name: 'AI features' });
  await expect(ai).toBeVisible();
  const aiSwitch = ai.getByRole('switch', { name: 'Use AI features' });
  await expect(aiSwitch).not.toBeChecked();
  await aiSwitch.click();
  await expect(aiSwitch).toBeChecked();

  const automations = page.getByRole('region', { name: 'Automations' });
  await expect(automations.getByRole('switch', { name: 'Morning briefing' })).toBeChecked();
  await automations
    .getByRole('listitem')
    .filter({ has: page.getByRole('switch', { name: 'Morning briefing' }) })
    .getByRole('button', { name: 'Run now' })
    .click();
  await expect(page.getByText('Morning briefing sent to your notifications')).toBeVisible();
  const taskReminders = automations.getByRole('switch', { name: 'Task reminders' });
  await expect(taskReminders).toBeChecked();
  await taskReminders.click();
  await expect(taskReminders).not.toBeChecked();
  await page.reload();
  await expect(
    page
      .getByRole('region', { name: 'Automations' })
      .getByRole('switch', { name: 'Task reminders' }),
  ).not.toBeChecked();

  // The briefing arrived as a notification built from records (the engine may also have
  // caught up on today's scheduled one when the app started).
  await go('/notifications');
  await expect(page.getByText('Your morning briefing').first()).toBeVisible();

  // Reports: calculated figures; the written summary says why it can't run.
  await go('/reports');
  await expect(page.getByRole('heading', { name: 'Reports & Analytics', level: 1 })).toBeVisible();
  await page.getByRole('radio', { name: 'Month' }).click();
  await expect(page.getByText('Income', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Sleep' })).toContainText(
    'A description, not a health assessment.',
  );
  await expect(page.getByRole('region', { name: 'Summary in words' })).toContainText("can't run");
  await expect(page.getByRole('region', { name: 'Suggestions' })).toBeVisible();

  // Assistant: quick answers work without AI; the chat box says why it is off.
  await go('/assistant');
  await expect(page.getByRole('heading', { name: 'AI Assistant', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'What’s due this week?' }).click();
  await expect(page.getByRole('region', { name: 'Quick answers' })).toContainText(
    /due|No tasks or bills/,
  );
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeDisabled();

  // Cooking guide: stock matching and food safety without AI.
  await go('/cooking');
  await expect(page.getByRole('heading', { name: 'AI Cooking Guide', level: 1 })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Food safety' })).toContainText('74 °C (165 °F)');
  await expect(page.getByRole('region', { name: 'Recipe ideas' })).toContainText("can't run");
  await expect(page.getByRole('button', { name: 'Suggest recipes' })).toBeDisabled();
}
