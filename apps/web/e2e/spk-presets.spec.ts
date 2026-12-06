import { expect, test, type Page } from '@playwright/test';
import { e2eAccount } from './accounts';
import { addVehicle, signIn } from './spk-helpers';

// FLW-PLN-08 (TASK-208, REQ-REG-003, REQ-ENG-004, DEC-162, DEC-163): the Planner keeps an SPK
// preset through the screens with the dummy module: Save as preset makes versions, SPK presets
// renames and deactivates it, and a deactivated preset is no longer offered.
test.describe.configure({ mode: 'serial' });

const savePanel = (page: Page) => page.getByRole('dialog', { name: 'Save as preset' });
const presetRow = (page: Page, name: string) => page.getByRole('row').filter({ hasText: name });

test.describe('SPK presets', () => {
  test('FLW-PLN-08 REQ-REG-003 REQ-ENG-004 AC-ENG-003 versions, rename, start from preset, deactivate', async ({
    page,
    request,
    browser,
  }, testInfo) => {
    // A long journey with two sign-ins at the production scrypt cost.
    test.slow();
    // Unique per attempt: a retry finds the records of the failed attempt already saved.
    const run = `${Date.now().toString(36)}${testInfo.retry}`.toUpperCase();
    const name = `Brake kit ${run}`;
    const renamed = `Brake kit renamed ${run}`;
    await signIn(page);
    const vehicleId = await addVehicle(request, new URL(page.url()).origin, run);

    // Version 1 from the composer.
    await page.goto(`/spk/new?vehicle=${vehicleId}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Create SPK');
    await page.getByLabel('Category').selectOption('Corrective');
    await page.getByRole('button', { name: 'Add step: Dummy step' }).click();
    await page.getByRole('button', { name: 'Save as preset' }).click();
    await savePanel(page).getByLabel('Preset name').fill(name);
    await savePanel(page).getByRole('button', { name: 'Save preset' }).click();
    await expect(savePanel(page).getByRole('status')).toHaveText('Saved as version 1.');

    // SPK presets lists it; Edit steps opens it in Create SPK.
    await page.goto('/settings/spk-presets');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('SPK presets');
    await presetRow(page, name).click();
    await expect(presetRow(page, name)).toContainText('v1');
    await page.getByRole('link', { name: 'Edit steps in Create SPK' }).click();
    await expect(page).toHaveURL(/\/spk\/new\?preset=\d+&from=presets$/);
    const steps = page.getByRole('list', { name: 'Steps' }).getByRole('listitem');
    await expect(steps).toHaveCount(1);

    // Version 2: one more step, the version note, then the saved version.
    await page.getByRole('button', { name: 'Add step: Dummy step' }).click();
    await expect(steps).toHaveCount(2);
    await page.getByRole('button', { name: 'Save as preset' }).click();
    await expect(savePanel(page).getByLabel('Preset name')).toHaveValue(name);
    await expect(savePanel(page)).toContainText(
      'A preset with this name exists: saving makes version 2.',
    );
    await savePanel(page).getByRole('button', { name: 'Save preset' }).click();
    await expect(savePanel(page).getByRole('status')).toHaveText('Saved as version 2.');
    await savePanel(page).getByRole('button', { name: 'Cancel' }).click();

    // Rename on SPK presets (every version follows).
    await page.goto('/settings/spk-presets');
    await presetRow(page, name).click();
    await expect(presetRow(page, name)).toContainText('v2');
    await page.getByRole('button', { name: 'Rename' }).click();
    const rename = page.getByRole('dialog', { name: `Rename ${name}` });
    await rename.getByLabel('Name').fill(renamed);
    await rename.getByRole('button', { name: 'Rename' }).click();
    await expect(presetRow(page, renamed)).toContainText('v2');

    // A new SPK from the preset, saved as a draft (AC-ENG-003: it keeps its own steps).
    await page.goto(`/spk/new?vehicle=${vehicleId}`);
    await page.getByLabel('Title').fill(`From preset ${run}`);
    await page.getByRole('button', { name: 'Start from preset' }).click();
    const start = page.getByRole('dialog', { name: 'Start from preset' });
    await start.getByLabel('Preset').selectOption({ label: `${renamed} v2` });
    await start.getByRole('button', { name: 'Replace steps' }).click();
    await expect(steps).toHaveCount(2);
    await expect(page.getByLabel('Category')).toHaveValue('Corrective');
    await page.getByLabel('Description').fill('Brakes squeal on the left.');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByText('Saved.')).toBeVisible();
    await expect(steps).toHaveCount(2);

    // Deactivate; the preset is no longer offered.
    await page.goto('/settings/spk-presets');
    await presetRow(page, renamed).click();
    await page.getByRole('button', { name: 'Deactivate' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Deactivate' }).click();
    await expect(presetRow(page, renamed)).toContainText('Inactive');

    await page.goto(`/spk/new?vehicle=${vehicleId}`);
    await page.getByRole('button', { name: 'Start from preset' }).click();
    await expect(
      page.getByRole('dialog', { name: 'Start from preset' }).getByRole('option', {
        name: `${renamed} v2`,
      }),
    ).toHaveCount(0);

    // The System Admin's DocumentTypes select does not offer it either.
    const admin = e2eAccount('systemAdmin');
    const context = await browser.newContext();
    const adminPage = await context.newPage();
    const origin = new URL(page.url()).origin;
    await adminPage.goto(`${origin}/login`);
    await adminPage.getByLabel('Email').fill(admin.email);
    await adminPage.getByLabel('Password').fill(admin.password);
    await adminPage.getByRole('button', { name: 'Sign in' }).click();
    await expect(adminPage).not.toHaveURL(/\/login/);
    await adminPage.goto(`${origin}/settings/document-types`);
    await adminPage.getByRole('row', { name: /^KIR/ }).click();
    const select = adminPage
      .getByRole('region', { name: 'Document type' })
      .getByLabel('SPK preset');
    await expect(select.getByRole('option', { name: 'None' })).toHaveCount(1);
    await expect(select.getByRole('option', { name: new RegExp(renamed) })).toHaveCount(0);
    await context.close();
  });
});
