import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

import { FINAL_PASSWORD as NEW_PASSWORD, OWNER } from './fixtures';

test.describe.configure({ mode: 'serial' });

function manilaLongDate(): string {
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());
}

async function signIn(page: Page, password = OWNER.password) {
  await page.getByLabel('Email or username').fill(OWNER.email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test('a fresh install sends the visitor to sign-up for the first account, checking the form', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/register$/);
  await expect(page.getByRole('heading', { name: 'Create the first account' })).toBeVisible();

  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Name is required')).toBeVisible();
  await expect(page.getByText('Enter a valid email address')).toBeVisible();

  await page.getByLabel('Full name').fill(OWNER.name);
  await page.getByLabel('Username').fill('ana');
  await page.getByLabel('Email').fill(OWNER.email);
  await page.getByLabel('Password', { exact: true }).fill(OWNER.password);
  await page.getByLabel('Confirm password').fill('something else entirely');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText("The passwords don't match")).toBeVisible();
});

test('creating the first account runs the setup wizard, then shows a Manila-time dashboard with real data only', async ({
  page,
}) => {
  await page.goto('/register');
  await page.getByLabel('Full name').fill(OWNER.name);
  await page.getByLabel('Username').fill('ana');
  await page.getByLabel('Email').fill(OWNER.email);
  await page.getByLabel('Password', { exact: true }).fill(OWNER.password);
  await page.getByLabel('Confirm password').fill(OWNER.password);
  await page.getByLabel('Date of birth (optional)').fill('1996-02-14');
  await page.getByRole('button', { name: 'Create account' }).click();

  // The setup wizard: a photo (skipped), then Solo mode.
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.getByRole('heading', { name: 'Welcome, Ana' })).toBeVisible();
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await expect(page.getByRole('heading', { name: 'How will you use it?' })).toBeVisible();
  await expect(page.getByRole('radio', { name: /Solo mode/ })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await page.getByRole('button', { name: 'Start in Solo mode' }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Ana');
  // Email isn't configured in the test server: the app asks to confirm the address.
  await expect(page.getByText(`Please confirm ${OWNER.email}`)).toBeVisible();
  // The browser runs in Los Angeles; the dashboard must still show the Manila date.
  await expect(page.getByText(manilaLongDate())).toBeVisible();
  await expect(page.getByRole('img', { name: /% of the day has passed/ })).toBeVisible();

  const account = page.getByRole('region', { name: 'Account & security' });
  await expect(account).toBeVisible();
  await expect(account.getByText('None before this one')).toBeVisible();

  // Every widget's module is built now; with no records they say so instead of showing figures.
  await expect(page.getByRole('region', { name: 'On the way' })).toHaveCount(0);
  await expect(page.getByText('No nights logged this week.')).toBeVisible();
  await expect(page.getByText('No appointments in the next 30 days.')).toBeVisible();
});

test('the old first-run address now leads to sign-up for new people', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/setup');
  await expect(page).toHaveURL(/\/register$/);
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await page.goto('/');
  await expect(page).toHaveURL(/\/welcome$/);
  await expect(page.getByRole('link', { name: 'Create an account' })).toBeVisible();
  await context.close();
});

test('dashboard layout changes persist across reloads', async ({ page }) => {
  await page.goto('/login');
  await signIn(page);
  await expect(page).toHaveURL(/\/$/);

  await page.getByRole('button', { name: 'Customize' }).click();
  await expect(page.getByRole('heading', { name: 'Customize dashboard' })).toBeVisible();

  // Hide "Tasks".
  await page.getByRole('switch', { name: 'Show Tasks' }).click();
  await expect(page.getByRole('switch', { name: 'Show Tasks' })).not.toBeChecked();

  // Move "Today's schedule" down one row with the keyboard (two-column list).
  const handle = page.getByRole('button', { name: /^Move Today's schedule/ });
  await handle.focus();
  const saved = page.waitForResponse(
    (r) =>
      r.url().includes('/settings/dashboard-layout') && r.request().method() === 'PUT' && r.ok(),
  );
  // Each step waits for the screen-reader announcement, as an assistive-technology user would.
  await page.keyboard.press('Space');
  await expect(page.getByText("Picked up Today's schedule.")).toBeAttached();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByText("Today's schedule is over Weekly productivity.")).toBeAttached();
  await page.keyboard.press('Space');
  await expect(page.getByText(/^Today's schedule was dropped/)).toBeAttached();
  // V2's "Your day" comes first; Tasks moved up to second, past Today's schedule.
  await expect(page.locator('[data-testid^="layout-row-"]').nth(1)).toHaveAttribute(
    'data-testid',
    'layout-row-tasks-progress',
  );

  // Wait for the save to land, then reload.
  await saved;
  await page.getByRole('button', { name: 'Done' }).click();
  await page.reload();

  await expect(page.getByRole('region', { name: 'Tasks' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Customize' }).click();
  // V2's "Your day" comes first; Tasks moved up to second, past Today's schedule.
  await expect(page.locator('[data-testid^="layout-row-"]').nth(1)).toHaveAttribute(
    'data-testid',
    'layout-row-tasks-progress',
  );
  await expect(page.getByRole('switch', { name: 'Show Tasks' })).not.toBeChecked();

  await page.getByRole('button', { name: 'Reset to default' }).click();
  await expect(page.getByRole('switch', { name: 'Show Tasks' })).toBeChecked();
});

test('downloads an encrypted backup, checks it and restores it', async ({ page }) => {
  await page.goto('/login');
  await signIn(page);
  await page
    .getByRole('navigation', { name: 'Modules' })
    .getByRole('link', { name: /^Backup & Restore/ })
    .click();
  await expect(page).toHaveURL(/\/backup$/);
  await expect(page.getByRole('heading', { name: 'Backup & Restore', level: 1 })).toBeVisible();

  // Automatic backups: on, with health and sleep records left out until consent.
  const automatic = page.getByRole('region', { name: 'Automatic backups' });
  await expect(automatic.getByRole('switch', { name: /Make automatic backups/ })).toBeChecked();
  await expect(
    automatic.getByRole('switch', { name: /Health and sleep records/ }),
  ).not.toBeChecked();

  // A downloaded backup, encrypted with a passphrase.
  const exportForm = page.getByRole('region', { name: 'Download a backup' });
  await exportForm.getByLabel('Passphrase').fill('tatlong salita lang');
  await exportForm.getByLabel('Type it again').fill('tatlong salita lang');
  await exportForm.getByLabel('Your password').fill(OWNER.password);
  const downloading = page.waitForEvent('download');
  await exportForm.getByRole('button', { name: 'Download backup' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/^sls-backup-\d{12}\.slsbackup$/);
  const path = await download.path();

  // Restore it: check first, then the typed confirmation.
  const restore = page.getByRole('region', { name: 'Restore from a backup' });
  await restore.getByLabel('Backup file').setInputFiles({
    name: 'backup.slsbackup',
    buffer: readFileSync(path!),
    mimeType: 'application/octet-stream',
  });
  await expect(
    restore.getByText(/Downloaded backup made .*without health and sleep records/),
  ).toBeVisible();
  await restore.getByLabel('Backup passphrase').fill('tatlong salita lang');
  await restore.getByLabel('Your password').fill(OWNER.password);
  await restore.getByRole('button', { name: 'Check backup' }).click();
  await expect(restore.getByText(/records, opened and checked/)).toBeVisible();
  await expect(restore.getByRole('cell', { name: 'Accounts' })).toBeVisible();
  const restoreButton = restore.getByRole('button', { name: 'Restore backup' });
  await expect(restoreButton).toBeDisabled();
  await restore.getByLabel('Type REPLACE to replace all the data here').fill('REPLACE');
  await restoreButton.click();
  await expect(page).toHaveURL(/\/login$/);
  await signIn(page);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('settings: rename, change password, sign out, and return to the requested page', async ({
  page,
}) => {
  await page.goto('/login');
  await signIn(page);
  await expect(page).toHaveURL(/\/$/);
  await page.goto('/settings');

  await page.getByLabel('Name', { exact: true }).fill('Ana R.');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByText('Name saved')).toBeVisible();

  const activity = page.getByRole('region', { name: 'Activity history' });
  await expect(activity.getByText('Profile updated')).toBeVisible();

  await page.getByLabel('Current password').fill(OWNER.password);
  await page.getByLabel('New password', { exact: true }).fill(NEW_PASSWORD);
  await page.getByLabel('Confirm new password').fill(NEW_PASSWORD);
  await page.getByRole('button', { name: 'Change password' }).click();
  const toasts = page.getByRole('region', { name: /Notifications/ });
  await expect(toasts.getByText('Password changed')).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Activity history' }).getByText('Password changed'),
  ).toBeVisible();

  await page.getByRole('complementary').getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);

  // Protected pages redirect to sign-in, then back after signing in.
  await page.goto('/settings');
  await expect(page).toHaveURL(/\/login$/);

  await signIn(page, OWNER.password);
  await expect(page.getByText('Incorrect email or password')).toBeVisible();

  await signIn(page, NEW_PASSWORD);
  await expect(page).toHaveURL(/\/settings$/);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Ana');
});

test('mobile navigation works through the menu drawer', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    timezoneId: 'Asia/Tokyo',
  });
  const page = await context.newPage();
  await page.goto('/login');
  await signIn(page, NEW_PASSWORD);
  await expect(page.getByText(manilaLongDate())).toBeVisible();

  await page.getByRole('button', { name: 'Open menu' }).click();
  const drawer = page.getByRole('dialog', { name: 'Main menu' });
  await drawer.getByRole('link', { name: /^Settings/ }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(drawer).toBeHidden();
  await context.close();
});
