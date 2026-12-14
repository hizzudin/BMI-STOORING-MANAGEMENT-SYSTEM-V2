import { expect, test, type Locator, type Page } from '@playwright/test';
import { signIn } from './spk-helpers';

// FLW-WHM-04 (TASK-302, DEC-178): the Warehouse Manager keeps the parts master.
test.describe.configure({ mode: 'serial' });

const inList = async (page: Page, sku: string) => {
  await page.goto('/inventory');
  await page.getByPlaceholder('Search code or name').fill(sku);
  return page.getByRole('row').filter({ hasText: sku });
};

/**
 * 31 November with real keys: the browser keeps the text but gives the field no value. The order of day
 * and month follows the computer, so the day is found first. True when the day comes first.
 */
const overTyped = async (field: Locator) => {
  await field.fill('2026-11-30');
  await field.press('ArrowUp');
  const dayFirst = (await field.inputValue()) === '';
  if (!dayFirst) {
    await field.fill('2026-11-30');
    await field.press('ArrowRight');
    await field.press('ArrowUp');
  }
  await expectImpossible(field);
  return dayFirst;
};
const expectImpossible = async (field: Locator) =>
  expect(
    await field.evaluate((input: HTMLInputElement) => [input.value, input.validity.badInput]),
  ).toEqual(['', true]);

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

test.describe('FLW-WHM-04 Stock card', () => {
  test('REQ-INV-007 REQ-INV-008 the stock card of a part and its export', async ({ page }) => {
    await signIn(page, 'warehouse');
    const row = await inList(page, 'E2E-STK-01');
    await row.getByRole('cell', { name: 'E2E-STK-01' }).click();
    await page.getByRole('link', { name: 'Open stock card' }).click();
    await expect(page).toHaveURL(/\/inventory\/stock-card\?part=\d+$/);
    await expect(page.getByRole('link', { name: 'Stock card', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    const main = page.getByRole('main');
    const balance = main.getByRole('cell', { name: '3', exact: true }).first();
    await expect(balance).toBeVisible();

    await page.getByLabel('From').fill('2100-01-01');
    await expect(main).toContainText('No stock movements in this period.');
    await page.getByLabel('From').fill('');
    await expect(balance).toBeVisible();

    const dateMessage = page.getByRole('alert').filter({ hasText: 'Enter a date from 2000' });
    const to = main.getByLabel('To', { exact: true });
    const dayFirst = await overTyped(to);
    await expect(dateMessage).toBeVisible();
    // Emptied, or typed into an empty field: the browser sends no change, so leaving or Enter tells.
    await to.fill('');
    await to.blur();
    await expect(balance).toBeVisible();
    await to.pressSequentially(dayFirst ? '31112026' : '11312026');
    await expectImpossible(to);
    await to.press('Enter');
    await expect(dateMessage).toBeVisible();
    await expect(page.getByRole('button', { name: 'Export' })).toBeDisabled();
    await to.fill('');
    await to.blur();
    await expect(balance).toBeVisible();

    await page.getByRole('button', { name: 'Export' }).click();
    const dates = page.getByRole('dialog', { name: 'Export stock card' });
    const until = dates.getByLabel('To', { exact: true });
    await overTyped(until);
    await expect(dateMessage).toBeVisible();
    await expect(dates.getByRole('button', { name: 'Export' })).toBeDisabled();
    await dates.getByRole('button', { name: 'Close' }).click();

    for (const format of ['xlsx', 'csv']) {
      await page.getByRole('button', { name: 'Export' }).click();
      const panel = page.getByRole('dialog', { name: 'Export stock card' });
      await expect(panel.getByLabel('Part', { exact: true })).toHaveValue(/^\d+$/);
      await expect(panel.getByLabel('From')).toHaveValue('');
      await expect(panel.getByLabel('Unit cost')).not.toBeChecked();
      await panel.getByLabel('Format').selectOption(format);
      const download = page.waitForEvent('download');
      await panel.getByRole('button', { name: 'Export' }).click();
      expect((await download).suggestedFilename()).toMatch(
        new RegExp(`^stock-card-E2E-STK-01-\\d{4}-\\d{2}-\\d{2}\\.${format}$`),
      );
      await expect(panel).toHaveCount(0);
    }
  });
});
