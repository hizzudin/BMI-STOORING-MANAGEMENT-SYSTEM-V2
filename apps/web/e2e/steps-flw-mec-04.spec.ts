import { expect, test } from '@playwright/test';
import { openSeededSpk, signIn } from './spk-helpers';

// FLW-MEC-04 (TASK-205): a step returned with a note and submitted again (REQ-ENG-005, REQ-ENG-015,
// AC-ENG-005). The In_Progress SPK "Return me" comes from the e2e database seed: dummy step 1
// submitted by the Mechanic Agus E2E with one Ready repair photo, step 2 Open.
test.describe.configure({ mode: 'serial' });

const TITLE = 'Return me';
const NOTE = 'Add a photo of the new pads fitted';

test.describe('FLW-MEC-04 Return a step and submit it again', () => {
  test('FLW-MEC-04 AC-ENG-005 the Planner cannot return without a note, then returns with one', async ({
    page,
  }) => {
    await signIn(page, 'planner');
    await openSeededSpk(page, TITLE);
    await page.getByRole('link', { name: 'Return', exact: true }).click();
    await expect(page).toHaveURL(/\/spk\/\d+\/steps\/\d+\/verify\?focus=note$/);
    const note = page.getByLabel('Note (required to return)');
    await expect(note).toBeFocused();

    await page.getByRole('button', { name: 'Return to executor' }).click();
    await expect(page.getByText('Write a note to return the step.')).toBeVisible();
    await expect(page).toHaveURL(/\/verify\?focus=note$/);

    await note.fill(NOTE);
    await page.getByRole('button', { name: 'Return to executor' }).click();
    await expect(page).toHaveURL(/\/spk\/\d+$/);
    await expect(page.locator('span.pill', { hasText: 'Returned' })).toBeVisible();
    await expect(
      page.getByText(/^Returned · waiting to start since \d{2}:\d{2}:\d{2}$/),
    ).toBeVisible();
    await page.getByRole('tab', { name: 'History' }).click();
    await expect(page.getByText(`Returned step 1 Dummy step: ${NOTE}`)).toBeVisible();
  });

  test('FLW-MEC-04 REQ-ENG-015 the Mechanic opens the notice, starts again and submits again', async ({
    page,
  }) => {
    await signIn(page, 'mechanic');
    await page.getByRole('button', { name: /^Notifications/ }).click();
    const panel = page.getByRole('dialog', { name: 'Notifications' });
    await panel
      .getByRole('button', { name: /step 1 was returned/ })
      .first()
      .click();
    await expect(page).toHaveURL(/\/spk\/\d+\/steps\/\d+$/);

    await expect(
      page.getByText(
        new RegExp(
          `^Returned by Planner E2E · \\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}:\\d{2}: ${NOTE}$`,
        ),
      ),
    ).toBeVisible();
    // REQ-ENG-015: the new attempt needs Start again.
    await page.getByRole('button', { name: 'Start work' }).click();
    await page.getByRole('button', { name: 'Submit step again' }).click();
    await expect(page).toHaveURL(/\/spk\/\d+$/);
    await expect(page.getByText(/^Submitted by .+ \d{2}:\d{2}:\d{2}$/)).toBeVisible();
  });
});
