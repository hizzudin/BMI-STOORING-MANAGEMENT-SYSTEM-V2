import { expect, test } from '@playwright/test';
import { openSeededSpk, signIn } from './spk-helpers';

// FLW-PLN-07 (TASK-210, DEC-166): the Planner requests completion once every step is Verified. The
// Pending_Verification SPKs "Complete me" (requestable) and "Partly verified" (a Submitted step)
// come from the e2e database seed.

test('FLW-PLN-07 REQ-ENG-006 the Planner requests completion and the SPK waits in the Approvals inbox', async ({
  page,
}) => {
  await signIn(page, 'planner');
  await openSeededSpk(page, 'Complete me');
  const card = page.getByRole('region', { name: 'Completion' });
  const request = card.getByRole('button', { name: 'Request completion approval' });
  await expect(request).toBeEnabled();
  await request.click();
  await expect(
    card.getByText(/^Completion requested by .*Planner E2E · \d{2}:\d{2}:\d{2}$/),
  ).toBeVisible();

  // DEC-166: the request puts the SPK in the Approvals inbox under the Completion chip. The
  // Approvals menu is the Approver's (REQ-APR-001), so the Supervisor opens it.
  await signIn(page, 'supervisor');
  await page.goto('/approvals');
  await page.getByLabel('Search SPK, plate').fill('Complete me');
  const row = page.getByRole('row', { name: /Complete me/ });
  await expect(row.getByText('Completion', { exact: true })).toBeVisible();
  await expect(row.getByRole('link', { name: 'Open review' })).toBeVisible();
});

test('FLW-PLN-07 AC-ENG-002 the request is disabled with its reason while a step is not verified', async ({
  page,
}) => {
  await signIn(page, 'planner');
  await openSeededSpk(page, 'Partly verified');
  const card = page.getByRole('region', { name: 'Completion' });
  await expect(card.getByRole('button', { name: 'Request completion approval' })).toBeDisabled();
  await expect(
    card.getByText(
      'Every required step, gateway and split decision must be complete before completion approval can be requested or approved.',
    ),
  ).toBeVisible();
});
