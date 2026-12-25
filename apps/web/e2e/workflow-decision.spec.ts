import { expect, test, type Page } from '@playwright/test';
import { addVehicle, signIn } from './spk-helpers';

test.setTimeout(300_000);

async function openSpk(page: Page, spkId: number, title: string) {
  await page.goto(`/spk/${spkId}`);
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
}

test.describe('TASK-319 runtime decisions', () => {
  test('FLW-PLN-14 + FLW-MEC-12 held XOR split: mechanic sees read-only overview, planner decides manually and a stale second decision shows the 409 sentence', async ({
    browser,
    request,
  }, testInfo) => {
    const run = `${Date.now().toString(36)}${testInfo.retry}`.toUpperCase();
    const title = `DAG split ${run}`;
    const planner = await browser.newPage();
    const supervisor = await browser.newPage();
    const mechanic = await browser.newPage();
    await signIn(planner);
    const vehicleId = await addVehicle(request, new URL(planner.url()).origin, run);
    await planner.goto(`/spk/new?vehicle=${vehicleId}`);
    await planner.getByLabel('Title').fill(title);
    await planner.getByLabel('Category').selectOption('Corrective');
    await planner.getByLabel('Description').fill('Inspect brakes and choose one repair branch.');
    for (let i = 0; i < 3; i += 1) {
      await planner.getByRole('button', { name: 'Add step: Dummy step' }).click();
    }
    const flow = planner.getByRole('region', { name: 'Workflow Flow' });
    const keys = await flow
      .locator('[data-node-key]')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-node-key') ?? ''));
    expect(keys).toHaveLength(3);
    await planner.getByRole('button', { name: 'List' }).click();
    await planner.getByRole('button', { name: /^Remove dependency / }).last().click();
    await planner.getByLabel(`Add dependency to ${keys[2]}`).selectOption(keys[0]!);
    await planner.getByRole('button', { name: 'Flow' }).click();
    await flow.getByRole('button', { name: `Edit details ${keys[0]}` }).click();
    const details = planner.getByRole('dialog');
    await details.getByLabel('Split mode').selectOption('XOR');
    await details.getByRole('button', { name: 'Done' }).click();
    await expect(planner.getByRole('dialog')).toHaveCount(0);

    await planner.getByRole('button', { name: 'Save draft' }).click();
    await expect(planner).toHaveURL(/\/spk\/\d+\/edit\?saved=1$/);
    const spkId = Number(planner.url().match(/\/spk\/(\d+)\//)?.[1]);
    await planner.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(planner.getByText('Pending approval', { exact: true })).toBeVisible();

    await signIn(supervisor, 'supervisor');
    await supervisor.goto('/approvals');
    await supervisor.getByRole('button', { name: 'Creation' }).click();
    await supervisor.getByLabel('Search SPK, plate').fill(title);
    const creationRow = supervisor.getByRole('row', { name: new RegExp(title) });
    await expect(creationRow).toHaveCount(1);
    await creationRow.getByRole('link', { name: 'Open review' }).click();
    await supervisor.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(supervisor.getByText(/^Approved by Supervisor:/)).toBeVisible();

    // FLW-MEC-12: mechanic sees the DAG vocabulary readonly, with no composer controls.
    await signIn(mechanic, 'mechanic');
    await openSpk(mechanic, spkId, title);
    await expect(mechanic.getByLabel('Workflow overview')).toBeVisible();
    await expect(mechanic.getByRole('region', { name: 'Workflow Flow' })).toBeVisible();
    await expect(mechanic.getByRole('list', { name: 'Steps' })).toHaveCount(0);
    await expect(mechanic.getByRole('button', { name: 'Add gateway' })).toHaveCount(0);
    await expect(mechanic.getByRole('button', { name: 'Undo' })).toHaveCount(0);
    await expect(mechanic.getByRole('button', { name: 'Remove node' })).toHaveCount(0);
    await mechanic.getByRole('link', { name: 'Open step' }).click();
    await mechanic.getByRole('button', { name: 'Start work' }).click();
    await mechanic.getByRole('button', { name: 'Submit step' }).click();
    await expect(mechanic).toHaveURL(new RegExp(`/spk/${spkId}$`));

    const first = await browser.newPage();
    const second = await browser.newPage();
    await signIn(first);
    await signIn(second);
    await openSpk(first, spkId, title);
    await openSpk(second, spkId, title);
    const decide = first.getByRole('button', { name: /^Decide / });
    await expect(decide).toBeVisible();
    await decide.click();
    const dialog = first.getByRole('dialog');
    await dialog.getByRole('radio').first().check();
    const responsePromise = first.waitForResponse(
      (response) => response.url().includes('/junction-decisions/') && response.url().endsWith('/decide'),
    );
    await dialog.getByRole('button', { name: 'Decide…' }).click();
    const response = await responsePromise;
    expect(response.status()).toBe(200);
    await expect(first.getByRole('dialog')).toHaveCount(0);
    await expect(first.getByText(/Decided/).first()).toBeVisible();

    const stale = second.getByRole('button', { name: /^Decide / });
    await stale.click();
    const staleDialog = second.getByRole('dialog');
    await staleDialog.getByRole('radio').first().check();
    await staleDialog.getByRole('button', { name: 'Decide…' }).click();
    await expect(staleDialog.getByRole('alert')).toHaveText('already decided or superseded — reload');
  });

  test('FLW-PLN-14 default branch: held XOR decision keeps the default preselected and records source Default', async ({
    browser,
    request,
  }, testInfo) => {
    const run = `${Date.now().toString(36)}${testInfo.retry}`.toUpperCase();
    const title = `DAG default ${run}`;
    const planner = await browser.newPage();
    const supervisor = await browser.newPage();
    const mechanic = await browser.newPage();
    await signIn(planner);
    const vehicleId = await addVehicle(request, new URL(planner.url()).origin, run);
    await planner.goto(`/spk/new?vehicle=${vehicleId}`);
    await planner.getByLabel('Title').fill(title);
    await planner.getByLabel('Category').selectOption('Corrective');
    await planner.getByLabel('Description').fill('Inspect brakes with a default branch.');
    for (let i = 0; i < 3; i += 1) {
      await planner.getByRole('button', { name: 'Add step: Dummy step' }).click();
    }
    const flow = planner.getByRole('region', { name: 'Workflow Flow' });
    const keys = await flow
      .locator('[data-node-key]')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-node-key') ?? ''));
    await planner.getByRole('button', { name: 'List' }).click();
    await planner.getByRole('button', { name: /^Remove dependency / }).last().click();
    await planner.getByLabel(`Add dependency to ${keys[2]}`).selectOption(keys[0]!);
    await planner.getByRole('button', { name: 'Flow' }).click();
    await flow.getByRole('button', { name: `Edit details ${keys[0]}` }).click();
    const details = planner.getByRole('dialog');
    await details.getByLabel('Split mode').selectOption('XOR');
    await details.getByLabel('Default branch').selectOption({ index: 1 });
    await details.getByRole('button', { name: 'Done' }).click();
    await expect(planner.getByRole('dialog')).toHaveCount(0);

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

    await signIn(mechanic, 'mechanic');
    await openSpk(mechanic, spkId, title);
    await mechanic.getByRole('link', { name: 'Open step' }).click();
    await mechanic.getByRole('button', { name: 'Start work' }).click();
    await mechanic.getByRole('button', { name: 'Submit step' }).click();
    await expect(mechanic).toHaveURL(new RegExp(`/spk/${spkId}$`));

    await signIn(planner);
    await openSpk(planner, spkId, title);
    await planner.getByRole('button', { name: /^Decide / }).click();
    const dialog = planner.getByRole('dialog');
    const radios = dialog.getByRole('radio');
    await expect(radios.first()).toBeChecked();
    const responsePromise = planner.waitForResponse(
      (response) => response.url().includes('/junction-decisions/') && response.url().endsWith('/decide'),
    );
    await dialog.getByRole('button', { name: 'Decide…' }).click();
    expect((await responsePromise).status()).toBe(200);
    await expect(planner.getByText(/Default ·/).first()).toBeVisible();
  });
});
