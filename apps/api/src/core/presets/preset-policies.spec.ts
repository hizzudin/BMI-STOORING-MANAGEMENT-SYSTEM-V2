import type { PermissionCode, SessionUser } from '@bmi/shared';
import { describe, expect, it } from 'vitest';
import type { PresetRow } from '../../ports/spk-presets.js';
import { allowedActions, type Actor } from '../iam/actions.js';
import { SPK_PRESET_PAGE_POLICIES, SPK_PRESET_POLICIES } from './preset-policies.js';

const actor = (codes: PermissionCode[]): Actor => ({
  user: { id: 3, role: 'Planner' } as SessionUser,
  capabilities: new Set(codes),
  systemMode: 'Live',
});
const row = (isActive: boolean): PresetRow => ({
  id: 1,
  name: 'PM-1',
  category: 'PM',
  requiresDowntime: true,
  version: 1,
  isActive,
  createdBy: 3,
});

describe('DEC-93 DEC-163 SPK preset policies', () => {
  it('the page: create with registry.manage, compose with registry.manage and spk.create', () => {
    expect(allowedActions(SPK_PRESET_PAGE_POLICIES, actor(['registry.manage']), null)).toEqual([
      'create',
    ]);
    expect(
      allowedActions(SPK_PRESET_PAGE_POLICIES, actor(['registry.manage', 'spk.create']), null),
    ).toEqual(['create', 'compose']);
  });

  it('a record: rename, and deactivate only while active', () => {
    const manager = actor(['registry.manage']);
    expect(allowedActions(SPK_PRESET_POLICIES, manager, row(true))).toEqual([
      'rename',
      'deactivate',
    ]);
    expect(allowedActions(SPK_PRESET_POLICIES, manager, row(false))).toEqual(['rename']);
    expect(allowedActions(SPK_PRESET_POLICIES, actor(['spk.create']), row(true))).toEqual([]);
  });
});
