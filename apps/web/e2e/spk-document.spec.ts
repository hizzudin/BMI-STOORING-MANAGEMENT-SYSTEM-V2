import { expect, test, type Page } from '@playwright/test';
import { e2eAccount } from './accounts';
import { openSeededSpk, signIn } from './spk-helpers';

// TASK-212 (specs/design.md 5.36, DEC-171, DEC-172, REQ-SPKD-001): SPKDocument opens from
// SPKDetail, SPKDetailVerify, SPKRejected, CompletionReview and CancelSPK; the Not final and the
// Completed checksum print; the toolbar prints and downloads the signed PDF; the NIP is on
// UsersRoles and the account form. The API under test renders the PDF in-process (playwright.config).
// The local machine's HDD makes the first Chromium launch slow; CI is faster.
test.setTimeout(180_000);

const openDocument = async (page: Page) => {
  await page.getByRole('link', { name: 'SPK document' }).click();
  await expect(page).toHaveURL(/\/spk\/\d+\/document$/);
  await expect(page.getByRole('heading', { level: 1, name: 'SPK document' })).toBeVisible();
  const frame = page.frameLocator('iframe[title="SPK document"]');
  await expect(frame.locator('body')).toContainText('SURAT PERINTAH KERJA');
  return frame;
};

test('DEC-172 REQ-SPKD-001 SPKDetail opens the Not final document, Print and the signed PDF', async ({
  page,
}) => {
  await signIn(page, 'planner');
  await openSeededSpk(page, 'Approve me');
  const frame = await openDocument(page);
  await expect(page.getByTestId('spk-document-meta')).toContainText('Not final');
  await expect(page.getByTestId('spk-document-meta')).toContainText('Checksum — (not final)');
  await expect(frame.locator('body')).toContainText('NOT FINAL');
  await expect(frame.locator('body')).toContainText('Checksum — (not final)');
  // TASK-216 (DEC-173/DEC-174): the v2 step assignment, the bottom approval block, no execution table.
  await expect(frame.locator('body')).toContainText('STEP ASSIGNMENT');
  await expect(frame.locator('body')).toContainText('Waiting to start');
  await expect(frame.locator('body')).toContainText('APPROVAL');
  await expect(frame.locator('body')).toContainText('Template v2');
  await expect(frame.locator('body')).not.toContainText('EXECUTION TIME');
  await expect(frame.locator('body')).not.toContainText('CREATION APPROVAL');
  await expect(page.getByRole('button', { name: 'Print' })).toBeEnabled();
  // M9: Print really calls the iframe's contentWindow.print, not only enabled.
  await frame.locator('body').evaluate(() => {
    (window as unknown as { __spkPrinted?: boolean }).__spkPrinted = false;
    window.print = () => {
      (window as unknown as { __spkPrinted?: boolean }).__spkPrinted = true;
    };
  });
  await page.getByRole('button', { name: 'Print' }).click();
  expect(
    await frame
      .locator('body')
      .evaluate(() => (window as unknown as { __spkPrinted?: boolean }).__spkPrinted),
  ).toBe(true);

  await page.getByRole('button', { name: 'Download PDF' }).click();
  const open = page.getByRole('link', { name: 'Open PDF' });
  await expect(open).toBeVisible({ timeout: 150_000 });
  const href = (await open.getAttribute('href')) ?? '';
  expect(href).toContain('/storage/fs/');
  // NFR-13: the link is private and opens the stored PDF.
  const stored = await page.request.get(href);
  expect(stored.ok()).toBe(true);
  expect(stored.headers()['content-type']).toContain('application/pdf');
});

test('DEC-172 SPKDetailVerify opens the Not final document', async ({ page }) => {
  await signIn(page, 'planner');
  await openSeededSpk(page, 'Complete me');
  await openDocument(page);
  await expect(page.getByTestId('spk-document-meta')).toContainText('Not final');
});

test('DEC-172 SPKRejected opens the Not final document', async ({ page }) => {
  await signIn(page, 'planner');
  // A Rejected row's action link reads "Open"; the SPK number link always opens the detail.
  // Its own seed: FLW-PLN-03's T5 resubmits "Resubmit me" earlier in the suite.
  await page.goto('/spk?tab=all');
  await page.getByLabel('Search SPK, plate, title').fill('Document rejected me');
  const row = page.locator('tbody tr').first();
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('Rejected');
  await row.getByRole('link', { name: /^SPK-/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Document rejected me' })).toBeVisible();
  await expect(page.getByText(/^Rejected by /)).toBeVisible();
  await openDocument(page);
  await expect(page.getByTestId('spk-document-meta')).toContainText('Not final');
});

test('DEC-172 CompletionReview opens the Not final document', async ({ page }) => {
  await signIn(page, 'planner');
  // Its own seed: FLW-PLN-07 already requests completion on "Complete me" earlier in the suite.
  await openSeededSpk(page, 'Document completion me');
  const card = page.getByRole('region', { name: 'Completion' });
  const request = card.getByRole('button', { name: 'Request completion approval' });
  if (await request.isEnabled()) {
    await request.click();
    await expect(card.getByText(/^Completion requested by /)).toBeVisible();
  }

  await signIn(page, 'supervisor');
  await page.goto('/approvals');
  await page.getByLabel('Search SPK, plate').fill('Document completion me');
  const row = page.getByRole('row', { name: /Document completion me/ });
  await expect(row).toHaveCount(1);
  await row.getByRole('link', { name: 'Open review' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Completion review' })).toBeVisible();
  await page.getByRole('link', { name: 'Open SPK document' }).click();
  await expect(page).toHaveURL(/\/spk\/\d+\/document$/);
  await expect(page.getByTestId('spk-document-meta')).toContainText('Not final');
});

test('DEC-172 CancelSPK keeps the document link in the page header', async ({ page }) => {
  await signIn(page, 'supervisor');
  // Its own seed: FLW-APR-05's T15 already cancels "Approver cancel me" earlier in the suite.
  await openSeededSpk(page, 'Document cancel me');
  await page.getByRole('button', { name: 'Cancel SPK' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  const link = page.getByRole('link', { name: 'SPK document' });
  await expect(link).toBeVisible();
  expect(await link.getAttribute('href')).toMatch(/^\/spk\/\d+\/document$/);
});

test('DEC-172 a Completed SPK prints the 8 uppercase hex checksum', async ({ page }) => {
  await signIn(page, 'planner');
  await openSeededSpk(page, 'Completed checksum');
  const frame = await openDocument(page);
  await expect(page.getByTestId('spk-document-meta')).toContainText('Completed');
  const meta = (await page.getByTestId('spk-document-meta').textContent()) ?? '';
  expect(meta).toMatch(/Checksum [0-9A-F]{8}\b/);
  await expect(frame.locator('body')).toContainText('Final');
  // I4/C1/TASK-216: the Completed page is the frozen v2 artifact.
  await expect(frame.locator('body')).toContainText('FINAL — COMPLETED ON');
  await expect(frame.locator('body')).toContainText('Template v2');
  await expect(frame.locator('body')).toContainText('APPROVAL');
  await expect(frame.locator('body')).not.toContainText('EXECUTION TIME');
  await expect(frame.locator('body')).not.toContainText('NOT FINAL — FINAL ONLY AFTER');
});

test('AC-IAM-004 DEC-172 UsersRoles shows the NIP and the account form carries it', async ({
  page,
}) => {
  const planner = e2eAccount('planner');
  await signIn(page, 'accessManager');
  // The Access Manager's landing page is the accounts table (UsersRoles), not the matrix page.
  await expect(page).toHaveURL('/users');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Users and roles');
  await expect(page.getByRole('columnheader', { name: 'NIP' })).toBeVisible();
  const row = page.getByRole('row').filter({ hasText: planner.name });
  await expect(row).toContainText(planner.nip);
  await row.click();
  await expect(page.locator('form.panel').getByLabel('NIP')).toHaveValue(planner.nip);
});
