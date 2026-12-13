import { expect, test, type Page } from '@playwright/test';
import { signIn } from './spk-helpers';

// FLW-WHM-04 (TASK-302, DEC-178): the Warehouse Manager keeps the parts master.
test.describe.configure({ mode: 'serial' });

const inList = async (page: Page, sku: string) => {
  await page.goto('/inventory');
  await page.getByPlaceholder('Search code or name').fill(sku);
  return page.getByRole('row').filter({ hasText: sku });
};

test.describe('FLW-WHM-04 Parts master', () => {
  test('REQ-INV-001 REQ-INV-002 REQ-INV-003 add, find, edit, deactivate and activate a part', async ({
    page,
  }) => {
    const run = Date.now().toString(36);
    const sku = `E2E-${run.toUpperCase()}`;
    const name = `Coolant ${run}`;
    await signIn(page, 'warehouse');
    await page.getByRole('link', { name: 'Inventory' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Inventory' })).toBeVisible();

    await page.getByRole('link', { name: 'Add part' }).click();
    await page.getByLabel('SKU').fill(sku.toLowerCase());
    await page.getByLabel('Name').fill(name);
    await page.getByLabel('Category', { exact: true }).selectOption('New category…');
    await page.getByLabel('New category').fill(`Cairan ${run}`);
    await page.getByLabel('Unit').selectOption('L');
    await page.getByLabel('Reorder point').fill('2,5');
    await page.getByRole('button', { name: 'Save part' }).click();

    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    await expect(page).toHaveURL(/\/inventory\/\d+$/);
    const main = page.getByRole('main');
    await expect(main).toContainText(sku);
    await expect(main).toContainText('0 L');
    await expect(main).toContainText('2,5 L');
    await expect(main).toContainText('Not used yet.');

    const row = await inList(page, sku);
    await expect(row).toContainText('Out of stock');
    await row.getByText('Out of stock').click();
    await expect(page.getByText('No stock movements yet.')).toBeVisible();

    await row.getByRole('link', { name }).click();
    await page.getByRole('link', { name: 'Edit part' }).click();
    await page.getByLabel('Rack').fill('B-07');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Give a reason for the change.')).toBeVisible();
    await page.getByLabel('Reason for the change').fill('New rack');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    await expect(main).toContainText('B-07');

    await page.getByRole('link', { name: 'Edit part' }).click();
    await page.getByRole('button', { name: 'Deactivate part' }).click();
    await page
      .getByRole('dialog', { name: `Deactivate ${name}?` })
      .getByRole('button', { name: 'Deactivate part' })
      .click();
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    await expect(await inList(page, sku)).toContainText('Inactive');

    await page.getByRole('link', { name }).click();
    await page.getByRole('link', { name: 'Edit part' }).click();
    await page.getByRole('button', { name: 'Activate part' }).click();
    await expect(page.getByRole('button', { name: 'Deactivate part' })).toBeVisible();
    await expect(await inList(page, sku)).toContainText('Out of stock');
  });

  test('AC-INV-005 a part with stock is not deactivated', async ({ page }) => {
    await signIn(page, 'warehouse');
    const row = await inList(page, 'E2E-STK-01');
    await row.getByRole('link', { name: 'Oil filter E2E' }).click();
    await page.getByRole('link', { name: 'Edit part' }).click();
    await expect(page.getByText('3 pcs are still in stock.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Deactivate part' })).toHaveCount(0);

    const id = /\/inventory\/(\d+)\//.exec(page.url())?.[1];
    const refused = await page.evaluate(async (partId) => {
      const response = await fetch(`/api/parts/${partId}/deactivate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify({ version: 1 }),
      });
      return { status: response.status, text: await response.text() };
    }, id);
    expect(refused.status).toBe(409);
    expect(refused.text).toContain('3 pcs are still in stock.');
  });

  test('REQ-IAM-013 the Planner has no Inventory', async ({ page }) => {
    await signIn(page, 'planner');
    await expect(page.getByRole('link', { name: 'Inventory' })).toHaveCount(0);
    await page.goto('/inventory');
    await expect(page.getByRole('link', { name: 'Add part' })).toHaveCount(0);
    await expect(page.getByPlaceholder('Search code or name')).toHaveCount(0);
  });
});
