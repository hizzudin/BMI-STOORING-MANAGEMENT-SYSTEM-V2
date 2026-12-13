'use client';

import type { PartListItem } from '@bmi/shared';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';

const MAX_SHOWN = 8;

/**
 * Add item: finds one active part by SKU or name (the PartPicker panel comes with TASK-306). A
 * combobox: the arrows move, Enter picks and Escape closes.
 */
export function PartSearch({
  parts,
  onPick,
  onClose,
}: {
  parts: readonly PartListItem[];
  onPick: (part: PartListItem) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  useEffect(() => input.current?.focus(), []);

  const wanted = text.trim().toLowerCase();
  const found = parts.filter(
    (part) =>
      part.isActive &&
      (part.sku.toLowerCase().includes(wanted) || part.name.toLowerCase().includes(wanted)),
  );
  const shown = found.slice(0, MAX_SHOWN);
  const optionId = (index: number) => `${id}-${index}`;

  const onKeyDown = (event: KeyboardEvent) => {
    const picked = shown[at];
    const move = (step: number) =>
      shown.length > 0 && setAt((now) => (now + step + shown.length) % shown.length);
    if (event.key === 'ArrowDown') move(1);
    else if (event.key === 'ArrowUp') move(-1);
    else if (event.key === 'Enter' && picked) onPick(picked);
    else if (event.key === 'Escape') onClose();
    else return;
    event.preventDefault();
  };

  return (
    <div className="part-search">
      <input
        ref={input}
        className="input"
        role="combobox"
        aria-label="Find a part"
        aria-autocomplete="list"
        aria-expanded={shown.length > 0}
        aria-controls={`${id}-list`}
        aria-activedescendant={shown.length > 0 ? optionId(at) : undefined}
        placeholder="Find a part by SKU or name"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setAt(0);
        }}
        onKeyDown={onKeyDown}
      />
      <ul id={`${id}-list`} role="listbox" aria-label="Parts" className="part-options">
        {shown.map((part, index) => (
          <li
            key={part.id}
            id={optionId(index)}
            role="option"
            aria-selected={index === at}
            onClick={() => onPick(part)}
          >
            {part.name} <span className="small muted">{part.sku}</span>
          </li>
        ))}
      </ul>
      <p className="small muted" role="status">
        {found.length === 0 && 'No part matches.'}
        {found.length > MAX_SHOWN &&
          `Showing ${MAX_SHOWN} of ${found.length} parts. Type more to find the part.`}
      </p>
    </div>
  );
}
