import { expect, test } from '@playwright/test';
import { openSeededSpk, signIn } from './spk-helpers';

// FLW-PLN-05 (TASK-205): the Planner verifies a submitted step (REQ-ENG-005, REQ-ENG-010). The
// In_Progress SPK "Verify me" comes from the e2e database seed: dummy step 1 submitted by the
// Mechanic with one Ready repair photo, step 2 Open.
const TITLE = 'Verify me';

test('FLW-PLN-05 REQ-ENG-005 REQ-ENG-010 the Planner checks the photo and verifies the step', async ({
  page,
}) => {
  await signIn(page, 'planner');
  await openSeededSpk(page, TITLE);
  await page.getByRole('link', { name: 'Verify', exact: true }).click();
  await expect(page).toHaveURL(/\/spk\/\d+\/steps\/\d+\/verify$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Verify Dummy step' })).toBeVisible();
  await expect(page.getByText(/^Submitted by Agus E2E · \d{2}:\d{2}:\d{2}$/)).toBeVisible();

  // The photo opens in the read-only viewer with its step and slot (REQ-FUP-016, C-29).
  const photos = page.getByRole('list', { name: 'Repair photo files' });
  await photos.getByRole('button', { name: 'pads.jpg' }).click();
  const viewer = page.getByRole('dialog', { name: 'pads.jpg' });
  await expect(viewer.getByText('Repair photo')).toBeVisible();
  await expect(viewer.getByRole('button', { name: 'Remove' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);

  await page.getByRole('button', { name: 'Verify', exact: true }).click();
  await expect(page).toHaveURL(/\/spk\/\d+$/);
  await expect(
    page.getByText(/^Submitted \d{2}:\d{2}:\d{2} · verified by Planner E2E \d{2}:\d{2}:\d{2}$/),
  ).toBeVisible();
  await page.getByRole('tab', { name: 'History' }).click();
  await expect(page.getByText('Verified step 1 Dummy step', { exact: true })).toBeVisible();
});
