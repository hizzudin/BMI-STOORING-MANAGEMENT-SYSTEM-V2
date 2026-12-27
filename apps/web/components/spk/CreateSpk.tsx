'use client';

import {
  SPK_CATEGORIES,
  SPK_PRIORITIES,
  SpkRequestSchema,
  canSubmit as checksPass,
  composerChecks,
  startFromPreset,
  type ConditionExpr,
  type JunctionKind,
  type JunctionMode,
  type NextUnlock,
  type Spk,
  type SpkCategory,
  type SpkDetailApproval,
  type SpkFormOptionsResponse,
  type SpkPreset,
  type SpkPresetListResponse,
  type SpkPriority,
} from '@bmi/shared';
import { useEffect, useRef, useState } from 'react';
import type { SpkPresetsApi } from '../../lib/spk-presets-api';
import type { SpksApi } from '../../lib/spks-api';
import { Button } from '../kit/Button';
import { Icon } from '../kit/Icon';
import { Field, Refusal } from '../kit/SidePanel';
import { StatusPill } from '../kit/StatusPill';
import { useLeaveGuard } from '../kit/useLeaveGuard';
import { PageHead } from '../shell/AppShell';
import { CancelSpkDialog } from './CancelSpkDialog';
import { ChecksPanel } from './ChecksPanel';
import { PRIORITY_TONES, STATUS_TONES, statusText } from './spk-format';
import { SavePresetPanel } from './SavePresetPanel';
import { latestRejection, RejectionNote } from './SpkRejected';
import { StartFromPresetDialog } from './StartFromPresetDialog';
import {
  emptyPlan,
  isLinearPlan,
  linearPlan,
  normalize,
  type ComposerPlanDraft,
  type ComposerStepDraft,
} from './composer/model';
import { WorkflowComposer } from './composer/WorkflowComposer';

/** REQ-REG-005, DEC-149: the sentence of a preset no longer offered (409). */
const PRESET_NOT_OFFERED = 'This preset is no longer offered.';
const PRESET_STALE =
  'This preset has a newer version or does not exist: open it again from SPK presets.';

/** "2 steps from Brake job v2; step 3 Part Purchase left out" (the composer's live region). */
const startedText = (
  preset: SpkPreset,
  count: number,
  leftOut: { stepNo: number; name: string }[],
) =>
  `${count} ${count === 1 ? 'step' : 'steps'} from ${preset.name} v${preset.version}` +
  (leftOut.length
    ? `; ${leftOut.map((step) => `step ${step.stepNo} ${step.name}`).join(', ')} left out`
    : '');

const newKey = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

interface Draft {
  vehicleId: string;
  title: string;
  category: SpkCategory | '';
  priority: SpkPriority;
  requiresDowntime: boolean;
  description: string;
}

const blank = (vehicleId: number | null): Draft => ({
  vehicleId: vehicleId === null ? '' : String(vehicleId),
  title: '',
  category: '',
  priority: 'Normal',
  requiresDowntime: true,
  description: '',
});

const draftOf = (spk: Spk): Draft => ({
  vehicleId: String(spk.vehicle.id),
  title: spk.title,
  category: spk.category,
  priority: spk.priority,
  requiresDowntime: spk.requiresDowntime,
  description: spk.description,
});

/** The saved plan as the composer edits it; old fixtures without a graph stay a linear chain. */
const planOf = (spk: Spk): ComposerPlanDraft => {
  const drafts: ComposerStepDraft[] = spk.steps.map((step, index) => ({
    key: step.key ?? `Step:saved-${index + 1}`,
    module: step.module,
    executorRoles: step.executorRoles as ComposerStepDraft['executorRoles'],
    verifierRole: step.verifierRole as ComposerStepDraft['verifierRole'],
    isOptional: step.isOptional,
    options: step.options,
    details: step.details,
    title: step.title ?? null,
    instructions: step.instructions ?? null,
    nextUnlock: (step.nextUnlock as NextUnlock | undefined) ?? 'On_Submit',
    joinMode: (step.joinMode as JunctionMode | undefined) ?? 'AND',
    splitMode: (step.splitMode as JunctionMode | undefined) ?? 'AND',
    splitDeciderRole:
      (step.splitDeciderRole as ComposerStepDraft['splitDeciderRole'] | undefined) ?? null,
    splitDefaultBranchKey: step.splitDefaultBranchKey ?? null,
    assignedTo: step.assignedTo ?? null,
  }));
  if (!spk.workflow) {
    return normalize({
      steps: drafts,
      gateways: [],
      edges: drafts.slice(1).map((step, index) => ({
        key: `edge:saved-${index + 1}`,
        from: drafts[index]?.key ?? '',
        to: step.key,
        branchKey: null,
        condition: null,
        isDefault: false,
      })),
    });
  }
  return normalize({
    steps: drafts,
    gateways: spk.workflow.gateways.map((gateway) => ({
      key: gateway.key,
      kind: gateway.kind as JunctionKind,
      splitDeciderRole: gateway.splitDeciderRole,
      splitDefaultBranchKey: gateway.splitDefaultBranchKey,
    })),
    edges: spk.workflow.edges.map((edge) => ({
      key: `edge:saved-${edge.id}`,
      from: edge.fromKey,
      to: edge.toKey,
      branchKey: edge.branchKey,
      condition: (edge.condition as ConditionExpr | null) ?? null,
      isDefault: edge.isDefault,
    })),
  });
};

/** `from: 'presets'`: opened from SPK presets, where Cancel returns (C-12, DEC-163). */
type From = { from?: 'presets' };
type Mode =
  /** `presetId`: Edit steps in Create SPK opened this preset (DEC-163). */
  | ({ kind: 'new'; vehicleId: number | null; presetId?: number } & From)
  /** `saved`: the draft was just made by Save draft on /spk/new (C-15 shows Saved.). */
  | ({ kind: 'edit'; id: number; saved?: boolean } & From);

/**
 * REQ-SPK-001, REQ-SPK-002, REQ-SPK-013, REQ-SPK-015, T1, T2, T5: CreateSPK. TASK-207
 * (REQ-SPK-017, REQ-REG-001, REQ-REG-004): the Steps, the module palette and the live Checks;
 * Submit stays off while a check is an error. TASK-208 (REQ-ENG-004, DEC-162, DEC-163): Start from
 * preset and Save as preset in the Steps card header, from the preset list's allowedActions.
 */
export function CreateSpk({
  api,
  presets,
  mode,
  navigate,
}: {
  api: SpksApi;
  /** The SPK presets; without it the page shows no preset control. */
  presets?: SpkPresetsApi;
  mode: Mode;
  navigate: (path: string) => void;
}) {
  const [options, setOptions] = useState<SpkFormOptionsResponse | null>(null);
  const [spk, setSpk] = useState<Spk | null>(null);
  const [draft, setDraft] = useState<Draft>(blank(mode.kind === 'new' ? mode.vehicleId : null));
  const [plan, setPlan] = useState<ComposerPlanDraft>(emptyPlan());
  const steps = plan.steps;
  // NFR-01: one key per request; a retry of the same request sends the same key.
  const attempt = useRef<{ what: string; key: string } | null>(null);
  const keyFor = (what: string) => {
    if (attempt.current?.what !== what) attempt.current = { what, key: newKey() };
    return attempt.current.key;
  };
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(mode.kind === 'edit' && mode.saved === true);
  const [busy, setBusy] = useState(false);
  const [rejection, setRejection] = useState<SpkDetailApproval | null>(null);
  const [cancelling, setCancelling] = useState(false);
  // TASK-208: the preset list, the preset the steps were copied from, and the dialogs.
  const [presetList, setPresetList] = useState<SpkPresetListResponse | null>(null);
  const [presetId, setPresetId] = useState<number | null>(null);
  const [presetName, setPresetName] = useState('');
  const [starting, setStarting] = useState(false);
  const [savingPreset, setSavingPreset] = useState(false);
  const [presetMessage, setPresetMessage] = useState('');
  // A replaced list is a new composer, so it does not announce the copied steps as added.
  const [composerRun, setComposerRun] = useState(0);
  const focusSteps = useRef(false);
  // C-14: a closed preset dialog gives focus back to the button that opened it.
  const startRef = useRef<HTMLButtonElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const guard = useLeaveGuard();
  const { setDirty, leave } = guard;
  const editId = mode.kind === 'edit' ? mode.id : null;
  const openPreset = mode.kind === 'new' ? (mode.presetId ?? null) : null;
  const fromPresets = mode.from === 'presets';
  const backTo = fromPresets ? '/settings/spk-presets' : '/spk';

  /** DEC-162 (5): the preset's offered steps replace the form's; title and category fill empty. */
  const applyPreset = (preset: SpkPreset, modules: SpkFormOptionsResponse['modules']) => {
    const { steps: copied, leftOut } = startFromPreset(preset, modules);
    setPlan(linearPlan(copied));
    setDraft((current) => ({
      ...current,
      title: current.title.trim() === '' ? preset.name : current.title,
      category: current.category === '' ? preset.category : current.category,
      requiresDowntime: preset.requiresDowntime,
    }));
    // REQ-REG-005: an inactive preset (Edit steps on it) copies its steps but is not referenced.
    setPresetId(preset.status === 'Active' ? preset.id : null);
    setComposerRun((run) => run + 1);
    setDirty(true);
    setSaved(false);
    setPresetMessage(startedText(preset, copied.length, leftOut));
    focusSteps.current = true;
  };

  useEffect(() => {
    if (!focusSteps.current) return;
    focusSteps.current = false;
    document.getElementById('steps-title')?.focus();
  });

  useEffect(() => {
    void (async () => {
      const list = await api.options();
      if (!list.ok) return setLoadError(list.message);
      setOptions(list.data);
      // TASK-208: an actor who may not read the presets sees no preset control.
      const named = presets ? await presets.list() : null;
      if (named?.ok) setPresetList(named.data);
      if (openPreset !== null) {
        const preset = named?.ok ? named.data.presets.find((p) => p.id === openPreset) : undefined;
        if (!preset) setError(PRESET_STALE);
        else {
          applyPreset(preset, list.data.modules);
          setPresetName(preset.name);
        }
      }
      if (editId === null) return undefined;
      const one = await api.get(editId);
      if (!one.ok) return setLoadError(one.message);
      setSpk(one.data.spk);
      setDraft(draftOf(one.data.spk));
      setPlan(planOf(one.data.spk));
      setPresetId(one.data.spk.presetId);
      // DEC-129: a Rejected SPK shows the latest rejection note above the form.
      if (one.data.spk.status === 'Rejected') {
        const detail = await api.getDetail(editId);
        if (detail.ok) setRejection(latestRejection(detail.data.detail.approvals) ?? null);
      }
      return undefined;
    })();
    // applyPreset only sets state; the load runs once per page.
  }, [api, presets, editId, openPreset]);

  const head = (
    <PageHead
      crumb={`Surat Perintah Kerja / ${spk ? spk.spkNumber : 'New'}`}
      title="Create SPK"
      status={
        spk && (
          <>
            <StatusPill tone={STATUS_TONES[spk.status]}>{statusText(spk.status)}</StatusPill>
            <StatusPill tone={PRIORITY_TONES[spk.priority]}>{spk.priority}</StatusPill>
          </>
        )
      }
    />
  );

  if (loadError) {
    return (
      <>
        {head}
        <Refusal message={loadError} />
      </>
    );
  }
  if (!options || (editId !== null && !spk)) return head;

  const editable = spk === null || spk.allowedActions.includes('edit');
  const canSubmit = spk === null || spk.allowedActions.includes('submit');
  // REQ-SPK-013: an Inactive vehicle is never offered; a saved SPK keeps showing its own vehicle.
  const vehicles = [
    ...options.vehicles,
    ...(spk && !options.vehicles.some((v) => v.id === spk.vehicle.id)
      ? [{ ...spk.vehicle, status: 'Inactive' as const }]
      : []),
  ];

  // REQ-REG-004: the vehicle check reads the offered vehicles; the server checks it again.
  const checks = composerChecks({
    vehicleInactive:
      draft.vehicleId !== '' && !options.vehicles.some((v) => String(v.id) === draft.vehicleId),
    steps,
    modules: options.modules,
  });

  const changed = () => {
    setDirty(true);
    setError(null);
    setSaved(false);
  };
  const edit = (change: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...change }));
    changed();
  };
  const changePlan = (next: ComposerPlanDraft) => {
    setPlan(next);
    changed();
  };
  const explicitGraph = !isLinearPlan(plan);
  const requestSteps = explicitGraph
    ? steps
    : steps.map((step) => ({
        module: step.module,
        executorRoles: step.executorRoles,
        verifierRole: step.verifierRole,
        isOptional: step.isOptional,
        options: step.options,
        details: step.details,
        ...(step.title ? { title: step.title } : {}),
        ...(step.instructions ? { instructions: step.instructions } : {}),
        ...(step.nextUnlock !== 'On_Submit' ? { nextUnlock: step.nextUnlock } : {}),
        ...(step.assignedTo != null ? { assignedTo: step.assignedTo } : {}),
      }));

  const request = () =>
    SpkRequestSchema.safeParse({
      vehicleId: draft.vehicleId === '' ? undefined : Number(draft.vehicleId),
      title: draft.title,
      category: draft.category === '' ? undefined : draft.category,
      priority: draft.priority,
      requiresDowntime: draft.requiresDowntime,
      description: draft.description,
      steps: requestSteps,
      ...(explicitGraph
        ? {
            gateways: plan.gateways,
            edges: plan.edges.map(({ key: _key, ...edge }) => edge),
          }
        : {}),
      presetId,
    });

  /** The SPK as the server answered it is what the form shows again. */
  const show = (saved: Spk) => {
    setSpk(saved);
    setDraft(draftOf(saved));
    setPlan(planOf(saved));
    setPresetId(saved.presetId);
    setDirty(false);
  };

  /** REQ-REG-005: a preset no longer offered is dropped, so the next save works with the steps. */
  const refuse = (outcome: { status: number; message: string }) => {
    if (outcome.status === 409 && outcome.message === PRESET_NOT_OFFERED) setPresetId(null);
    setError(outcome.message);
  };

  /** C-15: a new SPK becomes a Draft and the page follows it; a draft saves at its version. */
  const save = async (follow: boolean): Promise<Spk | null> => {
    const parsed = request();
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the form.');
      return null;
    }
    const key = keyFor(JSON.stringify(['save', spk?.id, spk?.version, parsed.data]));
    const outcome = spk
      ? await api.update(spk.id, { ...parsed.data, version: spk.version }, key)
      : await api.create(parsed.data, key);
    if (!outcome.ok) {
      refuse(outcome);
      return null;
    }
    attempt.current = null;
    show(outcome.data.spk);
    if (!spk && follow) {
      navigate(`/spk/${outcome.data.spk.id}/edit?saved=1${fromPresets ? '&from=presets' : ''}`);
    }
    return outcome.data.spk;
  };

  const saveDraft = async () => {
    setBusy(true);
    const result = await save(true);
    setBusy(false);
    if (result) setSaved(true);
  };

  /**
   * T2, T5, DEC-160: the fields and the steps are saved, checked and sent to the Approvers in one
   * request; a new SPK is made a Draft first.
   */
  const submit = async () => {
    const parsed = request();
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the form.');
      return;
    }
    setBusy(true);
    // A new SPK stays on this page until the submit is answered, so a refusal is shown here.
    const current = spk ?? (await save(false));
    if (current) {
      const body = { ...parsed.data, version: current.version };
      const outcome = await api.submit(
        current.id,
        body,
        keyFor(JSON.stringify(['submit', current.id, body])),
      );
      if (outcome.ok) {
        attempt.current = null;
        show(outcome.data.spk);
        if (!spk) navigate(`/spk/${current.id}/edit`);
      } else refuse(outcome);
    }
    setBusy(false);
  };

  return (
    <>
      {head}
      {spk?.status === 'Rejected' && rejection && <RejectionNote rejection={rejection} />}
      {spk && !editable && (
        <div className="note vehicle-body">
          <Icon name="lock" size={18} />
          <div>
            {spk.spkNumber} is {statusText(spk.status).toLowerCase()}: it can no longer be changed
            here.
          </div>
        </div>
      )}
      <div className="grid g2 vehicle-body compose-grid">
        <div>
          <div className="card white">
            <h2>
              <span className="circle-ic">
                <Icon name="spk" size={18} />
              </span>
              Surat Perintah Kerja
            </h2>
            <div className="grid ge">
              <Field label="Title">
                {(id) => (
                  <input
                    id={id}
                    className="input"
                    value={draft.title}
                    disabled={!editable}
                    onChange={(e) => edit({ title: e.target.value })}
                  />
                )}
              </Field>
              <Field label="Vehicle">
                {(id) => (
                  <select
                    id={id}
                    className="input"
                    value={draft.vehicleId}
                    disabled={!editable}
                    onChange={(e) => edit({ vehicleId: e.target.value })}
                  >
                    {draft.vehicleId === '' && <option value="">Choose a vehicle</option>}
                    {vehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.licensePlate} · {v.className}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Category">
                {(id) => (
                  <select
                    id={id}
                    className="input"
                    value={draft.category}
                    disabled={!editable}
                    onChange={(e) => edit({ category: e.target.value as SpkCategory })}
                  >
                    {draft.category === '' && <option value="">Choose a category</option>}
                    {SPK_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Urgency">
                {(id) => (
                  <select
                    id={id}
                    className="input"
                    value={draft.priority}
                    disabled={!editable}
                    onChange={(e) => edit({ priority: e.target.value as SpkPriority })}
                  >
                    {SPK_PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
            </div>
            <label className="check flat">
              <input
                type="checkbox"
                checked={draft.requiresDowntime}
                disabled={!editable}
                onChange={(e) => edit({ requiresDowntime: e.target.checked })}
              />
              Vehicle goes to the workshop
            </label>
            <Field label="Description">
              {(id) => (
                <textarea
                  id={id}
                  className="input"
                  rows={3}
                  value={draft.description}
                  disabled={!editable}
                  onChange={(e) => edit({ description: e.target.value })}
                />
              )}
            </Field>
          </div>
          <section className="card white compose-steps" aria-labelledby="steps-title">
            <div className="steps-head">
              <h3 id="steps-title" tabIndex={-1}>
                <span className="circle-ic">
                  <Icon name="route" size={18} />
                </span>
                Steps
              </h3>
              <span className="grow" />
              {/* DEC-163: the preset buttons sit only here, never in the page head. */}
              {presetList && editable && (
                <Button ref={startRef} variant="ghost" onClick={() => setStarting(true)}>
                  Start from preset
                </Button>
              )}
              {presetList?.allowedActions.includes('create') && isLinearPlan(plan) && (
                <Button ref={saveRef} variant="ghost" onClick={() => setSavingPreset(true)}>
                  Save as preset
                </Button>
              )}
            </div>
            <p className="sr-only" aria-live="polite" data-testid="preset-live">
              {presetMessage}
            </p>
            <WorkflowComposer
              key={composerRun}
              plan={plan}
              modules={options.modules}
              conditionFields={options.conditionFields ?? []}
              assignees={options.assignees ?? []}
              readOnly={!editable}
              onChange={changePlan}
            />
          </section>
        </div>
        <div className="compose-side">{editable && <ChecksPanel checks={checks} />}</div>
      </div>

      <div className="bar">
        <Refusal message={error} />
        {saved && (
          <p className="small muted" role="status">
            Saved.
          </p>
        )}
        <span className="grow" />
        <Button disabled={busy} onClick={() => leave(() => navigate(backTo))}>
          Cancel
        </Button>
        {spk?.allowedActions.includes('cancel') && (
          <Button variant="danger" disabled={busy} onClick={() => setCancelling(true)}>
            Cancel SPK
          </Button>
        )}
        {editable && (
          <Button disabled={busy} onClick={() => void saveDraft()}>
            Save draft
          </Button>
        )}
        {editable && canSubmit && (
          <Button
            variant="primary"
            disabled={busy || !checksPass(checks)}
            onClick={() => void submit()}
          >
            Submit for approval
          </Button>
        )}
      </div>
      {guard.dialog}
      {starting && presetList && (
        <StartFromPresetDialog
          presets={presetList.presets}
          modules={options.modules}
          stepCount={steps.length}
          onClose={() => {
            setStarting(false);
            startRef.current?.focus();
          }}
          onReplace={(preset) => {
            setStarting(false);
            setError(null);
            applyPreset(preset, options.modules);
          }}
        />
      )}
      {savingPreset && presets && presetList && (
        <SavePresetPanel
          api={presets}
          presets={presetList.presets}
          initialName={presetName}
          category={draft.category}
          requiresDowntime={draft.requiresDowntime}
          steps={requestSteps}
          onClose={() => {
            setSavingPreset(false);
            saveRef.current?.focus();
          }}
          onSaved={() =>
            void (async () => {
              const named = await presets.list();
              if (named.ok) setPresetList(named.data);
            })()
          }
        />
      )}
      {cancelling && spk && (
        <CancelSpkDialog
          api={api}
          spk={spk}
          onClose={() => setCancelling(false)}
          onCancelled={() => {
            setDirty(false);
            navigate('/spk?tab=cancelled');
          }}
        />
      )}
    </>
  );
}
