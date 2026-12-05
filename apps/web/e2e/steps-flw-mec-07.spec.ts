import { expect, test, type Page } from '@playwright/test';
import { signIn } from './spk-helpers';

// FLW-MEC-07 (TASK-204): start, pause and resume a step (REQ-ENG-012 to REQ-ENG-014, DEC-87,
// DEC-152). The Active SPK "Step time journey" comes from the e2e database seed: one dummy step,
// executed by the Mechanic, opened an hour before the run and unassigned.
test.describe.configure({ mode: 'serial' });

const TITLE = 'Step time journey';
const CORRECTION = 'Mechanic started on the hour';

/** Opens SPKDetail of the seeded SPK from SPKList. */
async function openSpk(page: Page): Promise<void> {
  await page.goto('/spk?tab=all');
  await page.getByLabel('Search SPK, plate, title').fill(TITLE);
  const rows = page.locator('tbody tr');
  await expect(rows).toHaveCount(1);
  await rows.first().getByRole('link', { name: 'View' }).click();
  await expect(page.getByRole('heading', { level: 1, name: TITLE })).toBeVisible();
}

test.describe('FLW-MEC-07 Start, pause and resume a step', () => {
  test('FLW-MEC-07 REQ-ENG-012 REQ-ENG-013 REQ-ENG-014 the Mechanic starts earlier, pauses, resumes and submits', async ({
    page,
  }) => {
    await signIn(page, 'mechanic');
    await openSpk(page);
    await page.getByRole('link', { name: 'Open step' }).click();
    await expect(page).toHaveURL(/\/spk\/\d+\/steps\/\d+$/);

    // 1. Open: read only, waiting since it opened, no Submit step.
    await expect(page.getByText(/^Waiting to start since \d{2}:\d{2}:\d{2}$/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start work' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Submit step' })).toHaveCount(0);

    // 2. I started earlier: 30 min ago, Forgot to press Start.
    await page.getByRole('button', { name: 'I started earlier' }).click();
    const panel = page.getByRole('dialog', { name: 'I started earlier' });
    await panel.getByLabel('Started').selectOption({ label: '30 min ago' });
    await panel.getByLabel('Why').selectOption({ label: 'Forgot to press Start' });
    await panel.getByRole('button', { name: 'Start from that time' }).click();
    await expect(panel).toHaveCount(0);
    await expect(page.getByText('In progress', { exact: true }).first()).toBeVisible();

    // 3. Pause with a reason: the form is read only and Submit is unavailable; Resume unlocks it.
    await page.getByRole('button', { name: 'Pause' }).click();
    const dialog = page.getByRole('dialog', { name: 'Why are you pausing?' });
    await dialog.getByLabel('Reason').selectOption({ label: 'Break or shift ended' });
    await dialog.getByRole('button', { name: 'Pause' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(
      page.getByText(/Paused \d{2}:\d{2}:\d{2} · Break or shift ended\. The form is read only\./),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Submit step' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Resume' }).click();
    await expect(page.getByText(/^Paused /)).toHaveCount(0);

    // 4. Submit.
    await page.getByRole('button', { name: 'Submit step' }).click();
    await expect(page).toHaveURL(/\/spk\/\d+$/);
    await page.getByRole('tab', { name: 'History' }).click();
    await expect(
      page.getByText(/^Started step 1 Dummy step from \d{2}:\d{2}:\d{2}: Forgot to press Start$/),
    ).toBeVisible();
    await expect(page.getByText('Paused step 1 Dummy step: Break or shift ended')).toBeVisible();
    await expect(page.getByText('Resumed step 1 Dummy step')).toBeVisible();
    await expect(page.getByText('Submitted step 1 Dummy step')).toBeVisible();
  });

  test('FLW-MEC-07 REQ-ENG-014 DEC-152 the System Admin corrects the start with a reason', async ({
    page,
  }) => {
    await signIn(page, 'systemAdmin');
    await openSpk(page);
    await page.getByRole('button', { name: 'Correct time' }).click();
    const dialog = page.getByRole('dialog', { name: 'Correct step time' });
    await dialog.getByLabel('Event').selectOption({ index: 0 });
    const field = dialog.getByLabel('New time');
    const current = await field.inputValue();
    // One minute earlier than recorded, still after the step opened an hour before.
    const earlier = new Date(`${current.replace(' ', 'T')}+07:00`).getTime() - 60_000;
    const wib = new Date(earlier + 7 * 3600_000).toISOString().slice(0, 19).replace('T', ' ');
    await field.fill(wib);
    await dialog.getByLabel('Reason').fill(CORRECTION);
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toHaveCount(0);
    await page.getByRole('tab', { name: 'History' }).click();
    await expect(
      page.getByText(
        new RegExp(`^Corrected the Start of step 1 Dummy step from .+: ${CORRECTION}$`),
      ),
    ).toBeVisible();
  });
});
