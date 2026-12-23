import { expect, type Page } from '@playwright/test';
import { manilaDate } from './fixtures';

/**
 * Logs last night across midnight, imports two earlier nights from a CSV file (one row
 * refused), deletes the import again, and sets a goal and a reminder.
 * Expects the Sleep Tracker open with no nights recorded.
 */
export async function sleepRoundTrip(page: Page) {
  await page.getByRole('button', { name: 'Log a night' }).click();
  const d = page.getByRole('dialog', { name: 'Log a night' });
  await d.getByLabel('Went to bed').fill('23:30');
  await d.getByLabel('Fell asleep (estimate)').fill('23:50');
  await d.getByLabel('Woke up', { exact: true }).fill('07:00');
  await d.getByLabel('Minutes awake in the night').fill('10');
  await expect(d.getByText('7h 30m', { exact: true })).toBeVisible();
  await expect(d.getByText('7h 00m', { exact: true })).toBeVisible();
  await d
    .getByRole('radiogroup', { name: 'Sleep quality' })
    .getByRole('radio', { name: '4', exact: true })
    .click();
  await d.getByLabel('Caffeinated drinks').fill('2');
  await d.getByRole('button', { name: 'Record night' }).click();
  await expect(d).toBeHidden();

  const lastNight = page.getByRole('region', { name: 'Last night', exact: true });
  await expect(lastNight).toContainText('7h 00m');
  await expect(lastNight).toContainText('7h 30m in bed, quality 4/5');

  // A second night for the same date is refused, not merged.
  await page.getByRole('button', { name: 'Log a night' }).click();
  const again = page.getByRole('dialog', { name: 'Log a night' });
  await again.getByRole('button', { name: 'Record night' }).click();
  await expect(
    page.getByText('A night is already recorded for this date. Edit it instead.'),
  ).toBeVisible();
  await again.getByRole('button', { name: 'Cancel' }).click();

  // Import: two earlier nights, and a row for today, which is already recorded.
  const csv = [
    'date,bedtime,wake,rem_minutes,deep_minutes,light_minutes',
    `${manilaDate(-2)},22:45,06:15,95,70,240`,
    `${manilaDate(-1)},23:10,06:40,,,`,
    `${manilaDate(0)},23:00,07:00,,,`,
  ].join('\n');
  const importer = page.getByRole('region', { name: 'Import sleep data' });
  await expect(importer.getByText('Apple Health')).toBeVisible();
  await importer.getByLabel('Where the file came from').fill('My watch');
  await importer.getByLabel('Sleep CSV file').setInputFiles({
    name: 'sleep.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv),
  });
  await expect(importer.getByText('2 nights imported.')).toBeVisible();
  await expect(
    importer.getByText('Row 4 skipped: A night is already recorded for this date.'),
  ).toBeVisible();
  const nights = page.getByRole('region', { name: 'Recorded nights' });
  await expect(nights.getByText('Imported', { exact: true })).toHaveCount(2);

  // Picking another pillow shows that night on the moon; last night stays the figure below.
  const hero = page.getByRole('region', { name: 'Your last night' });
  await expect(hero).toContainText('7h 00m');
  const pillows = page.getByRole('list', { name: 'Last seven nights' }).getByRole('button');
  await expect(pillows).toHaveCount(3);
  await pillows.first().click();
  await expect(hero).toContainText('7h 30m');
  await expect(lastNight).toContainText('7h 00m');
  await page.getByLabel('Wake up at').fill('06:10');
  await expect(page.getByRole('region', { name: 'Tonight' })).toContainText(/11:10\sPM/);
  await expect(nights.getByText('REM 1h 35m, deep 1h 10m, light 4h 00m')).toBeVisible();

  await importer.getByRole('button', { name: 'Delete import and its nights' }).click();
  await expect(nights.getByText('Imported', { exact: true })).toHaveCount(0);
  await expect(nights.getByRole('listitem')).toHaveCount(1);

  // Goal and reminder.
  const goal = page.getByRole('region', { name: 'Sleep goal and routines' });
  await goal.getByLabel('Planned bedtime').fill('23:00');
  await goal.getByLabel('Planned wake-up').fill('06:30');
  await goal.getByLabel('Sleep goal (hours)').fill('7.5');
  await goal.getByRole('button', { name: 'Save goal' }).click();
  await expect(page.getByRole('region', { name: 'Sleep goal', exact: true })).toContainText(
    '0 of 1 nights',
  );

  const reminders = page.getByRole('region', { name: 'Sleep reminders' });
  await reminders.getByLabel('Reminder', { exact: true }).selectOption('BEDTIME');
  await reminders.getByLabel('Time', { exact: true }).fill('22:30');
  await reminders.getByRole('button', { name: 'Add reminder' }).click();
  await expect(reminders.getByRole('listitem')).toHaveText(/Bedtime at 10:30\sPM, every day/);
}
