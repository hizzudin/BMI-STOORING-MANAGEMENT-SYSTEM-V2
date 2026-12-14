import { expect, type Locator } from '@playwright/test';

/**
 * 31 November with real keys: the browser keeps the text but gives the field no value. The order of day
 * and month follows the computer, so the day is found first. True when the day comes first.
 * `time` is the end of the value of a datetime-local field, such as T18:00.
 */
export const overTyped = async (field: Locator, time = '') => {
  await field.fill(`2026-11-30${time}`);
  await field.press('ArrowUp');
  const dayFirst = (await field.inputValue()) === '';
  if (!dayFirst) {
    await field.fill(`2026-11-30${time}`);
    await field.press('ArrowRight');
    await field.press('ArrowUp');
  }
  await expectImpossible(field);
  return dayFirst;
};

export const expectImpossible = async (field: Locator) =>
  expect(
    await field.evaluate((input: HTMLInputElement) => [input.value, input.validity.badInput]),
  ).toEqual(['', true]);
