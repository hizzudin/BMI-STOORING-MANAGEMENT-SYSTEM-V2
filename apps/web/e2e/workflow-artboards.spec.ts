import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { addVehicle, openSeededSpk, signIn } from './spk-helpers';

test.setTimeout(300_000);
const out = resolve(process.cwd(), '../../specs/evidence/TASK-319');
mkdirSync(out, { recursive: true });

async function openSpk(page: Page, spkId: number, title: string) {
  await page.goto(`/spk/${spkId}`);
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
}

test('TASK-319 capture 1440x900 evidence screenshots for the five artboard states', async ({
  browser,
  request,
}, testInfo) => {
  const run = `${Date.now().toString(36)}${testInfo.retry}`.toUpperCase();
  const title = `Artboard DAG ${run}`;
  const planner = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const supervisor = await browser.newPage();
  const mechanic = await browser.newPage();
  await signIn(planner);
  const vehicleId = await addVehicle(request, new URL(planner.url()).origin, run);
  await planner.goto(`/spk/new?vehicle=${vehicleId}`);
  await planner.getByLabel('Title').fill(title);
  await planner.getByLabel('Category').selectOption('Corrective');
  await planner.getByLabel('Description').fill('Inspect brakes and choose one repair branch.');
  await planner.getByRole('button', { name: 'Add step: Dummy step' }).click();
  await planner.getByRole('button', { name: 'Add step: Dummy step' }).click();
  const flow = planner.getByRole('region', { name: 'Workflow Flow' });
  await flow.getByRole('button', { name: 'Edit details step-1' }).click();
  let dialog = planner.getByRole('dialog');
  await dialog.getByLabel('Step title').fill('Inspect brakes');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await planner.screenshot({ path: resolve(out, 'CreateSPK.png') });

  await planner.getByRole('button', { name: 'List' }).click();
  await planner.screenshot({ path: resolve(out, 'WorkflowComposerList.png') });
  await planner.getByRole('button', { name: 'Flow' }).click();
  await flow.getByRole('button', { name: 'Edit condition step-1 to step-2' }).click();
  dialog = planner.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Add condition' }).click();
  await planner.screenshot({ path: resolve(out, 'GatewayCondition.png') });
  await dialog.getByRole('button', { name: 'Close condition editor' }).click();

  await planner.getByRole('button', { name: 'Add step: Dummy step' }).click();
  const keys = await flow
    .locator('[data-node-key]')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-node-key') ?? ''));
  expect(keys).toHaveLength(3);
  await planner.getByRole('button', { name: 'List' }).click();
  await planner.getByRole('button', { name: /^Remove dependency / }).last().click();
  await planner.getByLabel(`Add dependency to ${keys[2]}`).selectOption(keys[0]!);
  await planner.getByRole('button', { name: 'Flow' }).click();
  await flow.getByRole('button', { name: `Edit details ${keys[0]}` }).click();
  dialog = planner.getByRole('dialog');
  await dialog.getByLabel('Split mode').selectOption('XOR');
  await dialog.getByRole('button', { name: 'Done' }).click();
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
  await expect(planner.getByRole('region', { name: 'Workflow runtime' })).toBeVisible();
  await planner.screenshot({ path: resolve(out, 'SPKDetail.png') });

  await signIn(planner);
  await openSeededSpk(planner, 'Complete me');
  await planner.screenshot({ path: resolve(out, 'SPKDetailVerify.png') });
});
