import { expect, test, type Page } from '@playwright/test';
import { signIn } from './spk-helpers';

// TASK-215 (REQ-REG-008, REQ-REG-005, DEC-150): Settings › Modules for holders of registry.manage.
// The e2e seed holds three rows with no module code (Not in code) and the dummy, the one module
// with code (DEC-148), so it is Active.
test.describe.configure({ mode: 'serial' });

const panel = (page: Page) => page.getByRole('region', { name: 'Module' });
const positionOf = async (page: Page, name: string) =>
  (await page.getByRole('row').allInnerTexts()).findIndex((text) => text.includes(name));

test.describe('Settings Modules', () => {
  test('REQ-REG-008 DEC-150 the System Admin renames a module and reorders the palette', async ({
    page,
  }) => {
    await signIn(page, 'systemAdmin');
    await page.goto('/settings');
    await page.getByRole('link', { name: 'Modules' }).click();
    await expect(page).toHaveURL(/\/settings\/modules$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Modules' })).toBeVisible();

    const row = page.getByRole('row', { name: /Wheel alignment/ });
    await expect(row).toContainText('Not in code');
    await row.click();
    await expect(panel(page)).toContainText(
      'This module has no code yet; it is not offered in Create SPK.',
    );

    await panel(page).getByLabel('Name').fill('Wheel alignment E2E');
    await panel(page).getByRole('button', { name: 'Save' }).click();
    await expect(panel(page).getByRole('status')).toHaveText('Saved.');
    const renamed = page.getByRole('row', { name: /Wheel alignment E2E/ });
    await expect(renamed).toBeVisible();

    const before = await positionOf(page, 'Wheel alignment E2E');
    await page.getByRole('button', { name: 'Move up' }).click();
    await expect(page.getByText('Palette order changed. Not saved yet.')).toBeVisible();
    await page.getByRole('button', { name: 'Save order' }).click();
    await expect(page.getByText('Palette order changed. Not saved yet.')).toBeHidden();
    await page.reload();
    await expect(renamed).toBeVisible();
    expect(await positionOf(page, 'Wheel alignment E2E')).toBe(before - 1);

    // Put the seed back as it was.
    await renamed.click();
    await page.getByRole('button', { name: 'Move down' }).click();
    await page.getByRole('button', { name: 'Save order' }).click();
    await expect(page.getByText('Palette order changed. Not saved yet.')).toBeHidden();
    await panel(page).getByLabel('Name').fill('Wheel alignment');
    await panel(page).getByRole('button', { name: 'Save' }).click();
    await expect(panel(page).getByRole('status')).toHaveText('Saved.');
  });

  test('REQ-REG-005 DEC-150 a Planner deactivates and activates a module with a reason', async ({
    page,
  }) => {
    await signIn(page, 'planner');
    await page.goto('/settings/modules');
    const row = page.getByRole('row', { name: /Dummy step/ });
    await expect(row).toContainText('Active');
    await row.click();

    await panel(page).getByRole('button', { name: 'Deactivate' }).click();
    const deactivate = page.getByRole('dialog', { name: 'Deactivate Dummy step?' });
    await expect(deactivate.getByRole('button', { name: 'Deactivate' })).toBeDisabled();
    await deactivate.getByLabel('Reason').fill('E2E check');
    await deactivate.getByRole('button', { name: 'Deactivate' }).click();
    await expect(row).toContainText('Inactive');

    await row.click();
    await panel(page).getByRole('button', { name: 'Activate' }).click();
    const activate = page.getByRole('dialog', { name: 'Activate Dummy step?' });
    await activate.getByLabel('Reason').fill('E2E check done');
    await activate.getByRole('button', { name: 'Activate' }).click();
    await expect(row).not.toContainText('Inactive');
  });
});
