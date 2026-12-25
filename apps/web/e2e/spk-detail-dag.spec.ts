import { expect, test } from '@playwright/test';
import { addVehicle, signIn } from './spk-helpers';

test.setTimeout(240_000);

test.describe('TASK-319 DEC-199 SPKDetail overview', () => {
  test('legacy linear SPK keeps StepTracker and does not render the DAG overview', async ({
    browser,
    request,
  }, testInfo) => {
    const run = `${Date.now().toString(36)}${testInfo.retry}`.toUpperCase();
    const title = `Linear overview ${run}`;
    const planner = await browser.newPage();
    const supervisor = await browser.newPage();
    await signIn(planner);
    const vehicleId = await addVehicle(request, new URL(planner.url()).origin, run);
    await planner.goto(`/spk/new?vehicle=${vehicleId}`);
    await planner.getByLabel('Title').fill(title);
    await planner.getByLabel('Category').selectOption('Corrective');
    await planner.getByLabel('Description').fill('One linear step.');
    await planner.getByRole('button', { name: 'Add step: Dummy step' }).click();
    await planner.getByRole('button', { name: 'Save draft' }).click();
    await expect(planner).toHaveURL(/\/spk\/\d+\/edit\?saved=1$/);
    const spkId = Number(planner.url().match(/\/spk\/(\d+)\//)?.[1]);
    await planner.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(planner.getByText('Pending approval', { exact: true })).toBeVisible();

    await signIn(supervisor, 'supervisor');
    await supervisor.goto('/approvals');
    await supervisor.getByRole('button', { name: 'Creation' }).click();
    await supervisor.getByLabel('Search SPK, plate').fill(title);
    const row = supervisor.getByRole('row', { name: new RegExp(title) });
    await expect(row).toHaveCount(1);
    await row.getByRole('link', { name: 'Open review' }).click();
    await supervisor.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(supervisor.getByText(/^Approved by Supervisor:/)).toBeVisible();

    await planner.goto(`/spk/${spkId}`);
    await expect(planner.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(planner.getByRole('list', { name: 'Steps' })).toBeVisible();
    await expect(planner.getByText('Workflow overview')).toHaveCount(0);
  });
});
