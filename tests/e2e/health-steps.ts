import { expect, type Page } from '@playwright/test';
import { manilaDate } from './fixtures';

/**
 * Emergency stop, a rule-based check, records, a reading, an appointment, a summary, and
 * deleting everything. Expects the Health page open with no AI set up.
 */
export async function healthRoundTrip(page: Page) {
  await expect(page.getByRole('note', { name: 'Emergency numbers' })).toContainText('call 911');
  const form = page.getByRole('region', { name: 'Check a symptom' });
  await expect(form.getByText('No AI is set up')).toBeVisible();

  // Emergency signs stop the check and show the configured number; nothing is "called".
  await form.getByLabel("What's wrong?").fill('Crushing chest pain and sweating');
  await form.getByRole('button', { name: 'Check', exact: true }).click();
  const stop = page.getByRole('alert', { name: 'Emergency' });
  await expect(stop.getByRole('heading', { name: 'Get emergency help now' })).toBeVisible();
  await expect(stop.getByRole('link', { name: 'Call 911' })).toHaveAttribute('href', 'tel:911');
  await expect(stop).toContainText('does not place the call');

  // A rule-based check: labelled as such, with a note to show a doctor.
  await form.getByLabel("What's wrong?").fill('Sore throat');
  await form.getByLabel('For how long').fill('2');
  await form.getByRole('radio', { name: 'Mild' }).click();
  await form.getByLabel('Temperature (°C)').fill('37.8');
  await form.getByRole('button', { name: 'Check', exact: true }).click();
  const result = page.getByRole('region', { name: 'Check result' });
  await expect(
    result.getByRole('heading', { name: 'No warning signs found in what you entered' }),
  ).toBeVisible();
  await expect(result.getByText('Safety rules only', { exact: true })).toBeVisible();
  await expect(result).toContainText(
    'Sore throat, for 2 days. It feels mild. Measured: temperature 37.8 °C.',
  );
  await expect(
    page.getByRole('region', { name: 'Earlier checks' }).getByRole('listitem'),
  ).toHaveCount(2);

  // Records.
  await page.getByRole('radio', { name: 'Records' }).click();
  const meds = page.getByRole('region', { name: 'Medications' });
  await meds.getByRole('button', { name: 'Add medication' }).click();
  const d = page.getByRole('dialog', { name: 'Add medication' });
  await d.getByLabel('Medication').fill('Salbutamol inhaler');
  await d.getByLabel('Dose, as prescribed (optional)').fill('2 puffs');
  await d.getByRole('button', { name: 'Add medication' }).click();
  await expect(d).toBeHidden();
  await expect(meds.getByRole('listitem', { name: 'Salbutamol inhaler' })).toContainText(
    '2 puffs; taking now',
  );

  // A reading in a range general guidance flags, shown without any diagnosis.
  await page.getByRole('radio', { name: 'Readings' }).click();
  await page
    .getByRole('region', { name: 'Readings chart' })
    .getByRole('button', { name: 'Add reading' })
    .click();
  const rd = page.getByRole('dialog', { name: 'Add reading' });
  await rd.getByLabel('Reading', { exact: true }).selectOption('BLOOD_PRESSURE');
  await rd.getByLabel('Upper number (systolic)').fill('185');
  await rd.getByLabel('Lower number (diastolic)').fill('100');
  await rd.getByLabel('Time').fill('00:01');
  await rd.getByRole('button', { name: 'Add reading' }).click();
  await expect(rd).toBeHidden();
  const chart = page.getByRole('region', { name: 'Readings chart' });
  await chart.getByRole('radio', { name: 'Blood pressure' }).click();
  await expect(chart.getByRole('img', { name: 'Blood pressure readings over time' })).toBeVisible();
  await expect(chart.getByRole('status')).toContainText('185/100 is very high');

  // An appointment with a reminder.
  await page.getByRole('radio', { name: 'Appointments' }).click();
  await page.getByRole('button', { name: 'Add appointment' }).click();
  const ap = page.getByRole('dialog', { name: 'Add appointment' });
  await ap.getByLabel('Appointment').fill('Check-up');
  await ap.getByLabel('Date').fill(manilaDate(1));
  await ap.getByLabel('Time').fill('10:00');
  await ap.getByLabel('Reminder').selectOption({ label: '1 hour before' });
  await ap.getByRole('button', { name: 'Add appointment' }).click();
  await expect(ap).toBeHidden();
  await expect(page.getByRole('listitem', { name: 'Check-up' })).toBeVisible();

  // A summary made from the records, then everything deleted.
  await page.getByRole('radio', { name: 'Reports & privacy' }).click();
  const summary = page.getByRole('region', { name: 'Appointment summary' });
  await summary.getByRole('button', { name: 'Make summary' }).click();
  await expect(summary).toContainText('Salbutamol inhaler (2 puffs; taking now)');
  await expect(summary).toContainText('Blood pressure: 1 recorded; latest 185/100 mmHg');

  await page.getByRole('button', { name: 'Delete all health data' }).click();
  await page
    .getByRole('dialog', { name: 'Delete all health data?' })
    .getByRole('button', { name: 'Delete everything' })
    .click();
  await page.getByRole('radio', { name: 'Records' }).click();
  await expect(
    page.getByRole('region', { name: 'Medications' }).getByText('No medications recorded.'),
  ).toBeVisible();
}
