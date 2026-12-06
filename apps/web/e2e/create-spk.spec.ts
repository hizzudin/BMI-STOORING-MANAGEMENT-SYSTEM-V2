import { expect, test } from '@playwright/test';
import { addVehicle, signIn } from './spk-helpers';

// FLW-PLN-01 (DEC-126, DEC-127, TASK-207): the Planner opens Create SPK from a vehicle and saves a
// draft; Submit stays disabled until the step composer adds a step. The draft shows in the Draft tab
// of SPKList, where Open returns to Create SPK. The second test composes, moves, saves and submits.
test.describe.configure({ mode: 'serial' });

test.describe('Create SPK', () => {
  test('FLW-PLN-01 REQ-SPK-001 REQ-SPK-010 DEC-126 DEC-127 from a vehicle: Save draft, Submit for approval is disabled with no step, then in the Draft tab', async ({
    page,
    request,
  }, testInfo) => {
    // Unique per attempt: a retry finds the records of the failed attempt already saved.
    const run = `${Date.now().toString(36)}${testInfo.retry}`.toUpperCase();
    await signIn(page);
    const vehicleId = await addVehicle(request, new URL(page.url()).origin, run);

    await page.goto(`/vehicles/${vehicleId}`);
    await page.getByRole('link', { name: 'Create SPK' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Create SPK');
    await expect(page.getByLabel('Vehicle', { exact: true })).toHaveValue(String(vehicleId));

    await page.getByLabel('Title').fill('PM 20.000 km');
    await page.getByLabel('Category').selectOption('PM');
    await page.getByLabel('Urgency').selectOption('High');
    await page.getByLabel('Description').fill('Service per PM package TH-20K.');
    await page.getByRole('button', { name: 'Save draft' }).click();

    await expect(page).toHaveURL(/\/spk\/\d+\/edit\?saved=1$/);
    await expect(page.getByText('Saved.')).toBeVisible();
    const crumb = page.getByText(/Surat Perintah Kerja \/ SPK-\d{10,}/);
    await expect(crumb).toBeVisible();
    const spkNumber = ((await crumb.textContent()) ?? '').split(' / ')[1] ?? '';
    await expect(page.getByText('Draft', { exact: true })).toBeVisible();

    // TASK-207 (REQ-REG-004): with no step the Checks name it and Submit stays disabled.
    await expect(page.getByRole('button', { name: 'Submit for approval' })).toBeDisabled();
    await expect(page.getByText('Add at least one step before submitting.')).toBeVisible();
    await expect(page.getByText('Draft', { exact: true })).toBeVisible();

    await page.goto('/spk');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Surat Perintah Kerja');
    await expect(page.getByRole('link', { name: 'Create SPK' })).toHaveAttribute(
      'href',
      '/spk/new',
    );
    await page.getByRole('tab', { name: /^Draft/ }).click();
    const row = page.getByRole('row').filter({ hasText: spkNumber });
    await expect(row).toContainText(`B ${run}`);
    await expect(row).toContainText('High');
    await row.getByRole('link', { name: 'Open' }).click();
    await expect(page).toHaveURL(/\/spk\/\d+\/edit$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Create SPK');
  });

  test('FLW-PLN-01 REQ-SPK-017 REQ-REG-004 composes two steps, moves one, saves, submits and finds the SPK on Pending approval', async ({
    page,
    request,
  }, testInfo) => {
    const run = `${Date.now().toString(36)}${testInfo.retry}`.toUpperCase();
    await signIn(page);
    const vehicleId = await addVehicle(request, new URL(page.url()).origin, run);
    const title = `Brake check ${run}`;

    await page.goto(`/spk/new?vehicle=${vehicleId}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Create SPK');
    // TASK-208 (DEC-163): the preset buttons sit in the Steps card header.
    await expect(
      page
        .getByRole('region', { name: 'Steps' })
        .getByRole('button', { name: 'Start from preset' }),
    ).toBeVisible();
    await expect(page.getByLabel('Vehicle', { exact: true })).toHaveValue(String(vehicleId));
    await page.getByLabel('Title').fill(title);
    await page.getByLabel('Category').selectOption('Corrective');
    await page.getByLabel('Urgency').selectOption('Normal');
    await page.getByLabel('Description').fill('Brakes squeal on the left.');

    await page.getByRole('button', { name: 'Add step: Dummy step' }).click();
    await page.getByRole('button', { name: 'Add step: Dummy step' }).click();
    const steps = page.getByRole('list', { name: 'Steps' }).getByRole('listitem');
    await expect(steps).toHaveCount(2);
    await steps.nth(1).getByRole('checkbox', { name: 'Optional' }).check();
    await steps.nth(1).getByRole('button', { name: 'Move step up' }).click();
    await expect(steps.nth(0).getByRole('checkbox', { name: 'Optional' })).toBeChecked();
    await expect(steps.nth(1).getByRole('checkbox', { name: 'Optional' })).not.toBeChecked();

    const checks = page.getByRole('region', { name: 'Checks' });
    await expect(checks).toContainText('At least one step');
    await expect(checks).toContainText('Every step has an executor role');

    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByText('Saved.')).toBeVisible();
    await expect(steps).toHaveCount(2);

    await page.getByRole('button', { name: 'Submit for approval' }).click();
    // T2: the page shows the SPK read only once the server took it.
    await expect(page.getByText('Pending approval', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Remove step' })).toHaveCount(0);
    await page.goto('/spk');
    await page.getByRole('tab', { name: /^Pending approval/ }).click();
    // SPKList rows name the plate, not the title; the moved Optional step is step 1.
    const row = page.getByRole('row').filter({ hasText: `B ${run}` });
    await expect(row).toContainText('Pending approval');
    await expect(row).toContainText('Step 1 Dummy step');
  });
});
