import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eAccount, type E2eAccount } from './accounts';
import { addVehicle, signIn } from './spk-helpers';

// QA screenshots for TASK-319 at 1440×900. Run with the playwright config viewport overridden.
const shotDir = resolve(process.cwd(), '../../specs/evidence/task319');
mkdirSync(shotDir, { recursive: true });
const shot = async (page: Page, name: string) => {
  await page.screenshot({ path: resolve(shotDir, name), fullPage: false });
};
test.describe.configure({ mode: 'serial' });

async function apiToken(request: APIRequestContext, origin: string, key: E2eAccount['key']) {
  const account = e2eAccount(key);
  const reply = await request.post('/api/auth/sign-in', {
    headers: { Origin: origin },
    data: { email: account.email, password: account.password, client: 'mobile' },
  });
  expect(reply.status()).toBe(200);
  return ((await reply.json()) as { accessToken: string }).accessToken;
}
const step = (key: string, extra: Record<string, unknown> = {}) => ({
  key,
  module: 'Dummy',
  executorRoles: ['Mechanic'],
  verifierRole: 'Planner',
  isOptional: false,
  options: {},
  details: {},
  ...extra,
});
async function apiWrite(
  request: APIRequestContext,
  origin: string,
  token: string,
  method: 'POST' | 'GET',
  path: string,
  key: string,
  data?: unknown,
) {
  return request.fetch(`${origin}/api${path}`, {
    method,
    headers: {
      Origin: origin,
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      ...(method === 'GET' ? {} : { 'idempotency-key': key }),
    },
    data,
  });
}
async function seedDag(
  request: APIRequestContext,
  origin: string,
  run: string,
  shape: 'held' | 'auto-gateway',
) {
  const vehicleId = await addVehicle(request, origin, run);
  const planner = await apiToken(request, origin, 'planner');
  const mechanic = await apiToken(request, origin, 'mechanic');
  const supervisor = await apiToken(request, origin, 'supervisor');
  const held = shape === 'held';
  const steps = held
    ? [step('split', { splitMode: 'XOR', splitDeciderRole: 'Planner' }), step('yes'), step('no')]
    : [step('start'), step('a'), step('b')];
  const gateways = held
    ? []
    : [{ key: 'gw', kind: 'Xor_Split', splitDeciderRole: 'Planner', splitDefaultBranchKey: null }];
  const edges = held
    ? [
        {
          from: 'split',
          to: 'yes',
          branchKey: 'yes',
          condition: { field: 'spk.off_days', op: 'eq', value: 99 },
        },
        {
          from: 'split',
          to: 'no',
          branchKey: 'no',
          condition: { field: 'spk.off_days', op: 'eq', value: 99 },
        },
      ]
    : [
        { from: 'start', to: 'gw' },
        {
          from: 'gw',
          to: 'a',
          branchKey: 'a',
          condition: { field: 'spk.off_days', op: 'eq', value: 0 },
        },
        {
          from: 'gw',
          to: 'b',
          branchKey: 'b',
          condition: { field: 'spk.off_days', op: 'eq', value: 1 },
        },
      ];
  const title = `DAG flow ${run}`;
  const body = {
    vehicleId,
    title,
    category: 'Corrective',
    priority: 'Normal',
    requiresDowntime: false,
    description: 'DAG workflow QA screenshot.',
    steps,
    gateways,
    edges,
    presetId: null,
  };
  const created = await apiWrite(request, origin, planner, 'POST', '/spks', `create-${run}`, body);
  expect(created.status()).toBe(201);
  const spk = ((await created.json()) as { spk: { id: number; version: number } }).spk;
  const submitted = await apiWrite(
    request,
    origin,
    planner,
    'POST',
    `/spks/${spk.id}/submit`,
    `submit-${run}`,
    { ...body, version: spk.version },
  );
  expect(submitted.status()).toBe(200);
  const version = ((await submitted.json()) as { spk: { version: number } }).spk.version;
  const approved = await apiWrite(
    request,
    origin,
    supervisor,
    'POST',
    `/approvals/spk/${spk.id}/approve`,
    `approve-${run}`,
    { version },
  );
  expect(approved.status()).toBe(200);
  const detailReply = await apiWrite(request, origin, planner, 'GET', `/spks/${spk.id}/detail`, '');
  const detail = ((await detailReply.json()) as { detail: { steps: { id: number }[] } }).detail;
  const firstStep = detail.steps[0]?.id;
  if (!firstStep) throw new Error('no first step');
  const started = await apiWrite(
    request,
    origin,
    mechanic,
    'POST',
    `/spks/${spk.id}/steps/${firstStep}/start`,
    `start-${run}`,
    {},
  );
  expect(started.status()).toBe(200);
  const submittedStep = await apiWrite(
    request,
    origin,
    mechanic,
    'POST',
    `/spks/${spk.id}/steps/${firstStep}/submit`,
    `step-submit-${run}`,
    { fileIds: [] },
  );
  expect(submittedStep.status()).toBe(200);
  return { id: spk.id, title };
}

test('TASK-319 QA composer Flow/List/overlay/gateway screenshots at 1440x900', async ({
  page,
  request,
}, testInfo) => {
  const run = `${Date.now().toString(36)}${testInfo.retry}`.toUpperCase();
  await signIn(page);
  const origin = new URL(page.url()).origin;
  const vehicleId = await addVehicle(request, origin, run);
  await page.goto(`/spk/new?vehicle=${vehicleId}`);
  await page.getByLabel('Title').fill(`DAG compose ${run}`);
  await page.getByLabel('Category').selectOption('PM');
  await page.getByLabel('Urgency').selectOption('Normal');
  await page.getByLabel('Description').fill('Compose a DAG workflow in Flow and List.');
  await page.getByRole('button', { name: 'Add step: Dummy step' }).click();
  await page.getByRole('button', { name: 'Add step: Dummy step' }).click();
  await page.getByRole('button', { name: 'Add gateway' }).click();
  await page
    .getByRole('dialog', { name: 'And split gateway' })
    .getByRole('button', { name: 'Save gateway' })
    .click();
  await expect(page.getByTestId('composer-violations')).toBeVisible();
  const firstNode = page.getByRole('list', { name: 'Steps' }).getByRole('listitem').first();
  await firstNode.locator('.composer-node-title').click();
  await firstNode.getByTestId('detail-overlay').press('Escape');
  await page.getByLabel('Source').selectOption({ label: 'Dummy' });
  await page.getByLabel('Target').selectOption({ index: 2 });
  await page.getByRole('button', { name: 'Connect to…' }).click();
  await expect(page.getByLabel('Workflow edges')).toContainText('Dummy → Dummy');
  await page.getByRole('region', { name: 'Steps' }).scrollIntoViewIfNeeded();
  await shot(page, '01-composer-flow.png');
  const first = page.getByRole('list', { name: 'Steps' }).getByRole('listitem').first();
  await first.locator('.composer-node-title').click();
  await expect(first.getByTestId('detail-overlay')).toBeVisible();
  await shot(page, '02-composer-detail-overlay.png');
  await first.getByTestId('detail-overlay').press('Escape');
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await expect(page.getByTestId('list-view')).toBeVisible();
  await shot(page, '03-composer-list.png');
  await page.getByRole('button', { name: 'Flow', exact: true }).click();
  await page.getByRole('button', { name: 'Add gateway' }).click();
  await expect(page.getByRole('dialog', { name: 'And split gateway' })).toBeVisible();
  await shot(page, '04-gateway-dialog.png');
  await page
    .getByRole('dialog', { name: 'And split gateway' })
    .getByRole('button', { name: 'Cancel' })
    .click();
});

test('TASK-319 QA held split read-only overview + Decide dialog screenshots', async ({
  page,
  request,
}, testInfo) => {
  const run = `${Date.now().toString(36)}${testInfo.retry}`.toUpperCase();
  await signIn(page);
  const origin = new URL(page.url()).origin;
  const seeded = await seedDag(request, origin, run, 'held');
  await page.goto(`/spk/${seeded.id}`);
  await expect(page.getByRole('region', { name: 'Workflow overview' })).toBeVisible();
  await expect(page.getByText(/Needs_Decision/).first()).toBeVisible();
  await shot(page, '05-spkdetail-held-overview.png');
  await page.getByRole('button', { name: /Decide XOR split at/ }).click();
  await expect(page.getByRole('dialog', { name: 'Decide split' })).toBeVisible();
  await shot(page, '06-decide-dialog.png');
});

test('TASK-319 QA mechanic DAG runtime overview screenshot', async ({
  page,
  request,
}, testInfo) => {
  const run = `${Date.now().toString(36)}${testInfo.retry}`.toUpperCase();
  await signIn(page, 'mechanic');
  const origin = new URL(page.url()).origin;
  const seeded = await seedDag(request, origin, run, 'auto-gateway');
  await page.goto(`/spk/${seeded.id}`);
  const overview = page.getByRole('region', { name: 'Workflow overview' });
  await expect(overview).toBeVisible();
  await expect(overview).toContainText('Active: a');
  await shot(page, '07-mechanic-runtime-overview.png');
});
