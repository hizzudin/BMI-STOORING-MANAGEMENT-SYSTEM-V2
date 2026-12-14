'use client';

import { useId, type InputHTMLAttributes, type ReactNode } from 'react';
import { dateField } from '../kit/date-field';
import { Field } from '../kit/SidePanel';

/** What ties a control to the sentence that refuses it. */
interface Refused {
  'aria-invalid': true | undefined;
  'aria-describedby': string | undefined;
}

const refusedBy = (problem: string | undefined, problemId: string): Refused => ({
  'aria-invalid': problem ? true : undefined,
  'aria-describedby': problem ? problemId : undefined,
});

function Problem({ id, children }: { id: string; children: string | undefined }) {
  return children ? (
    <span id={id} className="field-problem">
      {children}
    </span>
  ) : null;
}

/** A labelled field that shows its own sentence when it is refused. */
export function CheckedField({
  label,
  problem,
  children,
}: {
  label: string;
  problem: string | undefined;
  children: (field: Refused & { id: string }) => ReactNode;
}) {
  const problemId = useId();
  return (
    <Field label={label}>
      {(id) => (
        <>
          {children({ id, ...refusedBy(problem, problemId) })}
          <Problem id={problemId}>{problem}</Problem>
        </>
      )}
    </Field>
  );
}

/** An input in a table cell, named for who cannot see the column, with its sentence below it. */
export function CellInput({
  label,
  problem,
  value,
  onValue,
  ...input
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> & {
  label: string;
  problem?: string;
  value: string;
  onValue: (value: string) => void;
}) {
  const problemId = useId();
  return (
    <>
      <input
        {...input}
        className="input"
        aria-label={label}
        {...refusedBy(problem, problemId)}
        {...(input.type === 'date'
          ? dateField(value, onValue)
          : { value, onChange: (event) => onValue(event.target.value) })}
      />
      <Problem id={problemId}>{problem}</Problem>
    </>
  );
}
