import { expect, test, type Page } from '@playwright/test';
import { openSeededSpk, signIn } from './spk-helpers';

// FLW-PLN-09 (TASK-206): assign, reassign and release a step (REQ-ENG-011, AC-ENG-006, DEC-156).
// The Active SPK "Assign me" comes from the e2e database seed: one dummy step, executed by the
// Mechanic, Open and unassigned.
test.describe.configure({ mode: 'serial' });

const TITLE = 'Assign me';
const REASON = 'Agus moved to the night shift';
const RELEASE = 'Waiting for the clutch kit';

/** The SPKDetail card of step 1 (the Steps panel lists one card per step). */
const stepCard = (page: Page) => page.locator('.stepcard').filter({ hasText: 'Dummy step' });

async function openStep(page: Page): Promise<void> {
  await openSeededSpk(page, TITLE);
  await stepCard(page)
    .getByRole('link', { name: /Open step|View step/ })
    .click();
  await expect(page).toHaveURL(/\/spk\/\d+\/steps\/\d+$/);
}

test.describe('FLW-PLN-09 Assign a step', () => {
  test('FLW-PLN-09 AC-ENG-006 Agus claims the step by starting it; Dedi sees it read only', async ({
    browser,
  }) => {
    const agus = await browser.newPage();
    await signIn(agus, 'mechanic');
    await openStep(agus);
    await agus.getByRole('button', { name: 'Start work' }).click();
    await expect(agus.getByText('In progress', { exact: true }).first()).toBeVisible();
    await agus.close();

    const dedi = await browser.newPage();
    await signIn(dedi, 'secondMechanic');
    await openStep(dedi);
    await expect(dedi.getByText('Assigned to Mechanic Agus E2E. Read only.')).toBeVisible();
    await expect(dedi.getByRole('button', { name: 'Start work' })).toHaveCount(0);
    await dedi.close();
  });

  test('FLW-PLN-09 AC-ENG-006 the Planner reassigns the step to Dedi with a reason', async ({
    page,
  }) => {
    await signIn(page, 'planner');
    await openSeededSpk(page, TITLE);
    await stepCard(page).getByRole('button', { name: 'Reassign' }).click();
    const dialog = page.getByRole('dialog', { name: /^Reassign step 1 / });
    await expect(dialog.getByRole('button', { name: 'Assign' })).toBeDisabled();
    await dialog.getByLabel('Assign to').selectOption({ label: 'Mechanic Dedi E2E' });
    await dialog.getByLabel(/^Reason/).fill(REASON);
    await dialog.getByRole('button', { name: 'Assign' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(stepCard(page).getByText(/Dedi E2E/)).toBeVisible();
  });

  test('FLW-PLN-09 DEC-156 Dedi pauses and releases the step with a reason', async ({ page }) => {
    await signIn(page, 'secondMechanic');
    await openStep(page);
    await page.getByRole('button', { name: 'Pause' }).click();
    const pause = page.getByRole('dialog', { name: 'Why are you pausing?' });
    await pause.getByLabel('Reason').selectOption({ label: 'Break or shift ended' });
    await pause.getByRole('button', { name: 'Pause' }).click();
    await expect(pause).toHaveCount(0);

    await page.getByRole('button', { name: 'Release step' }).click();
    const dialog = page.getByRole('dialog', { name: 'Release this step?' });
    await dialog.getByRole('button', { name: 'Release step' }).click();
    await expect(dialog.getByText('Write a reason to release the step.')).toBeVisible();
    await dialog.getByLabel('Reason').fill(RELEASE);
    await dialog.getByRole('button', { name: 'Release step' }).click();
    await expect(page).toHaveURL(/\/spk\/\d+$/);
  });

  test('FLW-PLN-09 DEC-156 the Planner sees the step unassigned and the release notice', async ({
    page,
  }) => {
    await signIn(page, 'planner');
    await openSeededSpk(page, TITLE);
    await expect(
      stepCard(page).getByRole('button', { name: 'Assign', exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: /^Notifications/ }).click();
    const panel = page.getByRole('dialog', { name: 'Notifications' });
    await expect(
      panel.getByRole('button', { name: /step 1 Dummy step was released/ }),
    ).toBeVisible();
  });
});
