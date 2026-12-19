import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { manilaDate } from './fixtures';

/**
 * The on-device edition (apps/web, `--mode device`): the free installable app published on
 * GitHub Pages. Everything is kept in this browser's IndexedDB. These tests cover what is only
 * true of it; the shared screens are covered by claude-edition.spec.ts, which runs here too.
 */

const DB = 'solo-living-schedule';

/** Records exactly as the first published version wrote them, moved to the current month. */
function firstVersionRecords(): Record<string, unknown> {
  const month = manilaDate(0).slice(0, 7);
  const text = readFileSync(new URL('./data/device-v1-records.json', import.meta.url), 'utf8');
  return JSON.parse(text.replaceAll('2026-12', month)) as Record<string, unknown>;
}

async function seed(page: Page, records: Record<string, unknown>) {
  // A file from the same site that doesn't start the app, so nothing opens the database first.
  await page.goto('/manifest.webmanifest');
  await page.evaluate(
    async ({ db: name, records: entries }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const r = indexedDB.open(name, 1);
        r.onupgradeneeded = () => r.result.createObjectStore('docs');
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('docs', 'readwrite');
        for (const [key, value] of Object.entries(entries)) tx.objectStore('docs').put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    },
    { db: DB, records },
  );
}

const nav = (page: Page) => page.getByRole('navigation', { name: 'Modules' });

test('opens the records the first published version saved on this device', async ({ page }) => {
  await seed(page, firstVersionRecords());
  await page.goto('/#tasks');
  await expect(page.getByText('Pay the water bill').first()).toBeVisible();
  await expect(page.getByText('Saved on this device')).toBeVisible();

  await page.goto('/#finance');
  await expect(
    page.getByRole('list', { name: 'Entries' }).getByText('Jeepney and lunch'),
  ).toBeVisible();
  await page.goto('/#bills');
  await expect(page.getByText('PLDT').first()).toBeVisible();
  await page.goto('/#preferences');
  await expect(page.getByLabel('Name')).toHaveValue('Ana');

  // New records go into the same database, next to the old ones.
  await page.goto('/#tasks');
  await page.getByLabel('New task').fill('Buy rice');
  await page.getByLabel('New task').press('Enter');
  await expect(page.getByText('Buy rice').first()).toBeVisible();
  await page.reload();
  await expect(page.getByText('Buy rice').first()).toBeVisible();
  await expect(page.getByText('Pay the water bill').first()).toBeVisible();
});

test('a backup file moves everything to another device', async ({ page, browser }) => {
  await seed(page, firstVersionRecords());
  await page.goto('/#backup');
  await expect(page.getByText('No backup downloaded from this device yet.')).toBeVisible();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download backup' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe(`solo-living-schedule-backup-${manilaDate(0)}.json`);
  await expect(page.getByText(/^Backup downloaded: \d+ records?$/)).toBeVisible();
  await expect(page.getByText(/^Last backup from this device:/)).toBeVisible();
  const file = await download.path();
  const backup = JSON.parse(readFileSync(file, 'utf8')) as {
    format: string;
    collections: Record<string, unknown>;
  };
  expect(backup.format).toBe('solo-living-schedule-backup');
  expect(Object.keys(backup.collections)).toEqual(
    expect.arrayContaining(['tasks', 'transactions', 'bills']),
  );

  // Another device: an empty browser.
  const other = await browser.newContext();
  const fresh = await other.newPage();
  await fresh.goto('/#tasks');
  await expect(fresh.getByRole('heading', { name: 'Tasks', level: 1 })).toBeVisible();
  await expect(fresh.getByText('Pay the water bill')).toHaveCount(0);
  await fresh.goto('/#backup');

  // Something that isn't a backup is refused, and changes nothing.
  await fresh
    .getByLabel('Backup file')
    .setInputFiles({ name: 'notes.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
  await expect(fresh.getByText("That file isn't a SOLO LIVING SCHEDULE backup.")).toBeVisible();

  let question = '';
  fresh.once('dialog', (dialog) => {
    question = dialog.message();
    void dialog.accept();
  });
  await fresh.getByLabel('Backup file').setInputFiles(file);
  await expect(fresh.getByText('Backup restored')).toBeVisible();
  expect(question).toMatch(
    /^Replace everything in the app with this backup from .+ \(\d+ records?\)\?/,
  );
  await fresh.waitForLoadState('load');
  await fresh.goto('/#tasks');
  await expect(fresh.getByText('Pay the water bill').first()).toBeVisible();
  await fresh.goto('/#preferences');
  await expect(fresh.getByLabel('Name')).toHaveValue('Ana');
  await other.close();
});

test('two open windows of the app stay in step', async ({ context }) => {
  const one = await context.newPage();
  const two = await context.newPage();
  await one.goto('/#tasks');
  await two.goto('/#tasks');
  await expect(two.getByRole('heading', { name: 'Tasks', level: 1 })).toBeVisible();
  await one.getByLabel('New task').fill('Call the landlord');
  await one.getByLabel('New task').press('Enter');
  await expect(two.getByText('Call the landlord').first()).toBeVisible();
});

test('installable, and opens with no internet after the first visit', async ({ page, context }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/#dashboard$/);
  const manifest = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(manifest).toBe('./manifest.webmanifest');
  const response = await page.request.get('/manifest.webmanifest');
  expect((await response.json()) as { name: string }).toMatchObject({
    name: 'SOLO LIVING SCHEDULE',
    start_url: './',
  });
  // The service worker keeps the whole app (every page's code), not just what was opened.
  await page.waitForFunction(async () => {
    const keys = await caches.keys();
    if (!keys.length) return false;
    const cache = await caches.open(keys[0]!);
    return (await cache.keys()).length > 100;
  });
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
    .toBe(true);

  await page.goto('/#tasks');
  await page.getByLabel('New task').fill('Water the plants');
  await page.getByLabel('New task').press('Enter');
  await expect(page.getByText('Water the plants').first()).toBeVisible();

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('Water the plants').first()).toBeVisible();
  // A page never opened before still loads offline.
  await nav(page)
    .getByRole('link', { name: /^Sleep Tracker/ })
    .click();
  await expect(page.getByRole('heading', { name: 'Sleep Tracker', level: 1 })).toBeVisible();
  await context.setOffline(false);
});

test('says plainly that AI help is only in the Claude version', async ({ page }) => {
  await page.goto('/#preferences');
  await expect(page.getByText('AI here: only in the Claude version of this app')).toBeVisible();
  await expect(page.getByText(/To install it: on Android/)).toBeVisible();
  await expect(page.getByText(/This version keeps everything on your own device/)).toBeVisible();
  await page.goto('/#assistant');
  await expect(
    page.getByText('The assistant looks at your records before answering', { exact: false }),
  ).toBeVisible();
  await expect(page.getByText(/Claude account/)).toHaveCount(0);
});
