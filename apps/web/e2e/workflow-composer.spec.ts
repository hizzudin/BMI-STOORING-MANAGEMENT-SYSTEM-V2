import { expect, test } from '@playwright/test';
import { addVehicle, signIn } from './spk-helpers';

test.describe('TASK-319 workflow composer', () => {
  test('FLW-PLN-12 composes steps in Flow, edits details in the overlay, saves the DAG and reads readiness in List', async ({
    page,
    request,
  }, testInfo) => {
    const run = `${Date.now().toString(36)}${testInfo.retry}`.toUpperCase();
    await signIn(page);
    const vehicleId = await addVehicle(request, new URL(page.url()).origin, run);
    await page.goto(`/spk/new?vehicle=${vehicleId}`);
    await page.getByLabel('Title').fill(`DAG brakes ${run}`);
    await page.getByLabel('Category').selectOption('Corrective');
    await page.getByLabel('Description').fill('Inspect and replace brake pads.');
    await page.getByRole('button', { name: 'Add step: Dummy step' }).click();
    await page.getByRole('button', { name: 'Add step: Dummy step' }).click();
    const flow = page.getByRole('region', { name: 'Workflow Flow' });
    await expect(flow.getByRole('article')).toHaveCount(2);

    await flow.getByRole('button', { name: 'Edit details step-1' }).click();
    let dialog = page.getByRole('dialog');
    await dialog.getByLabel('Step title').fill('Inspect brakes');
    await dialog.getByLabel('Next unlock').selectOption('After_Verified');
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await flow.getByRole('button', { name: 'Edit details step-2' }).click();
    dialog = page.getByRole('dialog');
    await dialog.getByLabel('Step title').fill('Replace pads');
    await dialog.getByRole('button', { name: 'Done' }).click();

    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page).toHaveURL(/\/spk\/\d+\/edit\?saved=1$/);
    await expect(page.getByText('Saved.')).toBeVisible();
    await expect(flow.getByText('Inspect brakes')).toBeVisible();
    await expect(flow.getByText('Replace pads')).toBeVisible();

    await page.getByRole('button', { name: 'List' }).click();
    const list = page.getByRole('region', { name: 'Workflow List' });
    await expect(list.getByText('START STEPS')).toBeVisible();
    await expect(list.getByText('NEXT 1')).toBeVisible();
    await expect(list.getByText('Inspect brakes')).toBeVisible();
    await expect(list.getByText('Replace pads')).toBeVisible();
    await expect(list.getByText(/Depends on:/)).toContainText(/Step:\d+/);
  });
});
