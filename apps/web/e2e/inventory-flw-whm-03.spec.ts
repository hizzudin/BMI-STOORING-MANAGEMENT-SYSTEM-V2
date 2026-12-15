import { expect, test, type Page } from '@playwright/test';
import { overTyped } from './date-helpers';
import { signIn } from './spk-helpers';

// FLW-WHM-03 (TASK-303, DEC-179): the Warehouse Manager receives goods and corrects a receipt.
test.describe.configure({ mode: 'serial' });

const run = Date.now().toString(36);
const SKU = 'E2E-GR-01';

const addItem = async (page: Page) => {
  await page.getByRole('button', { name: 'Add item' }).click();
  await page.getByRole('combobox', { name: 'Find a part' }).fill(SKU.toLowerCase());
  await page.getByRole('option', { name: new RegExp(SKU) }).click();
};

const openFromList = async (page: Page, text: string) => {
  await page.goto('/inventory/receipts');
  await page.getByPlaceholder('Search GR, vendor, PO, invoice').fill(text);
  // The head and the one receipt: an invoice number is searched but has no column.
  await expect(page.getByRole('row')).toHaveCount(2);
  await page.getByRole('row').nth(1).getByRole('link').click();
};

test.describe('FLW-WHM-03 Goods Receipt', () => {
  test('AC-INV-001 a draft is saved, finished and posted, and the stock rises at once', async ({
    page,
  }) => {
    await signIn(page, 'warehouse');
    await page.getByRole('link', { name: 'Inventory' }).click();
    await expect(page.getByRole('link', { name: 'Goods Receipts' })).toBeVisible();
    await page.getByRole('link', { name: 'Goods Receipt', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'New Goods Receipt' })).toBeVisible();

    // AC-TYR-007: a tyre is never received here.
    await page.getByRole('button', { name: 'Add item' }).click();
    await page.getByRole('combobox', { name: 'Find a part' }).fill('tyre');
    await expect(page.getByText('No part matches.')).toBeVisible();
    await page.getByRole('combobox', { name: 'Find a part' }).fill(SKU.toLowerCase());
    await page.getByRole('option', { name: new RegExp(SKU) }).click();

    await page.getByLabel('Supplier').selectOption('E2E Supplier');
    await page.getByLabel('PO number (optional)').fill(`PO-${run}`);
    await page.getByRole('button', { name: 'Post receipt' }).click();
    await expect(page.getByText('Enter the invoice or delivery note number.')).toBeVisible();
    await expect(page.getByText('Enter a quantity.')).toBeVisible();
    await expect(page).toHaveURL(/\/inventory\/receipts\/new$/);

    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByText(/^Saved at \d{2}:\d{2}$/)).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: /^GR-\d{10}$/ })).toBeVisible();

    await openFromList(page, `PO-${run}`);
    await expect(page.getByLabel('PO number (optional)')).toHaveValue(`PO-${run}`);
    await page.getByLabel('Invoice or delivery note number').fill(`INV-${run}`);
    await page.getByLabel(`Quantity of ${SKU}`).fill('3');
    await page.getByLabel(`Unit price of ${SKU}`).fill('85.000');
    const expiry = page.getByLabel(`Expiry date of ${SKU}`);
    await overTyped(expiry);
    await page.getByRole('button', { name: 'Post receipt' }).click();
    await expect(page.getByText('Enter the expiry date as a date.')).toBeVisible();
    await expiry.fill('2028-11-30');
    await expect(page.getByText('Enter the expiry date as a date.')).toHaveCount(0);
    await expect(
      page.getByText('Enter the price without a thousands separator, such as 85000 or 85000,50.'),
    ).toBeVisible();
    await page.getByLabel(`Unit price of ${SKU}`).fill('85000');
    // NFR-05: the access token lives 5 minutes and the form took longer; nothing typed is lost.
    await page.context().clearCookies({ name: 'bmi_access' });
    await page.getByRole('button', { name: 'Post receipt' }).click();

    await expect(page).toHaveURL(/\/inventory\/receipts\/\d+$/);
    const main = page.getByRole('main');
    await expect(main).toContainText('Posted');
    await expect(main).toContainText('Rp 255.000');
    await expect(main).toContainText('2028-11-30');

    await page.goto('/inventory');
    await page.getByPlaceholder('Search code or name').fill(SKU);
    const part = page.getByRole('row').filter({ hasText: SKU });
    await expect(part).toContainText('3');
    await expect(part).toContainText('Rp 85.000');
  });

  test('AC-INV-002 a posted receipt is not edited but corrected', async ({ page }) => {
    await signIn(page, 'warehouse');
    await openFromList(page, `INV-${run}`);
    await expect(page).toHaveURL(/\/inventory\/receipts\/\d+$/);
    await page.goto(`${page.url()}/edit`);
    await expect(
      page.getByText(/is posted and cannot be edited\. Correct it with a GR correction\./),
    ).toBeVisible();
    await page.getByRole('link', { name: 'GR correction' }).click();

    await page.getByLabel('Quantity now').fill('2');
    await page.getByRole('button', { name: 'Post correction' }).click();
    await expect(page.getByText('Give a reason for the correction.')).toBeVisible();
    await page.getByLabel('Reason').fill('One filter was broken');
    await page.getByRole('button', { name: 'Post correction' }).click();

    const main = page.getByRole('main');
    await expect(page.getByRole('heading', { name: 'Corrections' })).toBeVisible();
    await expect(main).toContainText('3 → 2');
    await expect(main).toContainText('Rp 170.000');
    await expect(main).toContainText('One filter was broken');

    // TASK-305 (DEC-181, DEC-182): the correction brings E2E-GR-01 (reorder point 2) to its limit.
    // Go live sweeps may have left older notices with the same title, so pick this correction's notice.
    await page.getByRole('button', { name: /^Notifications/ }).click();
    const panel = page.getByRole('dialog', { name: 'Notifications' });
    const notice = panel
      .getByRole('button')
      .filter({ hasText: 'Low stock: Air filter E2E' })
      .filter({ hasText: 'SKU: E2E-GR-01 · Quantity: 2 pcs · Reorder point: 2 pcs' });
    await expect(notice).toBeVisible();
    await notice.click();
    await expect(page).toHaveURL(/\/inventory\/\d+$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Air filter E2E' })).toBeVisible();
  });

  test('REQ-INV-004 a draft is deleted', async ({ page }) => {
    await signIn(page, 'warehouse');
    await page.goto('/inventory/receipts/new');
    await page.getByLabel('PO number (optional)').fill(`DEL-${run}`);
    await addItem(page);
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByText(/^Saved at/)).toBeVisible();
    await page.getByRole('button', { name: 'Delete draft' }).click();
    await page
      .getByRole('dialog', { name: 'Delete this draft?' })
      .getByRole('button', { name: 'Delete draft' })
      .click();
    await expect(page).toHaveURL(/\/inventory\/receipts$/);
    await page.getByPlaceholder('Search GR, vendor, PO, invoice').fill(`DEL-${run}`);
    await expect(page.getByText('No Goods Receipt matches.')).toBeVisible();
  });

  test('REQ-IAM-013 the Planner has no Goods Receipts', async ({ page }) => {
    await signIn(page, 'planner');
    await page.goto('/inventory/receipts');
    await expect(page.getByPlaceholder('Search GR, vendor, PO, invoice')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Goods Receipt', exact: true })).toHaveCount(0);
  });
});
