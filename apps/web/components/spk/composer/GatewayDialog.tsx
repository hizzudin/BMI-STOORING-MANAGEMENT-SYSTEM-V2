'use client';

import {
  JUNCTION_KINDS,
  ROLES,
  validateCondition,
  type ConditionExpr,
  type ConditionField,
  type ConditionFieldRegistry,
  type JunctionKind,
  type Role,
} from '@bmi/shared';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../../kit/Button';
import { ConditionBuilder } from './ConditionBuilder';
import { directionOfKind, modeOfKind, type EdgeDraft, type GatewayDraft } from './model';

const kindOptions = JUNCTION_KINDS as readonly JunctionKind[];
const roleOptions = ROLES as readonly Role[];
const kindLabel = (kind: JunctionKind) => kind.replace('_', ' ');

export interface GatewayDialogResult {
  kind: JunctionKind;
  splitDeciderRole: Role | null;
  splitDefaultBranchKey: string | null;
  branches: {
    edgeKey: string;
    branchKey: string;
    condition: ConditionExpr | null;
    isDefault: boolean;
  }[];
}

/**
 * TASK-319/R-16/R-21: Save gateway validates node-local fields only. Missing incoming/outgoing
 * connections are a plan-save violation (GATEWAY_ARITY), so a new gateway may be saved as an
 * unconnected draft diamond; an invalid branch or decider keeps this dialog open with focus on the
 * first invalid control and applies nothing.
 */
export function GatewayDialog({
  gateway,
  outgoing,
  fields,
  onSave,
  onClose,
}: {
  gateway: GatewayDraft;
  outgoing: readonly EdgeDraft[];
  fields: readonly ConditionField[];
  onSave: (result: GatewayDialogResult) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  const [kind, setKind] = useState(gateway.kind);
  const [deciderRole, setDeciderRole] = useState<Role | null>(gateway.splitDeciderRole);
  const [branches, setBranches] = useState(() =>
    outgoing.map((edge) => ({
      edgeKey: edge.key,
      branchKey: edge.branchKey ?? '',
      condition: edge.condition,
      isDefault: edge.isDefault,
    })),
  );
  const [errors, setErrors] = useState<{ message: string; field: string }[]>([]);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.querySelector<HTMLElement>('select,input,textarea,button')?.focus();
    return () => previous?.focus();
  }, []);
  const split = directionOfKind(kind) === 'Split';
  const conditional = split && modeOfKind(kind) !== 'AND';

  const focusFirst = (list: { field: string }[]) => {
    const first = list[0];
    if (!first) return;
    requestAnimationFrame(() => {
      const root = dialog.current;
      if (!root) return;
      const branch = root.querySelector<HTMLElement>(`[data-branch-field="${first.field}"]`);
      if (branch) {
        branch.querySelector<HTMLElement>('select,input,textarea,button')?.focus();
        return;
      }
      root.querySelector<HTMLElement>(`[data-field="${first.field}"]`)?.focus();
    });
  };

  const save = () => {
    const list: { message: string; field: string }[] = [];
    if (conditional) {
      if (!deciderRole)
        list.push({ message: 'Choose who may decide this split.', field: 'decider' });
      const registry: ConditionFieldRegistry = {
        list: () => [...fields],
        resolve: (key) => fields.find((field) => field.key === key),
      };
      const keys = new Set<string>();
      for (const branch of branches) {
        const key = branch.branchKey.trim();
        if (!key) list.push({ message: 'Each branch needs a branch key.', field: branch.edgeKey });
        else if (keys.has(key))
          list.push({ message: 'Branch keys must be unique.', field: branch.edgeKey });
        keys.add(key);
        if (branch.condition !== null) {
          for (const violation of validateCondition(branch.condition, registry)) {
            list.push({ message: violation.message, field: branch.edgeKey });
          }
        }
      }
      const defaults = branches.filter((branch) => branch.isDefault);
      if (defaults.length > 1)
        list.push({
          message: 'Only one branch can be the default.',
          field: defaults[1]?.edgeKey ?? 'branches',
        });
      if (defaults.length === 1 && !defaults[0]?.branchKey.trim())
        list.push({
          message: 'The default branch needs a branch key.',
          field: defaults[0]?.edgeKey ?? 'branches',
        });
    }
    if (list.length > 0) {
      setErrors(list);
      focusFirst(list);
      return;
    }
    const branchesChanged = branches.map((branch) => ({
      ...branch,
      branchKey: branch.branchKey.trim(),
      condition: conditional ? branch.condition : null,
      isDefault: conditional && branch.isDefault,
    }));
    onSave({
      kind,
      splitDeciderRole: conditional ? deciderRole : null,
      splitDefaultBranchKey:
        conditional && branchesChanged.length > 0
          ? (branchesChanged.find((branch) => branch.isDefault)?.branchKey ?? null)
          : null,
      branches: branchesChanged,
    });
  };

  return (
    <div
      ref={dialog}
      className="composer-gateway-dialog card white"
      role="dialog"
      aria-modal="true"
      aria-label={`${kindLabel(kind)} gateway`}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onClose();
        }
        if (event.key === 'Tab' && dialog.current) {
          const focusables = [
            ...dialog.current.querySelectorAll<HTMLElement>(
              'button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled])',
            ),
          ];
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last?.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first?.focus();
          }
        }
        if ((event.key === 'Enter' || event.key === ' ') && event.target === event.currentTarget) {
          event.preventDefault();
        }
      }}
    >
      <h3>Gateway</h3>
      <label>
        Kind and direction
        <select
          className="input"
          data-field="kind"
          value={kind}
          onChange={(event) => {
            const next = event.target.value as JunctionKind;
            setKind(next);
            const nextConditional = directionOfKind(next) === 'Split' && modeOfKind(next) !== 'AND';
            setBranches((all) =>
              all.map((branch) => ({
                ...branch,
                condition: nextConditional ? branch.condition : null,
                isDefault: nextConditional ? branch.isDefault : false,
              })),
            );
            setDeciderRole(nextConditional ? (deciderRole ?? 'Planner') : null);
            setErrors([]);
          }}
        >
          {kindOptions.map((one) => (
            <option key={one} value={one}>
              {kindLabel(one)}
            </option>
          ))}
        </select>
      </label>
      {conditional && (
        <>
          <label>
            Decider role
            <select
              className="input"
              data-field="decider"
              value={deciderRole ?? ''}
              onChange={(event) => setDeciderRole((event.target.value as Role) || null)}
            >
              <option value="">Choose decider…</option>
              {roleOptions.map((role) => (
                <option key={role} value={role}>
                  {role === 'Planner' ? 'Planner or System Admin' : role.replace('_', ' ')}
                </option>
              ))}
            </select>
          </label>
          {branches.length === 0 && (
            <p className="small muted">
              Not connected yet — save this gateway, then connect its branches in the composer.
            </p>
          )}
          {branches.map((branch, index) => (
            <fieldset
              key={branch.edgeKey}
              className="composer-branch"
              data-branch-field={branch.edgeKey}
              aria-label={`Branch ${index + 1}`}
            >
              <legend>Branch {index + 1}</legend>
              <label>
                Branch key
                <input
                  className="input"
                  value={branch.branchKey}
                  onChange={(event) =>
                    setBranches((all) =>
                      all.map((one) =>
                        one.edgeKey === branch.edgeKey
                          ? { ...one, branchKey: event.target.value }
                          : one,
                      ),
                    )
                  }
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={branch.isDefault}
                  onChange={(event) =>
                    setBranches((all) =>
                      all.map((one) => ({
                        ...one,
                        isDefault: one.edgeKey === branch.edgeKey ? event.target.checked : false,
                      })),
                    )
                  }
                />
                Default branch (pre-selected only, never auto-activated)
              </label>
              <ConditionBuilder
                fields={fields}
                value={branch.condition}
                label={`Condition for branch ${index + 1}`}
                onChange={(condition) =>
                  setBranches((all) =>
                    all.map((one) =>
                      one.edgeKey === branch.edgeKey ? { ...one, condition } : one,
                    ),
                  )
                }
              />
            </fieldset>
          ))}
        </>
      )}
      {!conditional && split && <p className="small muted">AND split always runs every branch.</p>}
      {errors.length > 0 && (
        <div role="alert" data-testid="gateway-dialog-errors">
          <strong>Gateway checks</strong>
          <ul>
            {errors.map((error, index) => (
              <li key={`${error.field}-${index}`}>{error.message}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="composer-gateway-actions">
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={save}>
          Save gateway
        </Button>
      </div>
    </div>
  );
}
