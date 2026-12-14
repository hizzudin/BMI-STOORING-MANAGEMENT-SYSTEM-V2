import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dateField, IMPOSSIBLE_DATE } from './date-field';
import { clearImpossible, setBadInput, typeImpossible } from './impossible-date';

// TASK-317: a date that does not exist is told apart from an empty field.

afterEach(cleanup);

const show = (first: string) => {
  const given = vi.fn();
  function Field() {
    const [value, setValue] = useState(first);
    return (
      <input
        type="date"
        aria-label="Day"
        {...dateField(value, (next) => {
          given(next);
          setValue(next);
        })}
      />
    );
  }
  render(<Field />);
  return { given, input: screen.getByLabelText<HTMLInputElement>('Day') };
};

describe('dateField', () => {
  it('gives a date, and an empty text for a cleared field', () => {
    const { given, input } = show('');
    fireEvent.change(input, { target: { value: '2026-11-30' } });
    fireEvent.change(input, { target: { value: '' } });
    expect(given.mock.calls).toEqual([['2026-11-30'], ['']]);
  });

  it.each(['2026-11-30', ''])(
    'names a date that does not exist, typed over "%s"',
    async (first) => {
      const { given, input } = show(first);
      await typeImpossible(input);
      expect(given.mock.calls).toEqual([[IMPOSSIBLE_DATE]]);
      expect(input.value).toBe('');
      await clearImpossible(input);
      expect(given).toHaveBeenLastCalledWith('');
    },
  );

  it('looks on Enter too, and tells nothing when nothing changed', () => {
    const { given, input } = show('');
    fireEvent.blur(input);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(given).not.toHaveBeenCalled();
    setBadInput(input, true);
    fireEvent.keyDown(input, { key: '3' });
    expect(given).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(given.mock.calls).toEqual([[IMPOSSIBLE_DATE]]);
    fireEvent.blur(input);
    expect(given.mock.calls).toEqual([[IMPOSSIBLE_DATE]]);
  });
});
