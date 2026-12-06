'use client';

import {
  SpkPresetRequestSchema,
  nextPresetVersion,
  type ComposerStep,
  type SpkCategory,
  type SpkPreset,
} from '@bmi/shared';
import { useEffect, useRef, useState } from 'react';
import type { SpkPresetsApi } from '../../lib/spk-presets-api';
import { Button } from '../kit/Button';
import { Icon } from '../kit/Icon';
import { Field, Panel, Refusal } from '../kit/SidePanel';

const newKey = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

/**
 * SavePreset (TASK-208, REQ-REG-003, DEC-162 (6), DEC-163): the steps, category and workshop flag
 * on the form become a new preset, or a new version of the preset with this name. It has its own
 * Idempotency-Key, apart from Save draft and Submit, and leaves the form's unsaved state alone
 * (DEC-162 (8)).
 */
export function SavePresetPanel({
  api,
  presets,
  initialName,
  category,
  requiresDowntime,
  steps,
  onSaved,
  onClose,
}: {
  api: SpkPresetsApi;
  presets: readonly SpkPreset[];
  initialName: string;
  category: SpkCategory | '';
  requiresDowntime: boolean;
  steps: readonly ComposerStep[];
  onSaved: (preset: SpkPreset) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(initialName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedVersion, setSavedVersion] = useState<number | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  // NFR-01: a retry of the same save sends the same key.
  const attempt = useRef<{ what: string; key: string } | null>(null);
  useEffect(() => nameRef.current?.focus(), []);

  // DEC-163: a hint only; the server's answer is what the panel reports after saving.
  const version = name.trim() === '' ? 1 : nextPresetVersion(presets, name);

  const save = async () => {
    setSavedVersion(null);
    const parsed = SpkPresetRequestSchema.safeParse({
      name,
      category: category === '' ? undefined : category,
      requiresDowntime,
      steps,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the form.');
      return;
    }
    const what = JSON.stringify(parsed.data);
    if (attempt.current?.what !== what) attempt.current = { what, key: newKey() };
    setBusy(true);
    const outcome = await api.save(parsed.data, attempt.current.key);
    setBusy(false);
    if (!outcome.ok) {
      setError(outcome.message);
      return;
    }
    attempt.current = null;
    setError(null);
    setSavedVersion(outcome.data.preset.version);
    onSaved(outcome.data.preset);
  };

  return (
    <Panel label="Save as preset" onClose={onClose} onSubmit={() => void save()}>
      <h2 className="panel-heading">Save as preset</h2>
      <Field label="Preset name">
        {(id) => (
          <input
            ref={nameRef}
            id={id}
            className="input"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setError(null);
              setSavedVersion(null);
            }}
          />
        )}
      </Field>
      {version > 1 && (
        <div className="note">
          <Icon name="clock" size={18} />
          <div>
            A preset with this name exists: saving makes version {version}. SPKs keep the version
            they used.
          </div>
        </div>
      )}
      <Refusal message={error} />
      <p className="small muted" role="status">
        {savedVersion === null ? '' : `Saved as version ${savedVersion}.`}
      </p>
      <div className="bar">
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={busy} aria-busy={busy}>
          Save preset
        </Button>
      </div>
    </Panel>
  );
}
