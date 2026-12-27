import { expect, test, type APIRequestContext } from '@playwright/test';
import { e2eAccount, type E2eAccount } from './accounts';
import { addVehicle, signIn } from './spk-helpers';

// TASK-319: FLW-PLN-12 (compose a DAG in Flow/List), FLW-PLN-14 (held split Decide) and
// FLW-MEC-12 (work through a DAG with gateways). Secrets/keys are unique per attempt.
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
    ? [
        step('split', { splitMode: 'XOR', splitDeciderRole: 'Planner' }),
        step('yes'),
        step('no'),
      ]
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
    description: 'DAG workflow E2E.',
    steps,
    gateways,
    edges,
    presetId: null,
  };
  const created = await apiWrite(request, origin, planner, 'POST', '/spks', `create-${run}`, body);
  expect(created.status(), await created.text()).toBe(201);
  const spk = ((await created.json()) as { spk: { id: number; version: number; status: string } })
    .spk;
  const submitted = await apiWrite(
    request,
    origin,
    planner,
    'POST',
    `/spks/${spk.id}/submit`,
    `submit-${run}`,
    { ...body, version: spk.version },
  );
  expect(submitted.status(), await submitted.text()).toBe(200);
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
  expect(approved.status(), await approved.text()).toBe(200);
  const detailReply = await apiWrite(
    request,
    origin,
    planner,
    'GET',
    `/spks/${spk.id}/detail`,
    '',
  );
  expect(detailReply.status()).toBe(200);
  const detail = ((await detailReply.json()) as { detail: { steps: { id: number }[] } }).detail;
  const firstStep = detail.steps[0]?.id;
  if (!firstStep) throw new Error('seeded SPK has no first step');
  const started = await apiWrite(
    request,
    origin,
    mechanic,
    'POST',
    `/spks/${spk.id}/steps/${firstStep}/start`,
    `start-${run}`,
    {},
  );
  expect(started.status(), await started.text()).toBe(200);
  const submittedStep = await apiWrite(
    request,
    origin,
    mechanic,
    'POST',
    `/spks/${spk.id}/steps/${firstStep}/submit`,
    `step-submit-${run}`,
    { fileIds: [] },
  );
  expect(submittedStep.status(), await submittedStep.text()).toBe(200);
  return { id: spk.id, title };
}

test.describe('TASK-319 DAG workflow flows', () => {
  test('FLW-PLN-12 REQ-SPK-018 AC-SPK-014 composes a plan in Flow/List and validates an unconnected gateway', async ({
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
    await page.getByLabel('Description').fill('Compose a DAG in Flow and List.');
    await page.getByRole('button', { name: 'Add step: Dummy step' }).click();
    await page.getByRole('button', { name: 'Add step: Dummy step' }).click();
    const steps = page.getByRole('list', { name: 'Steps' }).getByRole('listitem');
    await expect(steps).toHaveCount(2);
    await page.getByRole('button', { name: 'List', exact: true }).click();
    await expect(page.getByTestId('list-view')).toBeVisible();
    await expect(page.getByTestId('list-view')).toContainText('START STEPS');
    await page.getByRole('button', { name: 'Flow', exact: true }).click();
    await expect(page.getByTestId('flow-canvas')).toBeVisible();
    await page.getByRole('button', { name: 'Add gateway' }).click();
    const dialog = page.getByRole('dialog', { name: 'And split gateway' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Save gateway' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId('composer-violations')).toContainText(
      'A split gateway has one input and two or more outputs',
    );
  });

  test('FLW-PLN-14 REQ-SPK-022 AC-SPK-018/019 verifies the held split, decides it once and shows the recorded source', async ({
    page,
    request,
  }, testInfo) => {
    const run = `${Date.now().toString(36)}${testInfo.retry}`.toUpperCase();
    await signIn(page);
    const origin = new URL(page.url()).origin;
    const seeded = await seedDag(request, origin, run, 'held');
    await page.goto(`/spk/${seeded.id}`);
    await expect(page.getByRole('heading', { level: 1, name: seeded.title })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Workflow overview' })).toBeVisible();
    await expect(page.getByText(/Needs_Decision/).first()).toBeVisible();
    await page.getByRole('button', { name: /Decide XOR split at/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Decide split' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('radio', { name: /^yes/ }).check();
    await dialog.getByRole('button', { name: 'Confirm' }).click();
    await expect(dialog).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByText(/source Manual/).first()).toBeVisible({ timeout: 30_000 });
  });

  test('FLW-MEC-12 AC-SPK-016 a mechanic sees the open branch and the not-taken gateway branch in the read-only overview', async ({
    page,
    request,
  }, testInfo) => {
    const run = `${Date.now().toString(36)}${testInfo.retry}`.toUpperCase();
    await signIn(page, 'mechanic');
    const origin = new URL(page.url()).origin;
    const seeded = await seedDag(request, origin, run, 'auto-gateway');
    await page.goto(`/spk/${seeded.id}`);
    await expect(page.getByRole('heading', { level: 1, name: seeded.title })).toBeVisible();
    const overview = page.getByRole('region', { name: 'Workflow overview' });
    await expect(overview).toBeVisible();
    await expect(overview).toContainText('Active: a');
    await expect(overview).toContainText('Not taken: b');
    await expect(overview).toContainText('Done');
    await expect(overview.getByRole('button', { name: /Decide/ })).toHaveCount(0);
  });
});
