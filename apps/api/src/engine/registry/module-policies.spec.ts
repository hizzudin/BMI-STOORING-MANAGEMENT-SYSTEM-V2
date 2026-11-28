import type { PermissionCode, SessionUser } from '@bmi/shared';
import { describe, expect, it } from 'vitest';
import { allowedActions, NOT_ALLOWED, refusalOf, type Actor } from '../../core/iam/actions.js';
import type { StoredModuleRow } from '../../ports/registry.js';
import { MODULE_PAGE_POLICIES, MODULE_POLICIES } from './module-policies.js';

// TASK-215 (DEC-93, DEC-150, DEC-151): what a holder of registry.manage may do to a module and on
// the Settings Modules page, decided by policy tables, never by the role name.

const actor = (codes: PermissionCode[]): Actor => ({
  user: { id: 3, role: 'Accounting' } as SessionUser,
  capabilities: new Set(codes),
  systemMode: 'Live',
});
const module = (isActive: boolean) => ({ isActive }) as StoredModuleRow;

describe('TASK-215 module policies (REQ-REG-008, REQ-REG-005, DEC-151)', () => {
  it('REQ-REG-008 rename and deactivate on an active row are allowed with registry.manage, whatever the role', () => {
    expect(allowedActions(MODULE_POLICIES, actor(['registry.manage']), module(true))).toEqual([
      'rename',
      'deactivate',
    ]);
    expect(allowedActions(MODULE_POLICIES, actor(['registry.manage']), module(false))).toEqual([
      'rename',
      'activate',
    ]);
  });

  it('REQ-REG-008 nothing is allowed without registry.manage', () => {
    expect(allowedActions(MODULE_POLICIES, actor(['spk.view']), module(true))).toEqual([]);
    expect(refusalOf(MODULE_POLICIES, actor(['spk.view']), module(true), 'rename')).toBe(
      NOT_ALLOWED,
    );
  });

  it('REQ-REG-005 deactivating an inactive module and activating an active one are refused with their sentence', () => {
    const manager = actor(['registry.manage']);
    expect(refusalOf(MODULE_POLICIES, manager, module(false), 'deactivate')).toBe(
      'This module is already inactive.',
    );
    expect(refusalOf(MODULE_POLICIES, manager, module(true), 'activate')).toBe(
      'This module is already active.',
    );
  });

  it('REQ-REG-008 reorder is a page action of registry.manage; openSpk needs spk.view', () => {
    expect(allowedActions(MODULE_PAGE_POLICIES, actor(['registry.manage']), null)).toEqual([
      'reorder',
    ]);
    expect(
      allowedActions(MODULE_PAGE_POLICIES, actor(['registry.manage', 'spk.view']), null),
    ).toEqual(['reorder', 'openSpk']);
    expect(allowedActions(MODULE_PAGE_POLICIES, actor(['spk.view']), null)).toEqual(['openSpk']);
  });
});
