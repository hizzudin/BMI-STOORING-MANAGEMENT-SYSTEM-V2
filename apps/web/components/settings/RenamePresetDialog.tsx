'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '../kit/Button';

/**
 * RenamePreset (TASK-208, DEC-162 (3), DEC-163): every version gets the new name. The field
 * opens focused with its text selected; a refusal is read with the field (C-34); Enter submits.
 */
export function RenamePresetDialog({
  name,
  onRename,
  onClose,
}: {
  name: string;
  /** Resolves to the refusal sentence, or null once renamed. */
  onRename: (name: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const titleId = useId();
  const fieldId = useId();
  const errorId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const submit = async () => {
    setBusy(true);
    const refusal = await onRename(value);
    setBusy(false);
    if (refusal) setError(refusal);
  };

  return (
    <div className="overlay" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <form
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
        onKeyDown={(event) => event.key === 'Escape' && onClose()}
      >
        <h3 id={titleId}>Rename {name}</h3>
        <p className="muted">
          Every version of this preset gets the new name. SPKs keep their steps.
        </p>
        <div className="field">
          <label htmlFor={fieldId}>Name</label>
          <input
            ref={inputRef}
            id={fieldId}
            className="input"
            value={value}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            onChange={(event) => {
              setValue(event.target.value);
              setError(null);
            }}
          />
          {error && (
            <p id={errorId} className="refusal" role="alert">
              {error}
            </p>
          )}
        </div>
        <div className="bar">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy} aria-busy={busy}>
            Rename
          </Button>
        </div>
      </form>
    </div>
  );
}
