import { expect, test } from '@playwright/test';
import { signIn } from './spk-helpers';

// FLW-PLN-08 (TASK-209, REQ-REG-007, DEC-70, DEC-164, DEC-165): the Planner keeps PM packages per
// vehicle class: New package and Edit package with a preset and ordered tasks, the class filter,
// Deactivate and Activate, and a Towed class that takes days only.
test.describe.configure({ mode: 'serial' });

test.describe('PM packages', () => {
  test('FLW-PLN-08 REQ-REG-007 create, edit, filter, deactivate, activate and the Towed class', async ({
    page,
  }, testInfo) => {
    test.slow();
    const run = `${Date.now().toString(36)}${testInfo.retry}`.toUpperCase().slice(-8);
    const code = `PM-${run}`;
    const name = `E2E PM ${run}`;
    const renamed = `${name} 2`;
    const presetName = `E2E PM preset ${run}`;
    await signIn(page);

    // A preset of this attempt, so a retry never depends on one an earlier attempt changed.
    await page.goto('/spk/new');
    await page.getByLabel('Category').selectOption('PM');
    await page.getByRole('button', { name: 'Add step: Dummy step' }).click();
    await page.getByRole('button', { name: 'Save as preset' }).click();
    const savePreset = page.getByRole('dialog', { name: 'Save as preset' });
    await savePreset.getByLabel('Preset name').fill(presetName);
    await savePreset.getByRole('button', { name: 'Save preset' }).click();
    await expect(savePreset.getByRole('status')).toHaveText('Saved as version 1.');
    await savePreset.getByRole('button', { name: 'Cancel' }).click();

    // The Settings card opens the page.
    await page.goto('/settings');
    await page.getByRole('link', { name: 'PM packages' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('PM packages');

    // New package with the preset and two tasks.
    await page.getByRole('button', { name: 'New package' }).click();
    const dialog = page.getByRole('dialog', { name: 'New package' });
    await dialog.getByLabel('Package code').fill(code);
    await dialog.getByLabel('Name').fill(name);
    await dialog.getByLabel('Vehicle class').selectOption({ label: 'E2E head' });
    await dialog.getByLabel('Interval in km').fill('10000');
    await dialog.getByLabel('Interval in days').fill('180');
    await dialog.getByLabel('SPK preset').selectOption({ label: `${presetName} v1` });
    await dialog.getByLabel('Task 1').fill('Engine oil and filter');
    await dialog.getByRole('button', { name: 'Add task' }).click();
    await dialog.getByLabel('Task 2').fill('Diesel filter');
    await dialog.getByRole('button', { name: 'Save package' }).click();
    await expect(dialog).toHaveCount(0);

    const row = page.getByRole('row').filter({ hasText: name });
    await expect(row).toContainText('10.000 km or 180 days');
    await expect(row).toContainText(`${presetName} v1`);
    await row.click();
    await expect(page.getByRole('heading', { level: 2 })).toContainText(name);
    await expect(
      page.getByText('Follows the newest version of this preset; None is allowed'),
    ).toBeVisible();
    await expect(page.getByRole('list', { name: 'Tasks' }).getByRole('listitem')).toHaveCount(2);

    // Edit: the class is fixed, the name and the task order change.
    await page.getByRole('button', { name: 'Edit package' }).click();
    const edit = page.getByRole('dialog', { name: 'Edit package' });
    await expect(edit.getByLabel('Vehicle class')).toBeDisabled();
    await edit.getByLabel('Name').fill(renamed);
    await edit.getByRole('button', { name: 'Move task up' }).nth(1).click();
    await edit.getByRole('button', { name: 'Save package' }).click();
    await expect(page.getByRole('row').filter({ hasText: renamed })).toBeVisible();
    await page.getByRole('row').filter({ hasText: renamed }).click();
    await expect(
      page.getByRole('list', { name: 'Tasks' }).getByRole('listitem').first(),
    ).toContainText('Diesel filter');

    // The class filter narrows the table.
    await page.getByLabel('Vehicle class').selectOption({ label: 'E2E tow' });
    await expect(page.getByRole('row').filter({ hasText: renamed })).toHaveCount(0);
    await page.getByLabel('Vehicle class').selectOption({ label: 'E2E head' });
    await expect(page.getByRole('row').filter({ hasText: renamed })).toHaveCount(1);

    // The preset's Used by list names the package.
    await page.goto('/settings/spk-presets');
    await page.getByRole('row').filter({ hasText: presetName }).click();
    await expect(
      page.getByRole('region', { name: 'SPK preset' }).getByText(`PM package ${renamed}`),
    ).toBeVisible();

    // A deactivated preset stays named on the package; an edit that leaves it alone saves.
    await page.goto('/settings/spk-presets');
    await page.getByRole('row').filter({ hasText: presetName }).click();
    await page.getByRole('button', { name: 'Deactivate' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Deactivate' }).click();
    await expect(page.getByRole('row').filter({ hasText: presetName })).toContainText('Inactive');
    await page.goto('/settings/pm-packages');
    await page.getByRole('row').filter({ hasText: renamed }).click();
    await expect(page.getByRole('row').filter({ hasText: renamed })).toContainText('(inactive)');
    await page.getByRole('button', { name: 'Edit package' }).click();
    const keptPreset = page.getByRole('dialog', { name: 'Edit package' });
    await expect(keptPreset.getByLabel('SPK preset')).toContainText('(inactive)');
    await keptPreset.getByRole('button', { name: 'Save package' }).click();
    await expect(page.getByRole('dialog', { name: 'Edit package' })).toHaveCount(0);

    // Deactivate and activate the package.
    await page.goto('/settings/pm-packages');
    await page.getByRole('row').filter({ hasText: renamed }).click();
    await page.getByRole('button', { name: 'Deactivate' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Deactivate' }).click();
    await expect(page.getByRole('row').filter({ hasText: renamed })).toContainText('Inactive');
    await page.getByRole('button', { name: 'Activate' }).click();
    await expect(page.getByRole('row').filter({ hasText: renamed })).toContainText('Active');

    // A Towed class has no interval in km and saves days only.
    await page.getByRole('button', { name: 'New package' }).click();
    const towed = page.getByRole('dialog', { name: 'New package' });
    await towed.getByLabel('Package code').fill(`T-${run}`);
    await towed.getByLabel('Name').fill(`E2E tow ${run}`);
    await towed.getByLabel('Vehicle class').selectOption({ label: 'E2E tow' });
    await expect(towed.getByLabel('Interval in km')).toHaveCount(0);
    await expect(towed.getByText('A Towed class uses days only.')).toBeVisible();
    await towed.getByLabel('Interval in days').fill('90');
    await towed.getByLabel('Task 1').fill('Brake and light check');
    await towed.getByRole('button', { name: 'Save package' }).click();
    await expect(page.getByRole('row').filter({ hasText: `E2E tow ${run}` })).toContainText(
      '90 days',
    );
  });
});
