import type { PmPackageAction, PmPackagePageAction } from '@bmi/shared';
import type { PmPackageRow } from '../../ports/pm-packages.js';
import { NOT_ALLOWED, type Policies } from '../iam/actions.js';

/**
 * TASK-209 (specs/design.md 5.33, DEC-93, DEC-164, DEC-165): the PM package page and record
 * actions. Everything needs registry.manage; the state rules decide Deactivate and Activate.
 */
export const PM_PACKAGE_PAGE_POLICIES: Policies<null, PmPackagePageAction> = {
  create: { anyOf: ['registry.manage'] },
};

export const PM_PACKAGE_POLICIES: Policies<PmPackageRow, PmPackageAction> = {
  edit: { anyOf: ['registry.manage'] },
  deactivate: {
    anyOf: ['registry.manage'],
    rules: [(_actor, row) => (row.isActive ? null : 'This package is already inactive.')],
  },
  activate: {
    anyOf: ['registry.manage'],
    rules: [(_actor, row) => (row.isActive ? 'This package is already active.' : null)],
  },
};

/** A holder of registry.manage may read the page; the route guard is not the only check. */
export const PM_PACKAGE_VIEW_REFUSAL = NOT_ALLOWED;
