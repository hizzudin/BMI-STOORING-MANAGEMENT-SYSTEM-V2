import { act, fireEvent } from '@testing-library/react';

/**
 * For tests, as Chromium does for 31/11: the field has no value, `badInput` is set and the text stays.
 * Without a value before, the browser sends no change: only leaving the field tells.
 */
export const typeImpossible = (control: HTMLElement) =>
  act(async () => {
    setBadInput(control, true);
    if ((control as HTMLInputElement).value) fireEvent.change(control, { target: { value: '' } });
    else fireEvent.blur(control);
  });

/** For tests: an impossible date is emptied; the value was '' and stays '', so leaving the field tells. */
export const clearImpossible = (control: HTMLElement) =>
  act(async () => {
    setBadInput(control, false);
    fireEvent.blur(control);
  });

export const setBadInput = (control: HTMLElement, badInput: boolean) =>
  Object.defineProperty(control, 'validity', { configurable: true, value: { badInput } });
