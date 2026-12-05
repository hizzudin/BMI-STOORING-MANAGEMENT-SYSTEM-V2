import { describe, expect, it } from 'vitest';
import type { Role } from '../enums/index.js';
import {
  defaultRolePermissions,
  menuFor,
  passesAssigneeCheck,
  passesExecutorCheck,
  passesHolderCheck,
  PERMISSION_CODES,
  type PermissionCode,
} from './index.js';
import { isSwitchableCell, PERMISSION_GROUPS, PERMISSION_MEANINGS } from './groups.js';

const rows = defaultRolePermissions();
const allowed = (role: Role) =>
  new Set(rows.filter((r) => r.role === role && r.allowed).map((r) => r.permissionCode));
const cell = (role: Role, code: PermissionCode) =>
  rows.find((r) => r.role === role && r.permissionCode === code);
const menu = (role: Role, mode: 'Setup' | 'Live' = 'Live') =>
  menuFor(allowed(role), mode).map((item) => item.label);

describe('2.4 permission catalogue and 2.2 default matrix', () => {
  it('REQ-IAM-012 every role has one row per catalogue code and nothing else', () => {
    expect(rows).toHaveLength(10 * PERMISSION_CODES.length);
    expect(new Set(rows.map((r) => r.permissionCode))).toEqual(new Set(PERMISSION_CODES));
  });

  it('RL-3 DEC-08 the System Admin holds every operational code but never accounts or the switch', () => {
    const codes = allowed('System_Admin');
    expect(codes.has('accounts.manage')).toBe(false);
    expect(codes.has('iam.planner_approval_switch')).toBe(false);
    for (const code of [
      'spk.create',
      'spk.approve',
      'count.approve',
      'stock.issue',
      'mechanic.execute',
      'docstep.execute',
      'vehicle.manage',
      'setup.golive',
    ] as const) {
      expect(codes.has(code)).toBe(true);
    }
  });

  it('DEC-152 step.correct_time is granted to the System Admin only and locked for every role', () => {
    expect(rows).toHaveLength(450);
    expect(cell('System_Admin', 'step.correct_time')).toMatchObject({
      allowed: true,
      isLocked: true,
    });
    for (const role of ['Planner', 'Mechanic', 'Supervisor', 'GM', 'Field_Coordinator'] as const) {
      expect(cell(role, 'step.correct_time')).toMatchObject({ allowed: false, isLocked: true });
    }
    expect(
      rows.filter((r) => r.permissionCode === 'step.correct_time' && r.allowed).map((r) => r.role),
    ).toEqual(['System_Admin']);
  });

  it('REQ-BRK-004 only Planners hold the urgent report pop-up', () => {
    const holders = rows.filter((r) => r.permissionCode === 'breakdown.urgent_alert' && r.allowed);
    expect(holders.map((r) => r.role)).toEqual(['Planner']);
  });

  it('RL-7 the Planner approval cells are off and locked: only the switch turns them on', () => {
    expect(cell('Planner', 'spk.approve')).toMatchObject({ allowed: false, isLocked: true });
    expect(cell('Planner', 'count.approve')).toMatchObject({ allowed: false, isLocked: true });
    expect(cell('Supervisor', 'spk.approve')).toMatchObject({ allowed: true, isLocked: true });
  });

  it('RL-5 the Access Manager holds accounts, the switch and the audit log, and no operational code can be given to it', () => {
    expect([...allowed('Access_Manager')].sort()).toEqual([
      'accounts.manage',
      'audit.view',
      'iam.planner_approval_switch',
    ]);
    expect(cell('Access_Manager', 'spk.create')?.isLocked).toBe(true);
    expect(cell('Access_Manager', 'audit.view')?.isLocked).toBe(false);
  });

  it('RL-6 the Field Coordinator acts only on its own cells; its views stay editable', () => {
    const codes = allowed('Field_Coordinator');
    for (const code of [
      'breakdown.send',
      'purchase.line',
      'changerequest.raise',
      'vehicle.driver_set',
      'files.upload',
    ] as const) {
      expect(codes.has(code)).toBe(true);
    }
    for (const code of [
      'spk.create',
      'stock.issue',
      'schedule.manage',
      'step.verify',
      'spk.approve',
    ] as const) {
      expect(cell('Field_Coordinator', code)).toMatchObject({ allowed: false, isLocked: true });
    }
    expect(cell('Field_Coordinator', 'breakdown.view')).toMatchObject({
      allowed: true,
      isLocked: false,
    });
    expect(cell('Field_Coordinator', 'breakdown.review')?.allowed).toBe(false);
  });

  it('RL-9 Accounting does no maintenance work; its views stay editable (AC-IAM-009)', () => {
    expect([...allowed('Accounting')].sort()).toEqual([
      'dashboard.view',
      'invoice.manage',
      'invoice.view',
      'report.view',
      'vehicle.view',
    ]);
    expect(cell('Accounting', 'mechanic.execute')?.isLocked).toBe(true);
    expect(cell('Accounting', 'vehicle.view')).toMatchObject({ allowed: true, isLocked: false });
  });

  it('DEC-117 REQ-IAM-005 approvals stay with Supervisor, GM and System Admin; accounts with the Access Manager', () => {
    for (const role of ['Mechanic', 'Warehouse_Manager', 'Driver'] as const) {
      expect(cell(role, 'spk.approve'), role).toMatchObject({ allowed: false, isLocked: true });
      expect(cell(role, 'count.approve'), role).toMatchObject({ allowed: false, isLocked: true });
    }
    for (const role of ['Planner', 'Mechanic', 'Supervisor', 'GM', 'Driver'] as const) {
      for (const code of ['accounts.manage', 'iam.planner_approval_switch'] as const) {
        expect(cell(role, code), `${role} ${code}`).toMatchObject({
          allowed: false,
          isLocked: true,
        });
      }
    }
    expect(cell('Mechanic', 'audit.view')).toMatchObject({ allowed: false, isLocked: false });
  });

  it('DEC-117 the matrix groups every catalogue code once, each with its 2.4 meaning', () => {
    const grouped = PERMISSION_GROUPS.flatMap((group) => group.codes);
    expect(grouped).toHaveLength(PERMISSION_CODES.length);
    expect(new Set(grouped)).toEqual(new Set(PERMISSION_CODES));
    for (const code of PERMISSION_CODES)
      expect(PERMISSION_MEANINGS[code].length).toBeGreaterThan(3);
    expect(PERMISSION_GROUPS.map((group) => group.label)).toEqual([
      'Dashboard',
      'Surat Perintah Kerja',
      'Report Breakdown',
      'Steps and files',
      'Settings and master data',
      'Vehicles',
      'Inventory',
      'Schedule',
      'Billing',
      'Reports',
      'Administration',
    ]);
  });

  it('DEC-117 the S cells are the Planner approval cells; every other cell is X, blank or locked', () => {
    expect(isSwitchableCell('Planner', 'spk.approve')).toBe(true);
    expect(isSwitchableCell('Planner', 'count.approve')).toBe(true);
    expect(isSwitchableCell('Mechanic', 'spk.approve')).toBe(false);
    expect(isSwitchableCell('Planner', 'spk.create')).toBe(false);
  });

  it('DEC-115 a - cell is off but editable, and files.upload belongs to the executor roles', () => {
    expect(cell('Mechanic', 'step.assign')).toMatchObject({ allowed: false, isLocked: false });
    const uploaders = rows
      .filter((r) => r.permissionCode === 'files.upload' && r.allowed)
      .map((r) => r.role);
    expect(uploaders).toEqual([
      'Planner',
      'Mechanic',
      'Warehouse_Manager',
      'System_Admin',
      'Driver',
      'Field_Coordinator',
    ]);
  });

  it('RL-8 the GM sees invoices read only and the audit log; the Supervisor manages invoices', () => {
    expect(allowed('GM').has('invoice.manage')).toBe(false);
    expect(allowed('GM').has('invoice.view')).toBe(true);
    expect(allowed('GM').has('audit.view')).toBe(true);
    expect(allowed('Supervisor').has('invoice.manage')).toBe(true);
  });

  it('2.2 a V cell grants only the view code of its row; an X cell grants both', () => {
    expect(allowed('Field_Coordinator').has('schedule.view')).toBe(true);
    expect(allowed('Field_Coordinator').has('schedule.manage')).toBe(false);
    expect(allowed('Planner').has('breakdown.view')).toBe(true);
    expect(allowed('Planner').has('breakdown.review')).toBe(true);
  });
});

describe('NAV-9 the 2.4 menu table', () => {
  it('NAV-9 DEC-132 the System Admin sees every Live item, Setup and go live in both modes', () => {
    expect(menu('System_Admin')).toEqual([
      'Dashboard',
      'Surat Perintah Kerja',
      'Report Breakdown',
      'Schedule',
      'Approvals',
      'Inventory',
      'Vehicles',
      'Documents',
      'Invoices',
      'Customers',
      'Reports',
      'Settings',
      'Audit log',
      'Setup and go live',
    ]);
    expect(menu('System_Admin', 'Setup')).toContain('Setup and go live');
  });

  it('NAV-9 Mechanics have no Approvals; Planners see it only while the switch is on', () => {
    expect(menu('Mechanic')).not.toContain('Approvals');
    expect(menu('Planner')).not.toContain('Approvals');
    expect(
      menuFor(new Set([...allowed('Planner'), 'spk.approve' as const]), 'Live').map((i) => i.label),
    ).toContain('Approvals');
  });

  it('NAV-9 Accounting sees Dashboard, Vehicles, Documents, Invoices, Customers and Reports', () => {
    expect(menu('Accounting')).toEqual([
      'Dashboard',
      'Vehicles',
      'Documents',
      'Invoices',
      'Customers',
      'Reports',
    ]);
  });

  it('NAV-9 the Access Manager has its own navigation: Users and roles, Audit log', () => {
    expect(menu('Access_Manager')).toEqual(['Users and roles', 'Audit log']);
  });
});

describe('DEC-146 step execution', () => {
  it('REQ-ENG-003 a role of the step passes the executor check, another role does not', () => {
    expect(passesExecutorCheck('Mechanic', ['Mechanic'])).toBe(true);
    expect(
      passesExecutorCheck('Warehouse_Manager', ['Warehouse_Manager', 'Field_Coordinator']),
    ).toBe(true);
    expect(passesExecutorCheck('Planner', ['Mechanic'])).toBe(false);
    expect(passesExecutorCheck(null, ['Mechanic'])).toBe(false);
  });

  it('REQ-ENG-003 RL-3 DEC-08 the System Admin passes the executor check of any step', () => {
    expect(passesExecutorCheck('System_Admin', ['Mechanic'])).toBe(true);
  });

  it('DEC-153 RL-3 only the assignee or the System Admin acts on an assigned step; an unassigned one is open', () => {
    expect(passesAssigneeCheck('Mechanic', 7, null)).toBe(true);
    expect(passesAssigneeCheck('Mechanic', 7, 7)).toBe(true);
    expect(passesAssigneeCheck('Mechanic', 8, 7)).toBe(false);
    expect(passesAssigneeCheck('System_Admin', 1, 7)).toBe(true);
    expect(passesAssigneeCheck(null, 7, 3)).toBe(false);
  });

  it('DEC-156 only the holder or the System Admin releases a held step; an unassigned step has no holder', () => {
    expect(passesHolderCheck('Mechanic', 7, 7)).toBe(true);
    expect(passesHolderCheck('Mechanic', 8, 7)).toBe(false);
    expect(passesHolderCheck('System_Admin', 1, 7)).toBe(true);
    expect(passesHolderCheck('System_Admin', 1, null)).toBe(false);
    expect(passesHolderCheck('Mechanic', 7, null)).toBe(false);
    expect(passesHolderCheck(null, 7, 7)).toBe(false);
  });
});
