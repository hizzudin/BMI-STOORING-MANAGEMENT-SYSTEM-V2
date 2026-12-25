'use client';

import type { JunctionKind, Role } from '@bmi/shared';
import { saveGateway, type ComposerPlan } from './model';

const KINDS: { value: JunctionKind; label: string }[] = [
  { value: 'And_Join', label: 'AND join' },
  { value: 'Or_Join', label: 'OR join' },
  { value: 'Xor_Join', label: 'XOR join' },
  { value: 'And_Split', label: 'AND split' },
  { value: 'Or_Split', label: 'OR split' },
  { value: 'Xor_Split', label: 'XOR split' },
];
const isSplit = (kind: JunctionKind) => kind.endsWith('_Split');

/** TASK-319 Task 6: gateway kind/decider/default editor, using the same pure saveGateway cleanup. */
export function GatewayEditor({
  plan,
  gatewayKey,
  readOnly,
  onChange,
  onClose,
}: {
  plan: ComposerPlan;
  gatewayKey: string | null;
  readOnly: boolean;
  onChange: (plan: ComposerPlan) => void;
  onClose: () => void;
}) {
  const gateway = plan.gateways.find((item) => item.key === gatewayKey);
  if (!gateway) return null;
  const outgoing = plan.edges.filter((edge) => edge.from === gateway.key);
  const save = (kind: JunctionKind, decider: Role | null, defaultKey: string | null) =>
    onChange(saveGateway(plan, gateway.key, kind, decider, defaultKey));
  return (
    <div className="overlay-backdrop">
      <section
        className="gateway-editor-overlay card white"
        role="dialog"
        aria-modal="true"
        aria-labelledby="gateway-editor-title"
      >
        <header className="row">
          <h3 id="gateway-editor-title" className="grow">
            Gateway details
          </h3>
          <button type="button" aria-label="Close gateway editor" onClick={onClose}>
            Close
          </button>
        </header>
        <div className="field">
          <label htmlFor="gateway-kind">Gateway type</label>
          <select
            id="gateway-kind"
            className="input"
            value={gateway.kind}
            disabled={readOnly}
            onChange={(event) =>
              save(
                event.target.value as JunctionKind,
                isSplit(event.target.value as JunctionKind) && event.target.value !== 'And_Split'
                  ? (gateway.splitDeciderRole ?? 'Planner')
                  : null,
                event.target.value === 'And_Split' ? null : gateway.splitDefaultBranchKey,
              )
            }
          >
            {KINDS.map((kind) => (
              <option key={kind.value} value={kind.value}>
                {kind.label}
              </option>
            ))}
          </select>
        </div>
        {isSplit(gateway.kind) && gateway.kind !== 'And_Split' && (
          <>
            <div className="field">
              <label htmlFor="gateway-decider">Split decider role</label>
              <select
                id="gateway-decider"
                className="input"
                value={gateway.splitDeciderRole ?? 'Planner'}
                disabled={readOnly}
                onChange={(event) =>
                  save(gateway.kind, event.target.value as Role, gateway.splitDefaultBranchKey)
                }
              >
                <option value="Planner">Planner</option>
                <option value="System_Admin">System Admin</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="gateway-default">Default branch</label>
              <select
                id="gateway-default"
                className="input"
                value={gateway.splitDefaultBranchKey ?? ''}
                disabled={readOnly}
                onChange={(event) =>
                  save(
                    gateway.kind,
                    gateway.splitDeciderRole ?? 'Planner',
                    event.target.value || null,
                  )
                }
              >
                <option value="">None</option>
                {outgoing.map((edge) => (
                  <option key={edge.key} value={edge.branchKey ?? ''}>
                    {edge.branchKey ?? edge.to}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}
        <footer className="row">
          <span className="grow" />
          <button type="button" onClick={onClose}>
            Done
          </button>
        </footer>
      </section>
    </div>
  );
}
