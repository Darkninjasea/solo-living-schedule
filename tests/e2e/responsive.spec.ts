import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * V2 Phase 6: responsive check. Every main page, at phone and tablet sizes, for the owner and for
 * a partner in the shared workspace: the page heading shows, nothing is wider than the screen
 * (no sideways scrolling), and the phone menu opens. Runs on the data the earlier suites left.
 */
const PASSWORD = 'adobo at kanin 2026';
const SIZES = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'tablet', width: 820, height: 1180 },
] as const;

const OWNER_PAGES = [
  '/',
  '/together',
  '/schedule',
  '/schedule?view=agenda',
  '/tasks',
  '/habits',
  '/finance',
  '/shared-expenses',
  '/budget',
  '/meals',
  '/nutrition',
  '/wellness',
  '/sleep',
  '/household',
  '/reports',
  '/assistant',
  '/notifications',
  '/settings',
];
const PARTNER_PAGES = ['/', '/together', '/schedule', '/tasks', '/shared-expenses', '/meals'];

async function signIn(browser: Browser, login: string, size: (typeof SIZES)[number]) {
  const ctx = await browser.newContext({
    viewport: { width: size.width, height: size.height },
    isMobile: size.name === 'phone',
    hasTouch: size.name === 'phone',
  });
  const page = await ctx.newPage();
  await page.goto('/login');
  await page.getByLabel('Email or username').fill(login);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  // Signed in once the app's own menu shows: the bottom bar, or the sidebar on a wide screen.
  await expect(
    page
      .locator('nav[aria-label="Quick navigation"]:visible, nav[aria-label="Modules"]:visible')
      .first(),
  ).toBeVisible();
  return page;
}

async function checkPage(page: Page, path: string, label: string) {
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1 }).first(), `${label} ${path}`).toBeVisible();
  // Still signed in: a page that sent us to the sign-in screen checks nothing.
  await expect(page, `${label} ${path}`).not.toHaveURL(/\/(welcome|login)(\?|$)/);
  // Let lazy content and charts settle (the live-update stream keeps the network busy, so
  // "network idle" never comes).
  await page.waitForTimeout(600);
  const overflow = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll<HTMLElement>('body *')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return false;
        // Things meant to scroll sideways (tables, calendars) live in scrolling boxes.
        for (let p = el.parentElement; p; p = p.parentElement) {
          const o = getComputedStyle(p).overflowX;
          if (o === 'auto' || o === 'scroll' || o === 'hidden') return false;
        }
        return r.right > width + 1;
      })
      .slice(0, 3)
      .map(
        (el) =>
          `${el.tagName.toLowerCase()}.${String(el.className).split(' ').slice(0, 3).join('.')}`,
      );
    return {
      scroll: document.documentElement.scrollWidth - width,
      wide,
    };
  });
  expect(
    overflow.scroll,
    `${label} ${path} scrolls sideways by ${overflow.scroll}px: ${overflow.wide.join(', ')}`,
  ).toBeLessThanOrEqual(1);
}

for (const size of SIZES) {
  test(`owner pages fit a ${size.name} (${size.width}px)`, async ({ browser }) => {
    test.setTimeout(240_000);
    const page = await signIn(browser, 'cara', size);
    for (const path of OWNER_PAGES) await checkPage(page, path, `Cara, ${size.name}`);
    if (size.name === 'phone') {
      // The menu is behind a button on a phone.
      await page.goto('/');
      await page
        .getByRole('navigation', { name: 'Quick navigation' })
        .getByRole('button', { name: 'More' })
        .click();
      await expect(
        page
          .getByRole('dialog', { name: 'Main menu' })
          .getByRole('navigation', { name: 'Modules' }),
      ).toBeVisible();
    }
  });

  test(`partner pages fit a ${size.name} (${size.width}px)`, async ({ browser }) => {
    test.setTimeout(180_000);
    const page = await signIn(browser, 'dan.cruz', size);
    for (const path of PARTNER_PAGES) {
      const sep = path.includes('?') ? '&' : '?';
      await checkPage(page, `${path}${sep}space=workspace`, `Dan, ${size.name}`);
    }
  });
}
