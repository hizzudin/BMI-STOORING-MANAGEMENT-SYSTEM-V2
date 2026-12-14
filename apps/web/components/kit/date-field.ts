import type { InputHTMLAttributes } from 'react';

/**
 * A date that does not exist (31/11) or is not complete: the browser shows what was typed but gives the
 * field no value. It must not pass as an empty field, so it is kept as a text that every check refuses.
 */
export const IMPOSSIBLE_DATE = 'impossible';

/** The value and the events of a date or datetime-local input: a date, '' or IMPOSSIBLE_DATE. */
export function dateField(
  value: string,
  onValue: (value: string) => void,
): Pick<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'onBlur' | 'onKeyDown'> {
  const read = (input: HTMLInputElement) => {
    const next = input.value || (input.validity.badInput ? IMPOSSIBLE_DATE : '');
    if (next !== value) onValue(next);
  };
  return {
    value: value === IMPOSSIBLE_DATE ? '' : value,
    onChange: (event) => read(event.target),
    // An impossible date in a field that had none sends no change: look when it is left or entered.
    onBlur: (event) => read(event.target),
    onKeyDown: (event) => {
      if (event.key === 'Enter') read(event.currentTarget);
    },
  };
}
