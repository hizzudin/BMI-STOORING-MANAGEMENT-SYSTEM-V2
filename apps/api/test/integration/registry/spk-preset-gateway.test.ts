import type { ComposerStep } from '@bmi/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { spkPresetGateways } from '../../../src/infra/db/spk-preset-gateways.js';
import { DrizzleUnitOfWork } from '../../../src/infra/db/unit-of-work.js';
import { dummyModule } from '../../../src/modules/dummy/dummy-module.js';
import type { SpkPresetGateways } from '../../../src/ports/spk-presets.js';
import { testPool } from '../harness/database.js';
import { insertModuleRow } from '../harness/modules.js';
import { insertUsers } from '../harness/users.js';

// TASK-208 (specs/design.md 5.32, REQ-REG-003, DEC-162, DEC-163): the preset gateway keeps one
// row per version; a preset is named by its newest version; masters follow the newest version.

const unitOfWork = () => new DrizzleUnitOfWork<SpkPresetGateways>(testPool(), spkPresetGateways);
const step = (note: string): ComposerStep => ({
  module: 'Dummy',
  executorRoles: ['Mechanic'],
  verifierRole: 'Planner',
  isOptional: false,
  options: {},
  details: { note },
});

let creator = 0;
let suffix = 0;
const unique = (name: string) => `${name}-${process.pid}-${(suffix += 1)}`;

async function saveVersion(name: string, version: number, notes: string[]): Promise<number> {
  return unitOfWork().run(({ presets }) =>
    presets.insertVersion(
      { name, category: 'PM', requiresDowntime: true, version, createdBy: creator },
      notes.map(step),
    ),
  );
}

async function documentType(presetId: number | null): Promise<number> {
  const { rows } = await testPool().query<{ id: string }>(
    `INSERT INTO document_types (code, name, preset_id) VALUES ($1, $1, $2) RETURNING id`,
    [unique('DT').replaceAll('-', '_'), presetId],
  );
  return Number(rows[0]?.id);
}

beforeAll(async () => {
  [creator = 0] = await insertUsers(1);
  await insertModuleRow(dummyModule.row);
});

describe('REQ-REG-003 spk-preset-gateway', () => {
  it('insertVersion writes the row and its steps 1 to n; list shows the newest version only', async () => {
    const name = unique('PM');
    const v1 = await saveVersion(name, 1, ['a']);
    const v2 = await saveVersion(name, 2, ['a', 'b']);
    const listed = (await unitOfWork().run(({ presets }) => presets.list())).filter(
      (preset) => preset.name === name,
    );
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ id: v2, version: 2, isActive: true, usedBy: [] });
    expect(listed[0]?.steps.map((s) => [s.sequenceNo, s.details.note])).toEqual([
      [1, 'a'],
      [2, 'b'],
    ]);
    const [newestOfOld, findOld, findNew] = await unitOfWork().run(async ({ presets }) => [
      await presets.newestOf(v1),
      await presets.findNewest(v1),
      await presets.findNewest(v2),
    ]);
    expect(newestOfOld?.id).toBe(v2);
    expect(findOld).toBeNull();
    expect(findNew?.id).toBe(v2);
  });

  it('DEC-163 a family is its name regardless of case; lockFamily returns its rows, newest last', async () => {
    const name = unique('Body');
    const v1 = await saveVersion(name, 1, ['a']);
    const v2 = await saveVersion(name, 2, ['a']);
    const rows = await unitOfWork().run(({ presets }) => presets.lockFamily(name.toUpperCase()));
    expect(rows.map((row) => row.id)).toEqual([v1, v2]);
  });

  it('DEC-162 moveReferences moves every older version to the new one; usedBy names the type', async () => {
    const name = unique('Doc');
    const v1 = await saveVersion(name, 1, ['a']);
    const type = await documentType(v1);
    const v2 = await saveVersion(name, 2, ['a']);
    const moved = await unitOfWork().run(({ presets }) => presets.moveReferences([v1], v2));
    expect(moved).toEqual([type]);
    const listed = (await unitOfWork().run(({ presets }) => presets.list())).find(
      (preset) => preset.id === v2,
    );
    expect(listed?.usedBy).toEqual([{ kind: 'Document type', id: type, name: expect.any(String) }]);
  });

  it('DEC-163 rename and deactivate change every version; holdForReference reads the newest', async () => {
    const name = unique('Ren');
    const v1 = await saveVersion(name, 1, ['a']);
    const v2 = await saveVersion(name, 2, ['a']);
    const renamed = `${name}-x`;
    await unitOfWork().run(async ({ presets }) => {
      await presets.rename([v1, v2], renamed);
      await presets.deactivate([v1, v2]);
    });
    const held = await unitOfWork().run(({ presets }) => presets.holdForReference(v1));
    expect(held?.row).toMatchObject({ id: v1, name: renamed, isActive: false });
    expect(held?.newest).toMatchObject({ id: v2, name: renamed, isActive: false });
    expect(
      await unitOfWork().run(({ presets }) => presets.holdForReference(999_999_999)),
    ).toBeNull();
  });
});
