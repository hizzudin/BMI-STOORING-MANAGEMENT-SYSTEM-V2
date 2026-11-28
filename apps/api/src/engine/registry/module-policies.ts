import type { ModuleAction, ModulePageAction } from '@bmi/shared';
import type { Policies } from '../../core/iam/actions.js';
import type { StoredModuleRow } from '../../ports/registry.js';

/**
 * TASK-215 (specs/design.md 5.27, DEC-93, DEC-151): what may be done to one module. The state rules
 * answer with their sentence, so deactivating an inactive module is a 403 like every other rule.
 */
export const MODULE_POLICIES: Policies<StoredModuleRow, ModuleAction> = {
  rename: { anyOf: ['registry.manage'] },
  deactivate: {
    anyOf: ['registry.manage'],
    rules: [(_actor, row) => (row.isActive ? null : 'This module is already inactive.')],
  },
  activate: {
    anyOf: ['registry.manage'],
    rules: [(_actor, row) => (row.isActive ? 'This module is already active.' : null)],
  },
};

/** DEC-151: the page actions; the record is the page itself, so none of them needs a row. */
export const MODULE_PAGE_POLICIES: Policies<null, ModulePageAction> = {
  reorder: { anyOf: ['registry.manage'] },
  openSpk: { anyOf: ['spk.view'] },
};
