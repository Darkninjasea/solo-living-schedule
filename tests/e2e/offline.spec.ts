import { expect, test } from '@playwright/test';
import { signIn } from './fixtures';

/**
 * Offline: the app opens from the service worker, shows the screens this device saved, queues a
 * new task and a ticked task, and sends them once (and only once) when the connection returns.
 */
test('works offline and syncs the queued changes when back online', async ({ page, context }) => {
  await signIn(page);
  await page.goto('/tasks');
  const quick = page.getByRole('textbox', { name: 'New task' });
  await quick.fill('Renew the barangay clearance');
  await quick.press('Enter');
  const list = page.getByRole('main');
  await expect(list.getByText('Renew the barangay clearance')).toBeVisible();
  // The app shell is installed and the screen is saved on the device.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.waitForTimeout(2_500);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText("You're offline.")).toBeVisible();
  await expect(list.getByText('Renew the barangay clearance')).toBeVisible();

  // Changes made offline are kept and shown as waiting.
  await quick.fill('Buy rice on the way home');
  await quick.press('Enter');
  await expect(page.getByText('Saved on this device')).toBeVisible();
  const waiting = page.getByRole('region', { name: 'Waiting to sync' });
  await expect(waiting.getByText('Buy rice on the way home')).toBeVisible();
  await page.getByRole('checkbox', { name: /Renew the barangay clearance/ }).click();
  await expect(page.getByText(/\(2 waiting\)/)).toBeVisible();

  // Back online: sent in order, once.
  await context.setOffline(false);
  await expect(page.getByText('Sent 2 changes made offline')).toBeVisible({ timeout: 15_000 });
  await expect(waiting).toHaveCount(0);
  await expect(list.getByText('Buy rice on the way home')).toBeVisible();
  const titles = await page.evaluate(async () => {
    const res = await fetch('/api/v1/tasks?status=open');
    const body = (await res.json()) as { items: Array<{ title: string }> };
    return body.items.map((t) => t.title);
  });
  expect(titles.filter((t) => t === 'Buy rice on the way home')).toHaveLength(1);
  expect(titles).not.toContain('Renew the barangay clearance');
});
