import { expect, test } from '@playwright/test';

const PASSWORD = 'adobo at kanin 2026';
/** The smallest real PNG (1×1). */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

/**
 * V2 accounts, end to end: two people sign up on their own, one in Partner mode invites the
 * other, who accepts with the account he already has and switches between the two lives.
 */
test('two independent accounts connect in Partner mode', async ({ browser }) => {
  test.setTimeout(150_000);
  const caraCtx = await browser.newContext();
  const danCtx = await browser.newContext();
  const cara = await caraCtx.newPage();
  const dan = await danCtx.newPage();

  // Dan signs up first, in Solo mode, and adds a private task.
  await dan.goto('/');
  await expect(dan).toHaveURL(/\/welcome$/);
  await dan.getByRole('link', { name: 'Create an account' }).click();
  await expect(dan.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await dan.getByLabel('Full name').fill('Dan Cruz');
  await dan.getByLabel('Username').fill('dan.cruz');
  await dan.getByLabel('Email').fill('dan@example.com');
  await dan.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await dan.getByLabel('Confirm password').fill(PASSWORD);
  await dan.getByRole('button', { name: 'Create account' }).click();
  await dan.getByRole('button', { name: 'Skip for now' }).click();
  await dan.getByRole('button', { name: 'Start in Solo mode' }).click();
  await expect(dan).toHaveURL(/\/$/);
  await dan.goto('/tasks');
  await dan.getByLabel('New task').fill('Dan’s private errand');
  await dan.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(dan.getByText('Dan’s private errand')).toBeVisible();

  // Cara signs up, adds a photo, chooses Partner mode and gets an invitation link for Dan.
  await cara.goto('/register');
  await cara.getByLabel('Full name').fill('Cara Lim');
  await cara.getByLabel('Username').fill('cara');
  await cara.getByLabel('Email').fill('cara@example.com');
  await cara.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await cara.getByLabel('Confirm password').fill(PASSWORD);
  await cara.getByRole('button', { name: 'Create account' }).click();
  await expect(cara.getByRole('heading', { name: 'Welcome, Cara' })).toBeVisible();
  await cara
    .getByLabel('Profile photo')
    .setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: PNG });
  await expect(cara.getByText('Photo saved')).toBeVisible();
  await cara.getByRole('button', { name: 'Continue' }).click();
  await cara.getByRole('radio', { name: /Partner mode/ }).click();
  await cara.getByRole('button', { name: 'Continue' }).click();
  await expect(cara.getByRole('heading', { name: 'Invite your partner' })).toBeVisible();
  await cara.getByLabel('Partner’s email').fill('dan@example.com');
  await cara.getByRole('button', { name: 'Create invitation link' }).click();
  const link = (await cara.locator('code').innerText()).trim();
  expect(link).toMatch(/\/join#[A-Za-z0-9_-]{43}$/);
  await cara.getByRole('button', { name: 'Go to my dashboard' }).click();
  await expect(cara.getByRole('heading', { level: 1 })).toContainText('Cara');
  // Her photo shows in the menu.
  await expect(cara.locator('aside img')).toHaveCount(1);

  // Dan opens the link while signed in and accepts with his own account.
  await dan.goto(new URL(link).pathname + new URL(link).hash);
  await expect(
    dan.getByRole('heading', { name: 'Cara Lim invited you as their partner' }),
  ).toBeVisible();
  await expect(dan.getByText('Accept as Dan Cruz')).toBeVisible();
  await dan.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(dan.getByRole('heading', { name: 'Command Center' })).toBeVisible();
  await expect(dan.getByText('Helping Cara Lim on')).toBeVisible();

  // In Cara's workspace he adds a task for her; his private errand isn't there.
  await dan.goto('/tasks');
  await expect(dan.getByText('Dan’s private errand')).toHaveCount(0);
  await dan.getByLabel('New task').fill('Pick up the laundry');
  await dan.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(dan.getByText('Pick up the laundry')).toBeVisible();

  // Switching to his own life shows his own records again.
  const switcher = dan.getByRole('radiogroup', { name: 'Whose life you’re looking at' }).first();
  await switcher.getByRole('radio', { name: 'My life' }).click();
  await dan.goto('/tasks');
  await expect(dan.getByText('Dan’s private errand')).toBeVisible();
  await expect(dan.getByText('Pick up the laundry')).toHaveCount(0);

  // Cara sees his task in her list, and him as her partner.
  await cara.goto('/tasks');
  await expect(cara.getByRole('main').getByText('Pick up the laundry')).toBeVisible();
  await expect(cara.getByText('Dan’s private errand')).toHaveCount(0);
  await cara.goto('/settings#partner');
  await expect(cara.locator('#partner').getByText('Dan Cruz').first()).toBeVisible();

  // Dan can sign in with his username, on another device.
  const otherCtx = await browser.newContext();
  const other = await otherCtx.newPage();
  await other.goto('/login');
  await other.getByLabel('Email or username').fill('dan.cruz');
  await other.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await other.getByRole('button', { name: 'Sign in' }).click();
  await expect(other.getByRole('heading', { level: 1 })).toContainText('Dan');
  await otherCtx.close();

  await caraCtx.close();
  await danCtx.close();
});

test('forgot password answers the same for any email', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('link', { name: 'Forgot your password?' }).click();
  // Wait for the page: the sign-in page's "Email or username" would match a looser label.
  await expect(page.getByRole('heading', { name: 'Forgot your password?' })).toBeVisible();
  await page.getByLabel('Email', { exact: true }).fill('nobody-here@example.com');
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByText(/If an account uses that email/)).toBeVisible();
});
