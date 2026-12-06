import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DrizzleUnitOfWork } from '../../../src/infra/db/unit-of-work.js';
import { pmPackageGateways } from '../../../src/infra/db/pm-package-gateways.js';
import { ConcurrentUpdateError } from '../../../src/ports/errors.js';
import { PmPackageCodeTakenError } from '../../../src/ports/pm-packages.js';
import { testPool } from '../harness/database.js';
import { insertVehicle } from '../harness/modules.js';

// TASK-209 (REQ-REG-007, DEC-164, DEC-165): the pm_packages gateway on real PostgreSQL: the
// ordered tasks, the case-insensitive code per class, the optimistic lock and the inactive rows.

let classId = 0;
const uow = new DrizzleUnitOfWork(testPool(), pmPackageGateways);

beforeAll(async () => {
  const vehicleId = await insertVehicle();
  const { rows } = await testPool().query<{ vehicle_class_id: string }>(
    'SELECT vehicle_class_id FROM vehicles WHERE id = $1',
    [vehicleId],
  );
  classId = Number(rows[0]?.vehicle_class_id);
});

afterAll(async () => {
  await testPool().query('DELETE FROM pm_tasks WHERE package_id IN (SELECT id FROM pm_packages)');
  await testPool().query('DELETE FROM pm_packages');
});

const fields = (code: string) => ({
  code,
  name: `Package ${code}`,
  intervalKm: 10000,
  intervalDays: 180,
  presetId: null,
  isActive: true,
});

describe('DEC-164 the pm_packages gateway', () => {
  it('DEC-164 inserts a package with its tasks 1 to n and reads them back in order', async () => {
    const id = await uow.run(({ pmPackages }) =>
      pmPackages.insert(classId, fields(`G-${process.pid}-1`), ['Engine oil', 'Diesel filter']),
    );
    const row = await uow.run(({ pmPackages }) => pmPackages.findById(id));
    expect(row).toMatchObject({
      id,
      code: `G-${process.pid}-1`,
      name: `Package G-${process.pid}-1`,
      vehicleClassId: classId,
      unitKind: 'Powered',
      intervalKm: 10000,
      intervalDays: 180,
      isActive: true,
      version: 1,
    });
    expect(row?.tasks.map((task) => task.description)).toEqual(['Engine oil', 'Diesel filter']);
    expect(
      (await uow.run(({ pmPackages }) => pmPackages.list())).some((one) => one.id === id),
    ).toBe(true);
  });

  it('DEC-164 codeTaken ignores case and looks only inside the class', async () => {
    const code = `G-${process.pid}-CASE`;
    await uow.run(({ pmPackages }) => pmPackages.insert(classId, fields(code), ['One task']));
    expect(
      await uow.run(({ pmPackages }) => pmPackages.codeTaken(classId, code.toLowerCase())),
    ).toBe(true);
    expect(await uow.run(({ pmPackages }) => pmPackages.codeTaken(classId + 99999, code))).toBe(
      false,
    );
  });

  it('DEC-165 B2 a duplicate code in the class is PmPackageCodeTakenError', async () => {
    const code = `G-${process.pid}-DUP`;
    await uow.run(({ pmPackages }) => pmPackages.insert(classId, fields(code), ['One task']));
    await expect(
      uow.run(({ pmPackages }) =>
        pmPackages.insert(classId, fields(code.toUpperCase()), ['Another task']),
      ),
    ).rejects.toBeInstanceOf(PmPackageCodeTakenError);
  });

  it('DEC-165 an update raises the version and replaces the tasks; a stale version is 409', async () => {
    const code = `G-${process.pid}-EDIT`;
    const id = await uow.run(({ pmPackages }) =>
      pmPackages.insert(classId, fields(code), ['Old task']),
    );
    await uow.run(({ pmPackages }) =>
      pmPackages.update(id, { ...fields(code), name: 'Edited name' }, 1, ['New task']),
    );
    const row = await uow.run(({ pmPackages }) => pmPackages.findById(id));
    expect(row).toMatchObject({ name: 'Edited name', version: 2 });
    expect(row?.tasks.map((task) => task.description)).toEqual(['New task']);
    await expect(
      uow.run(({ pmPackages }) => pmPackages.update(id, fields(code), 1, ['Again'])),
    ).rejects.toBeInstanceOf(ConcurrentUpdateError);
  });

  it('DEC-165 S5 an inactive package is still found and may be activated again', async () => {
    const code = `G-${process.pid}-OFF`;
    const id = await uow.run(({ pmPackages }) =>
      pmPackages.insert(classId, fields(code), ['Task']),
    );
    await uow.run(({ pmPackages }) => pmPackages.setActive(id, false, 1));
    const off = await uow.run(({ pmPackages }) => pmPackages.findById(id));
    expect(off).toMatchObject({ isActive: false, version: 2 });
    await uow.run(({ pmPackages }) => pmPackages.setActive(id, true, 2));
    expect((await uow.run(({ pmPackages }) => pmPackages.findById(id)))?.isActive).toBe(true);
  });
});
