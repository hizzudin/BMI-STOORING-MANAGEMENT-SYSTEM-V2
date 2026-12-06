import type { PermissionCode } from '@bmi/shared';
import { describe, expect, it } from 'vitest';
import type { PmPackageRow } from '../../ports/pm-packages.js';
import { allowedActions, refusalOf, type Actor } from '../iam/actions.js';
import { PM_PACKAGE_PAGE_POLICIES, PM_PACKAGE_POLICIES } from './pm-package-policies.js';

const actor = (codes: PermissionCode[] = ['registry.manage']): Actor => ({
  user: { id: 3, role: 'Planner' } as unknown as Actor['user'],
  capabilities: new Set(codes),
  systemMode: 'Live',
});

const row = (isActive: boolean): PmPackageRow => ({
  id: 1,
  code: 'PM-1',
  name: 'TH 10.000 km',
  vehicleClassId: 1,
  vehicleClassName: 'Tractor head',
  unitKind: 'Powered',
  intervalKm: 10000,
  intervalDays: 180,
  presetId: null,
  isActive,
  version: 1,
  tasks: [],
});

describe('DEC-93 REQ-REG-007 the PM package policies', () => {
  it('DEC-93 REQ-REG-007 a holder of registry.manage may create, edit, deactivate and activate', () => {
    expect(refusalOf(PM_PACKAGE_PAGE_POLICIES, actor(), null, 'create')).toBeNull();
    expect(allowedActions(PM_PACKAGE_POLICIES, actor(), row(true))).toEqual(['edit', 'deactivate']);
    expect(allowedActions(PM_PACKAGE_POLICIES, actor(), row(false))).toEqual(['edit', 'activate']);
  });

  it('DEC-93 another role may do nothing', () => {
    expect(refusalOf(PM_PACKAGE_PAGE_POLICIES, actor(['spk.view']), null, 'create')).toBe(
      'You do not have permission to do this.',
    );
    expect(allowedActions(PM_PACKAGE_POLICIES, actor(['spk.view']), row(true))).toEqual([]);
  });

  it('DEC-164 the state decides Deactivate and Activate, with one sentence', () => {
    expect(refusalOf(PM_PACKAGE_POLICIES, actor(), row(false), 'deactivate')).toBe(
      'This package is already inactive.',
    );
    expect(refusalOf(PM_PACKAGE_POLICIES, actor(), row(true), 'activate')).toBe(
      'This package is already active.',
    );
    expect(refusalOf(PM_PACKAGE_POLICIES, actor(), row(true), 'deactivate')).toBeNull();
    expect(refusalOf(PM_PACKAGE_POLICIES, actor(), row(false), 'activate')).toBeNull();
  });
});
