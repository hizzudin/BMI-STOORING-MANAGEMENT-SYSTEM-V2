import type { SpkPresetAction, SpkPresetsPageAction } from '@bmi/shared';
import type { PresetRow } from '../../ports/spk-presets.js';
import { NOT_ALLOWED, type Policies } from '../iam/actions.js';

/**
 * TASK-208 (specs/design.md 5.32, DEC-93, DEC-162, DEC-163): the page actions of SPK presets. Save
 * as preset needs registry.manage; New preset and Edit steps open Create SPK, so they need
 * spk.create too.
 */
export const SPK_PRESET_PAGE_POLICIES: Policies<null, SpkPresetsPageAction> = {
  create: { anyOf: ['registry.manage'] },
  compose: {
    anyOf: ['registry.manage'],
    rules: [(actor) => (actor.capabilities.has('spk.create') ? null : NOT_ALLOWED)],
  },
};

/** What may be done to one preset (every version at once, DEC-162 (3)); asserted on the locked newest row. */
export const SPK_PRESET_POLICIES: Policies<PresetRow, SpkPresetAction> = {
  rename: { anyOf: ['registry.manage'] },
  deactivate: {
    anyOf: ['registry.manage'],
    rules: [(_actor, row) => (row.isActive ? null : 'This preset is already inactive.')],
  },
};
