import { expect, type Page } from '@playwright/test';

/** The owner created by owner-journey.spec.ts; its last test changes the password to FINAL_PASSWORD. */
export const OWNER = {
  name: 'Ana Reyes',
  email: 'ana@example.com',
  password: 'kape at pandesal 2026',
};
export const FINAL_PASSWORD = 'sinigang sa sampalok 2026';

export function manilaDate(offsetDays = 0): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(Date.now() + offsetDays * 86_400_000));
}

export async function signIn(page: Page, password = FINAL_PASSWORD) {
  await page.goto('/login');
  await page.getByLabel('Email or username').fill(OWNER.email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/$/);
}
