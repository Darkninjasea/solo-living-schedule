import { expect, test } from '@playwright/test';
import { signIn } from './fixtures';

/** owner-journey.spec.ts renames the owner to this. */
const OWNER_NAME = 'Ana R.';
const PARTNER = { name: 'Bea', email: 'bea@example.com', password: 'ube halaya at leche flan' };

/**
 * The shared partner workspace, with two browsers: the owner invites his partner, she joins with
 * her own account, helps from the Command Center, and he sees it all and can take access back.
 */
test('owner and partner share the schedule, notes and messages, then access is removed', async ({
  browser,
}) => {
  // Two browsers, two accounts and a space switch: longer than the default 30 s.
  test.setTimeout(90_000);
  const ownerCtx = await browser.newContext();
  const partnerCtx = await browser.newContext();
  const owner = await ownerCtx.newPage();
  const partner = await partnerCtx.newPage();

  // The owner creates an invitation link in Settings.
  await signIn(owner);
  await owner.goto('/settings#partner');
  const partnerSection = owner.locator('#partner');
  await partnerSection.getByLabel('Partner’s email').fill(PARTNER.email);
  await partnerSection.getByLabel('Name (optional)').fill(PARTNER.name);
  await partnerSection.getByRole('button', { name: 'Create invitation link' }).click();
  const link = (await partnerSection.locator('code').innerText()).trim();
  expect(link).toMatch(/\/join#[A-Za-z0-9_-]{43}$/);
  await expect(partnerSection.getByText(`Waiting for ${PARTNER.email}`)).toBeVisible();

  // She opens it and creates her own account from it (V2: her own space, plus his workspace).
  await partner.goto(new URL(link).pathname + new URL(link).hash);
  await expect(
    partner.getByRole('heading', { name: `${OWNER_NAME} invited you as their partner` }),
  ).toBeVisible();
  await partner.getByLabel('Full name').fill(PARTNER.name);
  await partner.getByLabel('Username').fill('bea');
  await partner.getByLabel('Create a password').fill(PARTNER.password);
  await partner.getByLabel('Confirm password').fill(PARTNER.password);
  await partner.getByRole('button', { name: 'Create account and accept' }).click();
  await expect(partner.getByRole('heading', { name: 'Command Center' })).toBeVisible();
  await expect(partner.getByText(`Helping ${OWNER_NAME} on`)).toBeVisible();
  // She can switch to her own life and back.
  const switcher = partner
    .getByRole('radiogroup', { name: 'Whose life you’re looking at' })
    .first();
  await switcher.getByRole('radio', { name: /My life|Me/ }).click();
  await expect(partner.getByRole('heading', { name: 'Command Center' })).toHaveCount(0);
  await expect(
    partner.getByRole('navigation', { name: 'Modules' }).getByRole('link', { name: 'Finance' }),
  ).toBeVisible();
  await switcher.getByRole('radio', { name: /Ana/ }).click();
  await expect(partner.getByRole('heading', { name: 'Command Center' })).toBeVisible();

  // Her navigation is the assistant's; the owner's private modules send her home.
  const nav = partner.getByRole('navigation', { name: 'Modules' });
  await expect(nav.getByRole('link', { name: 'Notes & messages' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Finance' })).toHaveCount(0);
  await partner.goto('/finance');
  await expect(partner.getByRole('heading', { name: 'Command Center' })).toBeVisible();

  // The planner proposes; nothing changes until she confirms.
  const planner = partner.locator('section', {
    has: partner.getByRole('heading', { name: 'Planner' }),
  });
  await planner
    .getByLabel('Tell the planner what to do')
    .fill('Add dentist tomorrow at 3pm for 1 hour');
  await planner.getByRole('button', { name: 'Plan' }).click();
  await expect(planner.getByText('Suggestion, not on the schedule yet')).toBeVisible();
  await expect(planner.getByText(/Add “Dentist” on .*3:00 PM – 4:00 PM/)).toBeVisible();
  await planner.getByRole('button', { name: 'Confirm' }).click();
  await expect(partner.getByText('Added to the schedule')).toBeVisible();

  // An important note for him.
  const notes = partner.locator('section', {
    has: partner.getByRole('heading', { name: 'Assistant notes' }),
  });
  await notes.getByLabel('Kind').selectOption('INSTRUCTION');
  await notes.getByRole('switch').click();
  await notes
    .getByPlaceholder(`A note for ${OWNER_NAME}`)
    .fill('Bring the blue folder to the dentist.');
  await notes.getByRole('button', { name: 'Post note' }).click();
  await expect(partner.getByText(`Note posted. ${OWNER_NAME} is notified.`)).toBeVisible();

  // He is notified of both, sees who added the event, and answers the note.
  // (A toast for the same notification can be showing too, so look in the list itself.)
  await owner.goto('/notifications');
  const inbox = owner.locator('#main');
  await expect(inbox.getByText('Bea added “Dentist”').first()).toBeVisible();
  await expect(inbox.getByText('Bea posted an important instruction').first()).toBeVisible();
  await owner.goto('/');
  await expect(owner.getByText('Bea is helping with your schedule.')).toBeVisible();
  await owner.goto('/notes');
  // (A toast may show the same words; look on the page.)
  await expect(inbox.getByText('Bring the blue folder to the dentist.')).toBeVisible();
  await owner.getByRole('button', { name: 'Reply' }).click();
  await owner.getByLabel('Message', { exact: true }).fill('Thank you! Will do.');
  await owner.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(
    owner.locator('#main').getByText('Thank you! Will do.', { exact: true }),
  ).toBeVisible();

  // She gets the reply, live, and reacts to it.
  await partner.goto('/notes?tab=messages');
  await partner.getByRole('button', { name: /Bring the blue folder/ }).click();
  // (A toast may show the same words; look in the thread.)
  await expect(
    partner.locator('#main').getByText('Thank you! Will do.', { exact: true }),
  ).toBeVisible();
  await partner.getByRole('button', { name: 'Message actions' }).click();
  await partner.getByRole('menuitem', { name: 'React with 👍' }).click();
  await expect(partner.getByRole('button', { name: /👍 1, from Bea/ })).toBeVisible();

  // He limits what she can do; the screen follows, and the server enforces it.
  await owner.goto('/settings#partner');
  const createSwitch = owner.getByRole('switch', { name: 'Create schedules' });
  await createSwitch.click();
  await expect(createSwitch).not.toBeChecked();
  await partner.goto('/schedule');
  await expect(partner.getByRole('heading', { name: 'Daily Schedule' })).toBeVisible();
  await expect(partner.getByRole('button', { name: 'New event' })).toHaveCount(0);
  const denied = await partner.evaluate(async () => {
    const csrf = await (await fetch('/api/v1/auth/csrf')).json();
    const res = await fetch('/api/v1/schedules', {
      method: 'POST',
      // V2: a request for his workspace says so; without the header it would go to her own.
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': csrf.csrfToken,
        'x-sls-space': 'workspace',
      },
      body: JSON.stringify({
        title: 'Sneaky',
        startDate: '2030-01-01',
        startTime: '10:00',
        endDate: '2030-01-01',
        endTime: '11:00',
      }),
    });
    return res.status;
  });
  expect(denied).toBe(403);

  // His activity history shows what she did.
  await owner.goto('/settings#activity');
  await owner.getByRole('radio', { name: 'Bea' }).click();
  await expect(owner.getByText('Added a schedule: “Dentist”')).toBeVisible();
  await expect(owner.getByText('Posted a note')).toBeVisible();

  // He removes her access: she is signed out at once. Her own account stays hers (V2), so she
  // can sign back in, but only to her own space: his workspace is gone from her switcher.
  await owner.goto('/settings#partner');
  await owner.getByRole('button', { name: 'Remove access' }).click();
  await owner.getByRole('dialog').getByRole('button', { name: 'Remove access' }).click();
  await expect(owner.getByText('Access removed.')).toBeVisible();
  await partner.reload();
  await expect(partner).toHaveURL(/\/(login|welcome)$/);
  await partner.goto('/login');
  await partner.getByLabel('Email or username').fill('bea');
  await partner.getByLabel('Password', { exact: true }).fill(PARTNER.password);
  await partner.getByRole('button', { name: 'Sign in' }).click();
  // Back to the page she was on, now in her own space.
  await expect(partner).toHaveURL(/\/schedule$/);
  await expect(partner.getByText(/Your calendar and routines/)).toBeVisible();
  await expect(partner.getByRole('heading', { name: 'Command Center' })).toHaveCount(0);
  await expect(
    partner.getByRole('radiogroup', { name: 'Whose life you’re looking at' }),
  ).toHaveCount(0);

  await ownerCtx.close();
  await partnerCtx.close();
});
