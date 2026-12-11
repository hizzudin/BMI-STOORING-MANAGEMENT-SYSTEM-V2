import { expect, test, type Page } from '@playwright/test';
import { addVehicle, signIn } from '../spk-helpers';

// TASK-213 (docs/prd/flows.md §6.9, specs/tdd-user-journeys.md §2): the master journey on the
// engine's Dummy module, before any real module. One long cross-role test: the Planner creates an
// SPK with three Dummy steps and submits it, the Supervisor approves the creation, the Mechanic
// does and submits the three steps, the Planner verifies them and requests completion, the
// Supervisor approves completion, and the completed SPK document prints every cap. The real-module
// journey (PM alert, schedule, Stock, Mechanic Action, Placement) is TASK-617; the vehicle status
// recalculation (TASK-604) and the completion effects (TASK-513/604/702) are not asserted here.
test.setTimeout(300_000);

const DUMMY = 'Dummy step';
/** The card line; a different WIB day prefixes the date (NFR-14), so the date is optional. */
const WAITING =
  /^Waiting to start since (?:[0-9]{4}-[0-9]{2}-[0-9]{2} )?[0-9]{2}:[0-9]{2}:[0-9]{2}$/;

/** The SPK detail, found by id: this spec made it, so it needs no seed row. */
async function openSpk(page: Page, spkId: number, title: string): Promise<void> {
  await page.goto(`/spk/${spkId}`);
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
}

/** Opens the current open step from the SPK detail (the only card with an Open step link). */
async function openCurrentStep(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Open step' }).click();
  await expect(page).toHaveURL(/\/spk\/\d+\/steps\/\d+$/);
}

/** Start and submit the current open step (the Dummy module tracks work time). */
async function startAndSubmit(page: Page): Promise<void> {
  await expect(page.getByText(WAITING)).toBeVisible();
  await page.getByRole('button', { name: 'Start work' }).click();
  await expect(page.getByText('In progress', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Submit step' }).click();
  await expect(page).toHaveURL(/\/spk\/\d+$/);
}

/** Verifies the first submitted step from the SPK detail; the Verify page returns to the detail. */
async function verifyFirstSubmitted(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Verify', exact: true }).first().click();
  await expect(page).toHaveURL(/\/spk\/\d+\/steps\/\d+\/verify$/);
  await expect(page.getByRole('heading', { level: 1, name: `Verify ${DUMMY}` })).toBeVisible();
  await expect(page.getByText(/^Submitted by Agus E2E · \d{2}:\d{2}:\d{2}$/)).toBeVisible();
  await page.getByRole('button', { name: 'Verify', exact: true }).click();
  await expect(page).toHaveURL(/\/spk\/\d+$/);
}

test.describe('§6.9 Master journey on the dummy module', () => {
  test('§6.9 REQ-SPK-004 AC-ENG-001 AC-ENG-002 REQ-SPKD-001 three Dummy steps run from Create SPK to the completed SPK document', async ({
    browser,
    request,
  }, testInfo) => {
    const run = `${Date.now().toString(36)}${testInfo.retry}`.toUpperCase();
    const title = `Master journey ${run}`;
    const pages: Page[] = [];
    try {
      const planner = await browser.newPage();
      pages.push(planner);
      const supervisor = await browser.newPage();
      pages.push(supervisor);
      const mechanic = await browser.newPage();
      pages.push(mechanic);
      // 1. Create the SPK with three Dummy steps and submit it (T1, T2).
      await signIn(planner, 'planner');
      const vehicleId = await addVehicle(request, new URL(planner.url()).origin, run);
      await planner.goto(`/spk/new?vehicle=${vehicleId}`);
      await expect(planner.getByRole('heading', { level: 1 })).toHaveText('Create SPK');
      await planner.getByLabel('Title').fill(title);
      await planner.getByLabel('Category').selectOption('PM');
      await planner.getByLabel('Urgency').selectOption('Normal');
      await planner
        .getByLabel('Description')
        .fill('PM 20.000 km service on the engine dummy module.');
      for (let index = 0; index < 3; index += 1) {
        await planner.getByRole('button', { name: `Add step: ${DUMMY}` }).click();
      }
      const steps = planner.getByRole('list', { name: 'Steps' }).getByRole('listitem');
      await expect(steps).toHaveCount(3);
      await planner.getByRole('button', { name: 'Save draft' }).click();
      await expect(planner.getByText('Saved.')).toBeVisible();
      const crumb = planner.getByText(/Surat Perintah Kerja \/ SPK-\d{10,}/);
      await expect(crumb).toBeVisible();
      const spkNumber = ((await crumb.textContent()) ?? '').split(' / ')[1] ?? '';
      expect(spkNumber).toMatch(/^SPK-\d{10,}$/);
      const spkId = Number(planner.url().match(/\/spk\/(\d+)\//)?.[1]);
      expect(spkId).toBeGreaterThan(0);
      await planner.getByRole('button', { name: 'Submit for approval' }).click();
      await expect(planner.getByText('Pending approval', { exact: true })).toBeVisible();

      // 2. The Supervisor approves the creation (T3): Active, step 1 Open, steps 2-3 Locked.
      await signIn(supervisor, 'supervisor');
      await supervisor.goto('/approvals');
      await supervisor.getByRole('button', { name: 'Creation' }).click();
      await supervisor.getByLabel('Search SPK, plate').fill(title);
      const creationRow = supervisor.getByRole('row', { name: new RegExp(title) });
      await expect(creationRow).toHaveCount(1);
      await creationRow.getByRole('link', { name: 'Open review' }).click();
      await expect(supervisor).toHaveURL(/\/approvals\/spk\/\d+$/);
      await expect(supervisor.getByRole('heading', { level: 1 })).toHaveText('Creation review');
      await supervisor.getByRole('button', { name: 'Approve', exact: true }).click();
      await expect(supervisor.getByText('Approved by Supervisor: Budi E2E')).toBeVisible();
      await expect(supervisor.getByText('Decided')).toBeVisible();
      await openSpk(planner, spkId, title);
      await expect(planner.getByText('Active', { exact: true }).first()).toBeVisible();
      await expect(
        planner.getByText('Opens when step 1 Dummy step is submitted', { exact: true }),
      ).toBeVisible();
      await expect(
        planner.getByText('Opens when step 2 Dummy step is submitted', { exact: true }),
      ).toBeVisible();

      // 3. The Mechanic starts and submits step 1 (T7), opening step 2.
      await signIn(mechanic, 'mechanic');
      await openSpk(mechanic, spkId, title);
      await openCurrentStep(mechanic);
      await startAndSubmit(mechanic);
      await expect(mechanic.getByText(WAITING)).toBeVisible();
      await expect(
        mechanic.getByText('Opens when step 2 Dummy step is submitted', { exact: true }),
      ).toBeVisible();

      // 4. The Planner verifies step 1 while step 2 stays Open (verification is parallel).
      await openSpk(planner, spkId, title);
      await verifyFirstSubmitted(planner);
      await expect(planner.getByText(/^Verified by Planner E2E/)).toBeVisible();
      await expect(planner.getByText(WAITING)).toBeVisible();

      // 5. The Mechanic does steps 2 and 3; the last submit moves the SPK to Pending verification (T11).
      await openSpk(mechanic, spkId, title);
      await openCurrentStep(mechanic);
      await startAndSubmit(mechanic);
      await openCurrentStep(mechanic);
      await startAndSubmit(mechanic);
      await expect(mechanic.getByText('Pending verification', { exact: true })).toBeVisible();

      // 6. The Planner verifies steps 2 and 3 and requests completion (AC-ENG-002).
      await openSpk(planner, spkId, title);
      await verifyFirstSubmitted(planner);
      await verifyFirstSubmitted(planner);
      await expect(planner.getByText('Verified', { exact: true })).toHaveCount(3);
      const completion = planner.getByRole('region', { name: 'Completion' });
      await completion.getByRole('button', { name: 'Request completion approval' }).click();
      await expect(completion.getByText(/^Completion requested by .*Planner E2E/)).toBeVisible();
      await expect(planner.getByRole('button', { name: 'Approve completion' })).toHaveCount(0);

      // 7. The Supervisor approves completion (T13): Completed.
      await supervisor.goto('/approvals');
      await supervisor.getByRole('button', { name: 'Completion' }).click();
      await supervisor.getByLabel('Search SPK, plate').fill(title);
      const completionRow = supervisor.getByRole('row', { name: new RegExp(title) });
      await expect(completionRow).toHaveCount(1);
      await completionRow.getByRole('link', { name: 'Open review' }).click();
      await expect(supervisor).toHaveURL(/\/approvals\/spk\/\d+\/completion$/);
      await expect(supervisor.getByRole('heading', { level: 1 })).toHaveText('Completion review');
      await supervisor.getByRole('button', { name: 'Approve completion' }).click();
      await expect(supervisor.getByText('Decided')).toBeVisible();
      await expect(supervisor.getByText(/^Completed · /)).toBeVisible();

      // 8. The completed SPK document prints every cap and the checksum (T13, REQ-SPKD-*).
      await openSpk(planner, spkId, title);
      await expect(planner.getByText('Completed', { exact: true }).first()).toBeVisible();
      await planner.getByRole('link', { name: 'SPK document' }).click();
      await expect(planner).toHaveURL(/\/spk\/\d+\/document$/);
      await expect(planner.getByRole('heading', { level: 1, name: 'SPK document' })).toBeVisible();
      const frame = planner.frameLocator('iframe[title="SPK document"]');
      await expect(frame.locator('body')).toContainText('SURAT PERINTAH KERJA');
      await expect(frame.locator('body')).toContainText('FINAL — COMPLETED ON');
      await expect(frame.locator('body')).not.toContainText('NOT FINAL');
      await expect(frame.locator('body')).toContainText(spkNumber);
      await expect(frame.locator('body')).toContainText(`B ${run}`);
      await expect(frame.locator('body')).toContainText('Created by Planner E2E');
      // DEC-173/DEC-174: the creation approver lives in the bottom APPROVAL cap, not the summary.
      await expect(frame.locator('body')).toContainText('STEP ASSIGNMENT');
      await expect(frame.locator('body')).toContainText('Template v2');
      await expect(frame.locator('body')).not.toContainText('EXECUTION TIME');
      await expect(frame.locator('body')).not.toContainText(
        'CREATION APPROVAL (ABOVE THE STEP ROWS)',
      );
      const creationCap = frame.locator('.spk-cap').filter({ hasText: `Creation · ${spkNumber}` });
      await expect(creationCap).toContainText('APPROVED');
      await expect(creationCap).toContainText('Budi E2E');
      await expect(creationCap).toContainText('Supervisor · NIP SPV002');
      await expect(frame.locator('body')).toContainText('Agus E2E');
      await expect(frame.locator('body')).toContainText('Mechanic · NIP MCH003');
      await expect(frame.locator('body')).toContainText('Planner E2E');
      await expect(frame.locator('body')).toContainText('Planner · NIP PLN001');
      // I1: the completion approver cap itself, not the creation summary line above it.
      await expect(frame.locator('body')).toContainText('APPROVAL');
      const completionCap = frame
        .locator('.spk-cap')
        .filter({ hasText: `Completion · ${spkNumber}` });
      await expect(completionCap).toContainText('APPROVED');
      await expect(completionCap).toContainText('Budi E2E');
      await expect(completionCap).toContainText('Supervisor · NIP SPV002');
      await expect(planner.getByTestId('spk-document-meta')).toContainText('Completed');
      await expect(planner.getByTestId('spk-document-meta')).toContainText(
        /Checksum [0-9A-F]{8}\b/,
      );
      const plannerMeta = (await planner.getByTestId('spk-document-meta').textContent()) ?? '';
      const checksum = plannerMeta.match(/Checksum ([0-9A-F]{8})\b/)?.[1] ?? '';
      expect(checksum).toMatch(/^[0-9A-F]{8}$/);

      // 9. The completed SPK is read only: no execute action for the Planner or the Mechanic.
      await openSpk(planner, spkId, title);
      await expect(planner.getByRole('link', { name: 'Open step' })).toHaveCount(0);
      await openSpk(mechanic, spkId, title);
      await expect(mechanic.getByRole('link', { name: 'Open step' })).toHaveCount(0);
      await expect(mechanic.getByRole('link', { name: 'Verify', exact: true })).toHaveCount(0);
      await expect(
        mechanic.getByRole('button', { name: 'Request completion approval' }),
      ).toHaveCount(0);
      await mechanic.getByRole('link', { name: 'View step' }).first().click();
      await expect(mechanic).toHaveURL(/\/spk\/\d+\/steps\/\d+$/);
      await expect(mechanic.getByRole('button', { name: 'Start work' })).toHaveCount(0);
      await expect(mechanic.getByRole('button', { name: 'Submit step' })).toHaveCount(0);
      await expect(mechanic.getByRole('button', { name: 'Pause' })).toHaveCount(0);
      await expect(mechanic.getByRole('button', { name: 'Resume' })).toHaveCount(0);
      await expect(mechanic.getByRole('link', { name: 'Return' })).toHaveCount(0);

      // 10. The Supervisor opens the same final document from the completion review.
      await supervisor.goto(`/approvals/spk/${spkId}/completion`);
      await expect(
        supervisor.getByRole('heading', { level: 1, name: 'Completion review' }),
      ).toBeVisible();
      await supervisor.getByRole('link', { name: 'Open SPK document' }).click();
      await expect(supervisor).toHaveURL(new RegExp(`/spk/${spkId}/document$`));
      const supervisorFrame = supervisor.frameLocator('iframe[title="SPK document"]');
      await expect(supervisorFrame.locator('body')).toContainText('FINAL — COMPLETED ON');
      // I2: the same final document, not merely any Completed SPK.
      await expect(supervisorFrame.locator('body')).toContainText(spkNumber);
      await expect(supervisorFrame.locator('body')).toContainText(`Checksum ${checksum}`);
      await expect(supervisor.getByTestId('spk-document-meta')).toContainText(
        `Checksum ${checksum}`,
      );
    } finally {
      await Promise.all(pages.map((page) => page.close()));
    }
  });
});
