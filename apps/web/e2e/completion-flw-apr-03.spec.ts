import { expect, test } from '@playwright/test';
import { openSeededSpk, signIn } from './spk-helpers';

// FLW-APR-03 (TASK-210, DEC-166, DEC-167): the Approver decides in CompletionReview. The e2e seed
// has "Waiting completion" (approved here) and "Reject completion" (rejected here), both waiting.

test('FLW-APR-03 T13 the Approver approves a completion from the review', async ({ page }) => {
  await signIn(page, 'supervisor');
  await page.goto('/approvals');
  await page.getByLabel('Search SPK, plate').fill('Waiting completion');
  const row = page.getByRole('row', { name: /Waiting completion/ });
  // C-33: the search runs once typing pauses; wait for the filtered row before opening it.
  await expect(row).toHaveCount(1);
  await row.getByRole('link', { name: 'Open review' }).click();
  await expect(page).toHaveURL(/\/approvals\/spk\/\d+\/completion$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Completion review' })).toBeVisible();
  // DEC-167: the step times and the evidence are read; the decision card is the Approver's.
  await expect(
    page.getByText(/^Executed by .* · submitted \d{2}:\d{2}:\d{2}/).first(),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Approve completion' }).click();
  await expect(page.getByText('Decided')).toBeVisible();
  await expect(page.getByText(/^Completed · /)).toBeVisible();
});

test('FLW-APR-03 T14 a rejection with a reason keeps the SPK Pending Verification and the Planner sees it', async ({
  page,
}) => {
  await signIn(page, 'supervisor');
  await page.goto('/approvals');
  await page.getByLabel('Search SPK, plate').fill('Reject completion');
  const row = page.getByRole('row', { name: /Reject completion/ });
  await expect(row).toHaveCount(1);
  await row.getByRole('link', { name: 'Open review' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Completion review' })).toBeVisible();
  const reject = page.getByRole('button', { name: 'Reject', exact: true });
  await expect(reject).toBeDisabled();
  await page.getByLabel('Reason (required to reject)').fill('The air dryer is missing.');
  await reject.click();
  await expect(page.getByText('Decided')).toBeVisible();
  await expect(page.getByText('The air dryer is missing.')).toBeVisible();

  // T14: the SPK is still Pending Verification and the Planner sees the rejection with its reason.
  await signIn(page, 'planner');
  await openSeededSpk(page, 'Reject completion');
  await expect(page.getByText(/^Completion rejected by /)).toBeVisible();
  await expect(page.getByText('The air dryer is missing.')).toBeVisible();
});
