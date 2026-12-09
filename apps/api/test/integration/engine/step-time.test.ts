import type { SpkDetailResponse, StepAction, StepWorkspaceResponse } from '@bmi/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MODULES } from '../../../src/app.modules.js';
import { stepDurations, type TimeEvent } from '../../../src/core/steps/step-time.js';
import { StepTimeService } from '../../../src/engine/step-time-service.js';
import { engineGateways } from '../../../src/infra/db/engine-gateways.js';
import { DrizzleUnitOfWork } from '../../../src/infra/db/unit-of-work.js';
import { dummyModule } from '../../../src/modules/dummy/dummy-module.js';
import { testPool } from '../harness/database.js';
import { FakeClock } from '../harness/fake-clock.js';
import {
  insertModuleRow,
  insertSpkWithSteps,
  insertVehicle,
  startEngineApp,
  stepAction,
  submitStep,
  testModule,
  type EngineApp,
} from '../harness/modules.js';

/** The value a test needs; a missing one is a test failure. */
const fail = (): never => {
  throw new Error('A value the test needs is missing.');
};

// TASK-204 (specs/design.md 5.28, DEC-87, DEC-95, DEC-152, DEC-153): the step time log on real
// transactions, with the fake clock at the times of AC-ENG-007 to AC-ENG-010.

const clock = FakeClock.atWib('2026-11-04 08:00');
const noTime = testModule('No_Time', {}, { tracksWorkTime: false, name: 'No time step' });
const iconModule = testModule('Icon_Step', {}, { icon: 'wrench', name: 'Icon step' });
const unitOfWork = new DrizzleUnitOfWork(testPool(), engineGateways);

let engine: EngineApp;
let service: StepTimeService;
let vehicleId = 0;
let planner = 0;
let agus = 0;
let joko = 0;
let admin = 0;
let keys = 0;
const key = () => `step-time-${(keys += 1)}`;

const wib = (time: string) => FakeClock.atWib(`2026-11-04 ${time}`).now();
const iso = (time: string) => `2026-11-04T${time}:00+07:00`;
const messageOf = async (response: Response) =>
  ((await response.json()) as { message: string }).message;

interface EventRow {
  id: string;
  attempt_no: number;
  event: TimeEvent['event'];
  at: Date;
  recorded_at: Date;
  pause_reason: string | null;
  note: string | null;
  entered_late: boolean;
  clock_flag: boolean;
  actor_id: string | null;
  on_behalf_of: string | null;
}

const eventsOf = async (stepId: number) =>
  (
    await testPool().query<EventRow>(
      `SELECT * FROM step_time_events WHERE assignment_id = $1 ORDER BY attempt_no, id`,
      [stepId],
    )
  ).rows;

const asTimeEvents = (rows: EventRow[]): TimeEvent[] =>
  rows.map((row) => ({
    id: Number(row.id),
    attemptNo: row.attempt_no,
    event: row.event,
    at: row.at,
  }));

const stepRow = async (stepId: number) =>
  (
    await testPool().query<{
      status: string;
      assigned_to: string | null;
      claimed_at: Date | null;
      started_at: Date | null;
      start_entered: boolean;
      submitted_at: Date | null;
      worked_seconds: number | null;
      paused_seconds: number | null;
      opened_at: Date | null;
    }>(`SELECT * FROM spk_assignments WHERE id = $1`, [stepId])
  ).rows[0] ?? fail();

const spkRow = async (spkId: number) =>
  (
    await testPool().query<{ status: string; started_at: Date | null }>(
      `SELECT status, started_at FROM spks WHERE id = $1`,
      [spkId],
    )
  ).rows[0] ?? fail();

const workspace = async (who: string, spkId: number, stepId: number) => {
  const response = await fetch(`${engine.baseUrl}/spks/${spkId}/steps/${stepId}`, {
    headers: engine.auth(who),
  });
  expect(response.status).toBe(200);
  return ((await response.json()) as StepWorkspaceResponse).workspace;
};

/** REQ-ENG-008: the SPK detail, for the step card's module icon. */
const detail = async (who: string, spkId: number) => {
  const response = await fetch(`${engine.baseUrl}/spks/${spkId}/detail`, {
    headers: engine.auth(who),
  });
  expect(response.status).toBe(200);
  return ((await response.json()) as SpkDetailResponse).detail;
};

/** One SPK with Dummy steps (or the given modules), the first opened at a WIB time. */
const spkWith = (opened: string, modules: string[] = ['Dummy'], status = 'In_Progress') =>
  insertSpkWithSteps(vehicleId, planner, modules, status, ['Mechanic'], {}, wib(opened));

const start = (who: string, spkId: number, stepId: number, body: unknown = {}, k = key()) =>
  stepAction(engine, who, spkId, stepId, 'start', body, k);
const pause = (who: string, spkId: number, stepId: number, body: unknown) =>
  stepAction(engine, who, spkId, stepId, 'pause', body, key());
const resume = (who: string, spkId: number, stepId: number, body: unknown = {}) =>
  stepAction(engine, who, spkId, stepId, 'resume', body, key());

beforeAll(async () => {
  engine = await startEngineApp([...MODULES, noTime, iconModule], clock);
  service = engine.app.get(StepTimeService);
  planner = await engine.account('rina', 'Planner');
  agus = await engine.account('agus', 'Mechanic');
  await engine.account('dedi', 'Mechanic');
  joko = await engine.account('joko', 'Mechanic');
  admin = await engine.account('yusuf', 'System_Admin');
  vehicleId = await insertVehicle();
  await insertModuleRow(dummyModule.row);
  await insertModuleRow(noTime.contract.row);
  await insertModuleRow(iconModule.contract.row);
});

afterAll(async () => {
  await engine.app.close();
});

describe('TASK-204 step time (REQ-ENG-012 to REQ-ENG-017)', () => {
  it('AC-ENG-007 opening does not start the clock; Start at 11:25 after a submit at 10:40 waited 45 min', async () => {
    const { spkId, stepIds } = await spkWith('10:00', ['Dummy', 'Dummy']);
    const [step1, step2] = stepIds as [number, number];
    await engine.at(clock, '2026-11-04 10:05');
    expect((await start('agus', spkId, step1)).status).toBe(200);
    await engine.at(clock, '2026-11-04 10:40');
    expect((await submitStep(engine, 'agus', spkId, step1, key())).status).toBe(200);

    await engine.at(clock, '2026-11-04 11:00');
    const opened = await workspace('agus', spkId, step2);
    expect(opened.allowedActions).toEqual(['start', 'startEarlier'] satisfies StepAction[]);
    expect(opened.step.startedAt).toBeNull();
    expect((await stepRow(step2)).started_at).toBeNull();

    await engine.at(clock, '2026-11-04 11:25');
    expect((await start('agus', spkId, step2)).status).toBe(200);
    const row = await stepRow(step2);
    expect(row.started_at?.toISOString()).toBe(wib('11:25').toISOString());
    expect(Number(row.assigned_to)).toBe(agus);
    expect(row.claimed_at?.toISOString()).toBe(wib('11:25').toISOString());
    const events = await eventsOf(step2);
    expect(events.map((e) => e.event)).toEqual(['Open', 'Start']);
    expect(events[0]?.at.toISOString()).toBe(wib('10:40').toISOString());
    expect(stepDurations(asTimeEvents(events), wib('11:30')).attempts[0]?.waitedSeconds).toBe(2700);
  });

  it('AC-ENG-008 worked 1 h 55 min and paused 1 h 00 min; Submit is refused while paused', async () => {
    const { spkId, stepIds } = await spkWith('10:40');
    const [step] = stepIds as [number];
    await engine.at(clock, '2026-11-04 11:25');
    expect((await start('agus', spkId, step)).status).toBe(200);
    await engine.at(clock, '2026-11-04 12:00');
    expect((await pause('agus', spkId, step, { reason: 'Break_Shift_End' })).status).toBe(200);
    await engine.at(clock, '2026-11-04 12:30');
    const refused = await submitStep(engine, 'agus', spkId, step, key());
    expect(refused.status).toBe(409);
    expect(await messageOf(refused)).toBe('Resume the step before you submit it.');
    await engine.at(clock, '2026-11-04 13:00');
    expect((await resume('agus', spkId, step)).status).toBe(200);
    await engine.at(clock, '2026-11-04 14:20');
    expect((await submitStep(engine, 'agus', spkId, step, key())).status).toBe(200);
    const row = await stepRow(step);
    expect(row.worked_seconds).toBe(6900);
    expect(row.paused_seconds).toBe(3600);
    expect((await eventsOf(step)).map((e) => [e.event, e.pause_reason])).toEqual([
      ['Open', null],
      ['Start', null],
      ['Pause', 'Break_Shift_End'],
      ['Resume', null],
      ['Submit', null],
    ]);
  });

  it('AC-ENG-009 a start from 14:22 at 14:40 is entered; 3 hours back or before the open is refused', async () => {
    const { spkId, stepIds } = await spkWith('14:20');
    const [step] = stepIds as [number];
    await engine.at(clock, '2026-11-04 14:40');
    const tooFar = await stepAction(
      engine,
      'agus',
      spkId,
      step,
      'start-earlier',
      {
        startedAt: iso('11:40'),
        reason: 'Forgot_Start',
      },
      key(),
    );
    expect(tooFar.status).toBe(400);
    expect(await messageOf(tooFar)).toBe('A step cannot start before it opened or was returned.');
    const beforeOpen = await stepAction(
      engine,
      'agus',
      spkId,
      step,
      'start-earlier',
      {
        startedAt: iso('14:19'),
        reason: 'Forgot_Start',
      },
      key(),
    );
    expect(beforeOpen.status).toBe(400);
    expect(await messageOf(beforeOpen)).toBe(
      'A step cannot start before it opened or was returned.',
    );

    const accepted = await stepAction(
      engine,
      'agus',
      spkId,
      step,
      'start-earlier',
      {
        startedAt: iso('14:22'),
        reason: 'Forgot_Start',
      },
      key(),
    );
    expect(accepted.status).toBe(200);
    const row = await stepRow(step);
    expect(row.start_entered).toBe(true);
    expect(row.started_at?.toISOString()).toBe(wib('14:22').toISOString());
    const startEvent = (await eventsOf(step)).find((e) => e.event === 'Start');
    expect(startEvent).toMatchObject({ entered_late: true, note: 'Forgot to press Start' });
    expect(startEvent?.recorded_at.toISOString()).toBe(wib('14:40').toISOString());
  });

  it('AC-ENG-009 three hours back is refused when the step opened earlier still', async () => {
    const { spkId, stepIds } = await spkWith('08:00');
    await engine.at(clock, '2026-11-04 14:40');
    const refused = await stepAction(
      engine,
      'agus',
      spkId,
      stepIds[0] ?? fail(),
      'start-earlier',
      {
        startedAt: iso('11:40'),
        reason: 'Forgot_Start',
      },
      key(),
    );
    expect(refused.status).toBe(400);
    expect(await messageOf(refused)).toBe('You can start at most 2 hours back.');
  });

  it('AC-ENG-010 a module without work time is claimed by its first action and submitted without Start', async () => {
    const { spkId, stepIds } = await spkWith('13:00', ['No_Time']);
    const [step] = stepIds as [number];
    await engine.at(clock, '2026-11-04 13:20');
    const actor = await actorOf('joko');
    await unitOfWork.run(async (gateways) => {
      const spk = (await gateways.steps.lockSpk(spkId)) ?? fail();
      const steps = await gateways.steps.lockSteps(spkId);
      await service.firstActionIn(gateways, actor, spk, steps, step);
    });
    let row = await stepRow(step);
    expect(row.status).toBe('In_Progress');
    expect(Number(row.assigned_to)).toBe(joko);
    expect(row.started_at).toBeNull();
    // DEC-157 [1]: the holder of an untracked In_Progress step may release it.
    expect((await workspace('joko', spkId, step)).allowedActions).toEqual(['submit', 'release']);

    // REQ-ENG-017: every save calls it; a second call changes nothing.
    await unitOfWork.run(async (gateways) => {
      const spk = (await gateways.steps.lockSpk(spkId)) ?? fail();
      const steps = await gateways.steps.lockSteps(spkId);
      await service.firstActionIn(gateways, actor, spk, steps, step);
    });

    await engine.at(clock, '2026-11-04 13:45');
    expect((await submitStep(engine, 'joko', spkId, step, key())).status).toBe(200);
    row = await stepRow(step);
    expect(row.worked_seconds).toBeNull();
    expect(row.paused_seconds).toBeNull();
    const events = await eventsOf(step);
    expect(
      events.map((e) => [e.event, e.at.toISOString(), e.actor_id && Number(e.actor_id)]),
    ).toEqual([
      ['Open', wib('13:00').toISOString(), null],
      ['Submit', wib('13:45').toISOString(), joko],
    ]);
  });

  it('REQ-ENG-015 a returned step needs Start again and waits from the Return', async () => {
    const { spkId, stepIds } = await spkWith('08:00');
    const [step] = stepIds as [number];
    await testPool().query(`UPDATE spk_assignments SET attempt_no = 2 WHERE id = $1`, [step]);
    await testPool().query(
      `INSERT INTO step_time_events (assignment_id, attempt_no, event, at, recorded_at) VALUES ($1, 2, 'Return', $2, $2)`,
      [step, wib('15:00')],
    );
    await engine.at(clock, '2026-11-04 15:30');
    expect((await start('agus', spkId, step)).status).toBe(200);
    const events = asTimeEvents(await eventsOf(step));
    expect(events.at(-1)).toMatchObject({ event: 'Start', attemptNo: 2 });
    expect(stepDurations(events, wib('15:40')).attempts.at(-1)?.waitedSeconds).toBe(1800);
  });

  it('DEC-152 T7 runs on the first Start of an Active SPK', async () => {
    const { spkId, stepIds } = await spkWith('09:00', ['Dummy'], 'Active');
    await engine.at(clock, '2026-11-04 09:30');
    expect((await start('agus', spkId, stepIds[0] ?? fail())).status).toBe(200);
    const spk = await spkRow(spkId);
    expect(spk.status).toBe('In_Progress');
    expect(spk.started_at?.toISOString()).toBe(wib('09:30').toISOString());
    const { rows } = await testPool().query(
      `SELECT 1 FROM audit_logs WHERE entity = 'spk' AND entity_id = $1 AND action = 'start'`,
      [spkId],
    );
    expect(rows).toHaveLength(1);
  });

  it('REQ-ENG-012 submit from Open is refused for a step that tracks work time', async () => {
    const { spkId, stepIds } = await spkWith('09:00');
    const refused = await submitStep(engine, 'agus', spkId, stepIds[0] ?? fail(), key());
    expect(refused.status).toBe(409);
    expect(await messageOf(refused)).toBe('Press Start before you submit this step.');
    expect((await stepRow(stepIds[0] ?? fail())).status).toBe('Open');
    expect((await eventsOf(stepIds[0] ?? fail())).map((e) => e.event)).toEqual(['Open']);
  });

  it('REQ-ENG-013 a second Resume is 409 and writes nothing; Change_Request is not a user reason', async () => {
    const { spkId, stepIds } = await spkWith('09:00');
    const [step] = stepIds as [number];
    await engine.at(clock, '2026-11-04 09:10');
    await start('agus', spkId, step);
    const asUser = await pause('agus', spkId, step, { reason: 'Change_Request' });
    expect(asUser.status).toBe(400);
    await pause('agus', spkId, step, { reason: 'Waiting_Parts' });
    expect((await resume('agus', spkId, step)).status).toBe(200);
    const again = await resume('agus', spkId, step);
    expect(again.status).toBe(409);
    expect(await messageOf(again)).toBe('This step is not paused.');
    expect((await eventsOf(step)).filter((e) => e.event === 'Resume')).toHaveLength(1);
  });

  it('REQ-ENG-013 a change request pauses the running step as System and its decision resumes it', async () => {
    const { spkId, stepIds } = await spkWith('09:00');
    const [step] = stepIds as [number];
    await engine.at(clock, '2026-11-04 09:10');
    await start('agus', spkId, step);
    await engine.at(clock, '2026-11-04 10:00');
    await inLockedSpk(spkId, (gateways, spk, steps) =>
      service.pauseForChangeRequestIn(gateways, spk, steps),
    );
    await engine.at(clock, '2026-11-04 11:00');
    await inLockedSpk(spkId, (gateways, spk, steps) =>
      service.resumeAfterDecisionIn(gateways, spk, steps),
    );
    const tail = (await eventsOf(step)).slice(-2);
    expect(tail.map((e) => [e.event, e.pause_reason, e.actor_id])).toEqual([
      ['Pause', 'Change_Request', null],
      ['Resume', null, null],
    ]);
  });

  it("REQ-ENG-013 the decision leaves an executor's own pause, and a step without work time gets no event", async () => {
    const { spkId, stepIds } = await spkWith('09:00');
    const [step] = stepIds as [number];
    await engine.at(clock, '2026-11-04 09:10');
    await start('agus', spkId, step);
    await pause('agus', spkId, step, { reason: 'Waiting_Vehicle' });
    await inLockedSpk(spkId, (gateways, spk, steps) =>
      service.pauseForChangeRequestIn(gateways, spk, steps),
    );
    await inLockedSpk(spkId, (gateways, spk, steps) =>
      service.resumeAfterDecisionIn(gateways, spk, steps),
    );
    expect((await eventsOf(step)).map((e) => e.event)).toEqual(['Open', 'Start', 'Pause']);

    const untracked = await spkWith('09:00', ['No_Time']);
    await inLockedSpk(untracked.spkId, (gateways, spk, steps) =>
      service.pauseForChangeRequestIn(gateways, spk, steps),
    );
    expect((await eventsOf(untracked.stepIds[0] ?? fail())).map((e) => e.event)).toEqual(['Open']);
  });

  it('REQ-ENG-013 a change request pause in parallel with a Resume ends with one consistent last event', async () => {
    const { spkId, stepIds } = await spkWith('09:00');
    const [step] = stepIds as [number];
    await engine.at(clock, '2026-11-04 09:10');
    await start('agus', spkId, step);
    await pause('agus', spkId, step, { reason: 'Waiting_Parts' });
    await Promise.all([
      resume('agus', spkId, step),
      inLockedSpk(spkId, (gateways, spk, steps) =>
        service.pauseForChangeRequestIn(gateways, spk, steps),
      ),
    ]);
    const events = await eventsOf(step);
    const pauseOrResume = events.filter((e) => e.event === 'Pause' || e.event === 'Resume');
    for (let i = 1; i < pauseOrResume.length; i += 1) {
      expect(pauseOrResume[i]?.event).not.toBe(pauseOrResume[i - 1]?.event);
    }
  });

  it('DEC-153 another executor is refused on a claimed step', async () => {
    const { spkId, stepIds } = await spkWith('09:00');
    await engine.at(clock, '2026-11-04 09:10');
    await start('agus', spkId, stepIds[0] ?? fail());
    const refused = await pause('dedi', spkId, stepIds[0] ?? fail(), { reason: 'Waiting_Parts' });
    expect(refused.status).toBe(403);
    expect(await messageOf(refused)).toMatch(/^This step is assigned to .+\.$/);
    expect((await workspace('dedi', spkId, stepIds[0] ?? fail())).allowedActions).toEqual([]);
  });

  it('DEC-153 two Starts in parallel: one 200, one 409, one Start event', async () => {
    const { spkId, stepIds } = await spkWith('09:00');
    await engine.at(clock, '2026-11-04 09:10');
    const answers = await Promise.all([
      start('agus', spkId, stepIds[0] ?? fail()),
      start('agus', spkId, stepIds[0] ?? fail()),
    ]);
    expect(answers.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await eventsOf(stepIds[0] ?? fail())).filter((e) => e.event === 'Start')).toHaveLength(
      1,
    );
  });

  it('DEC-153 a Start in parallel with a submit never leaves a Submit without a Start', async () => {
    const { spkId, stepIds } = await spkWith('09:00');
    await engine.at(clock, '2026-11-04 09:10');
    await Promise.all([
      start('agus', spkId, stepIds[0] ?? fail()),
      submitStep(engine, 'agus', spkId, stepIds[0] ?? fail(), key()),
    ]);
    const kinds = (await eventsOf(stepIds[0] ?? fail())).map((e) => e.event);
    if (kinds.includes('Submit'))
      expect(kinds.indexOf('Start')).toBeLessThan(kinds.indexOf('Submit'));
  });

  it('T8 Pending_Amendment refuses Start with 409', async () => {
    const { spkId, stepIds } = await spkWith('09:00', ['Dummy'], 'Pending_Amendment');
    const refused = await start('agus', spkId, stepIds[0] ?? fail());
    expect(refused.status).toBe(409);
    expect(await messageOf(refused)).toBe('The steps of this SPK cannot be submitted now.');
  });

  describe('REQ-ENG-016 offline phone time and the external workshop', () => {
    it('REQ-ENG-016 a correct clock queued two hours is stored at its time, recorded late, not flagged', async () => {
      const { spkId, stepIds } = await spkWith('08:00');
      await engine.at(clock, '2026-11-04 12:00');
      const response = await start('agus', spkId, stepIds[0] ?? fail(), {
        at: iso('10:00'),
        deviceNow: iso('12:00'),
        onBehalfOf: 'Bengkel Maju',
      });
      expect(response.status).toBe(200);
      const event =
        (await eventsOf(stepIds[0] ?? fail())).find((e) => e.event === 'Start') ?? fail();
      expect(event.at.toISOString()).toBe(wib('10:00').toISOString());
      expect(event.recorded_at.toISOString()).toBe(wib('12:00').toISOString());
      expect(event).toMatchObject({ clock_flag: false, on_behalf_of: 'Bengkel Maju' });
      expect((await stepRow(stepIds[0] ?? fail())).started_at?.toISOString()).toBe(
        wib('10:00').toISOString(),
      );
    });

    it('REQ-ENG-016 a phone clock 15 minutes off is flagged', async () => {
      const { spkId, stepIds } = await spkWith('08:00');
      await engine.at(clock, '2026-11-04 12:00');
      await start('agus', spkId, stepIds[0] ?? fail(), {
        at: iso('11:45'),
        deviceNow: iso('11:45'),
      });
      expect(
        (await eventsOf(stepIds[0] ?? fail())).find((e) => e.event === 'Start')?.clock_flag,
      ).toBe(true);
    });

    it('REQ-ENG-016 a time in the future is stored as the server time and flagged', async () => {
      const { spkId, stepIds } = await spkWith('08:00');
      await engine.at(clock, '2026-11-04 12:00');
      await start('agus', spkId, stepIds[0] ?? fail(), {
        at: iso('12:30'),
        deviceNow: iso('12:30'),
      });
      const event =
        (await eventsOf(stepIds[0] ?? fail())).find((e) => e.event === 'Start') ?? fail();
      expect(event.at.toISOString()).toBe(wib('12:00').toISOString());
      expect(event.clock_flag).toBe(true);
    });

    it("REQ-ENG-016 a time before the step's last event is refused", async () => {
      const { spkId, stepIds } = await spkWith('11:00');
      await engine.at(clock, '2026-11-04 12:00');
      const refused = await start('agus', spkId, stepIds[0] ?? fail(), {
        at: iso('10:30'),
        deviceNow: iso('12:00'),
      });
      expect(refused.status).toBe(400);
      expect(await messageOf(refused)).toBe("This time is before the step's last event.");
    });

    it('REQ-ENG-016 an offline replay with the same key writes one event', async () => {
      const { spkId, stepIds } = await spkWith('08:00');
      await engine.at(clock, '2026-11-04 12:00');
      const body = { at: iso('11:00'), deviceNow: iso('12:00') };
      const k = key();
      expect((await start('agus', spkId, stepIds[0] ?? fail(), body, k)).status).toBe(200);
      expect((await start('agus', spkId, stepIds[0] ?? fail(), body, k)).status).toBe(200);
      expect(
        (await eventsOf(stepIds[0] ?? fail())).filter((e) => e.event === 'Start'),
      ).toHaveLength(1);
    });

    it('REQ-ENG-016 an offline submit opens the next step at its own time', async () => {
      const { spkId, stepIds } = await spkWith('08:00', ['Dummy', 'Dummy']);
      await engine.at(clock, '2026-11-04 08:30');
      await start('agus', spkId, stepIds[0] ?? fail());
      await engine.at(clock, '2026-11-04 12:00');
      const response = await fetch(`${engine.baseUrl}/spks/${spkId}/steps/${stepIds[0]}/submit`, {
        method: 'POST',
        headers: {
          ...engine.auth('agus'),
          'Content-Type': 'application/json',
          'Idempotency-Key': key(),
        },
        body: JSON.stringify({ fileIds: [], at: iso('10:00'), deviceNow: iso('12:00') }),
      });
      expect(response.status).toBe(200);
      expect((await stepRow(stepIds[0] ?? fail())).submitted_at?.toISOString()).toBe(
        wib('10:00').toISOString(),
      );
      expect((await stepRow(stepIds[1] ?? fail())).opened_at?.toISOString()).toBe(
        wib('10:00').toISOString(),
      );
      expect((await eventsOf(stepIds[1] ?? fail()))[0]?.at.toISOString()).toBe(
        wib('10:00').toISOString(),
      );
    });
  });

  describe('REQ-ENG-014 System Admin time correction', () => {
    const correct = (who: string, spkId: number, stepId: number, body: unknown, k = key()) =>
      stepAction(engine, who, spkId, stepId, 'time-corrections', body, k);

    it('REQ-ENG-014 the correction keeps the event, follows started_at, is audited, and never moves the SPK start', async () => {
      const { spkId, stepIds } = await spkWith('09:00', ['Dummy'], 'Active');
      const [step] = stepIds as [number];
      await engine.at(clock, '2026-11-04 09:10');
      await start('agus', spkId, step);
      const startId = Number((await eventsOf(step)).find((e) => e.event === 'Start')?.id);
      await engine.at(clock, '2026-11-04 12:00');
      const response = await correct('yusuf', spkId, step, {
        eventId: startId,
        newAt: iso('09:05'),
        reason: 'Mechanic started on the hour',
      });
      expect(response.status).toBe(200);
      const original = (await eventsOf(step)).find((e) => e.event === 'Start') ?? fail();
      expect(original.at.toISOString()).toBe(wib('09:10').toISOString());
      const { rows } = await testPool().query<{ old_at: Date; new_at: Date; corrected_by: string }>(
        `SELECT old_at, new_at, corrected_by FROM step_time_corrections WHERE event_id = $1`,
        [startId],
      );
      expect(rows[0]?.old_at.toISOString()).toBe(wib('09:10').toISOString());
      expect(rows[0]?.new_at.toISOString()).toBe(wib('09:05').toISOString());
      expect(Number(rows[0]?.corrected_by)).toBe(admin);
      expect((await stepRow(step)).started_at?.toISOString()).toBe(wib('09:05').toISOString());
      expect((await spkRow(spkId)).started_at?.toISOString()).toBe(wib('09:10').toISOString());
      const { rows: audit } = await testPool().query<{
        before: unknown;
        after: unknown;
        reason: string | null;
      }>(
        `SELECT before, after, reason FROM audit_logs WHERE entity = 'spk_assignment' AND entity_id = $1
         AND action = 'step_time_correct'`,
        [step],
      );
      expect(audit).toHaveLength(1);
      expect(JSON.stringify(audit[0])).toContain('Mechanic started on the hour');
    });

    it('REQ-ENG-014 a submitted step is counted again; a time across attempts is refused', async () => {
      const { spkId, stepIds } = await spkWith('09:00');
      const [step] = stepIds as [number];
      await engine.at(clock, '2026-11-04 09:00');
      await start('agus', spkId, step);
      await engine.at(clock, '2026-11-04 10:00');
      await submitStep(engine, 'agus', spkId, step, key());
      expect((await stepRow(step)).worked_seconds).toBe(3600);
      const submitId = Number((await eventsOf(step)).find((e) => e.event === 'Submit')?.id);
      await engine.at(clock, '2026-11-04 12:00');
      expect(
        (
          await correct('yusuf', spkId, step, {
            eventId: submitId,
            newAt: iso('09:30'),
            reason: 'Typo',
          })
        ).status,
      ).toBe(200);
      expect((await stepRow(step)).worked_seconds).toBe(1800);

      await testPool().query(`UPDATE spk_assignments SET attempt_no = 2 WHERE id = $1`, [step]);
      await testPool().query(
        `INSERT INTO step_time_events (assignment_id, attempt_no, event, at, recorded_at) VALUES ($1, 2, 'Return', $2, $2)`,
        [step, wib('11:00')],
      );
      const across = await correct('yusuf', spkId, step, {
        eventId: submitId,
        newAt: iso('11:30'),
        reason: 'x',
      });
      expect(across.status).toBe(400);
    });

    it('REQ-ENG-014 a correction while a later attempt runs never caches a running figure', async () => {
      const { spkId, stepIds } = await spkWith('09:00', ['Dummy', 'Dummy']);
      const step = stepIds[0] ?? fail();
      await engine.at(clock, '2026-11-04 09:00');
      await start('agus', spkId, step);
      await engine.at(clock, '2026-11-04 10:00');
      await submitStep(engine, 'agus', spkId, step, key());
      expect((await stepRow(step)).worked_seconds).toBe(3600);
      // TASK-205 returns it: attempt 2 opens at 10:30 and is started at 11:00.
      await testPool().query(
        `UPDATE spk_assignments SET attempt_no = 2, status = 'Open' WHERE id = $1`,
        [step],
      );
      await testPool().query(
        `INSERT INTO step_time_events (assignment_id, attempt_no, event, at, recorded_at) VALUES ($1, 2, 'Return', $2, $2)`,
        [step, wib('10:30')],
      );
      await engine.at(clock, '2026-11-04 11:00');
      expect((await start('agus', spkId, step)).status).toBe(200);
      const firstStart = Number(
        (await eventsOf(step)).find((e) => e.event === 'Start' && e.attempt_no === 1)?.id,
      );
      await engine.at(clock, '2026-11-04 12:00');
      expect(
        (
          await correct('yusuf', spkId, step, {
            eventId: firstStart,
            newAt: iso('09:30'),
            reason: 'Late',
          })
        ).status,
      ).toBe(200);
      // Not attempt 1 corrected plus a running attempt 2 (1800 + 3600): the cache waits for the next Submit.
      expect((await stepRow(step)).worked_seconds).toBe(3600);
    });

    it('REQ-ENG-014 DEC-152 a Mechanic cannot correct a time', async () => {
      const { spkId, stepIds } = await spkWith('09:00');
      await engine.at(clock, '2026-11-04 09:10');
      await start('agus', spkId, stepIds[0] ?? fail());
      const startId = Number(
        (await eventsOf(stepIds[0] ?? fail())).find((e) => e.event === 'Start')?.id,
      );
      const refused = await correct('agus', spkId, stepIds[0] ?? fail(), {
        eventId: startId,
        newAt: iso('09:05'),
        reason: 'x',
      });
      expect(refused.status).toBe(403);
    });

    it('REQ-ENG-014 a correction in parallel with a submit: both finish and the recount includes it', async () => {
      const { spkId, stepIds } = await spkWith('09:00');
      const [step] = stepIds as [number];
      await engine.at(clock, '2026-11-04 09:00');
      await start('agus', spkId, step);
      const startId = Number((await eventsOf(step)).find((e) => e.event === 'Start')?.id);
      await engine.at(clock, '2026-11-04 10:00');
      const answers = await Promise.all([
        submitStep(engine, 'agus', spkId, step, key()),
        correct('yusuf', spkId, step, {
          eventId: startId,
          newAt: iso('09:30'),
          reason: 'Late start',
        }),
      ]);
      expect(answers.map((r) => r.status)).toEqual([200, 200]);
      expect((await stepRow(step)).worked_seconds).toBe(1800);
    });
  });

  it('NFR-02 every step time action writes its audit record', async () => {
    const { spkId, stepIds } = await spkWith('09:00');
    const [step] = stepIds as [number];
    await engine.at(clock, '2026-11-04 09:10');
    await start('agus', spkId, step);
    await pause('agus', spkId, step, { reason: 'Other', note: 'Hujan' });
    await resume('agus', spkId, step);
    const { rows } = await testPool().query<{ action: string }>(
      `SELECT action FROM audit_logs WHERE entity = 'spk_assignment' AND entity_id = $1 ORDER BY id`,
      [step],
    );
    expect(rows.map((r) => r.action)).toEqual(['step_start', 'step_pause', 'step_resume']);
  });
});

/** The actor of a signed-in test account, as the guard would build it. */
async function actorOf(key: string) {
  const response = await fetch(`${engine.baseUrl}/me`, { headers: engine.auth(key) });
  const me = (await response.json()) as {
    user: { id: number; role: string };
    capabilities: string[];
  };
  return {
    user: { ...me.user },
    capabilities: new Set(me.capabilities),
    systemMode: 'Live',
  } as unknown as Parameters<StepTimeService['firstActionIn']>[1];
}

type Locked = Parameters<StepTimeService['pauseForChangeRequestIn']>;

/** Runs a change request's step time function on the SPK and steps it has locked (TASK-611). */
function inLockedSpk(
  spkId: number,
  fn: (gateways: Locked[0], spk: Locked[1], steps: Locked[2]) => Promise<void>,
): Promise<void> {
  return unitOfWork.run(async (gateways) => {
    const spk = (await gateways.steps.lockSpk(spkId)) ?? fail();
    const steps = await gateways.steps.lockSteps(spkId);
    await fn(gateways, spk, steps);
  });
}

describe('TASK-206 claims in the audit record (REQ-ENG-011, DEC-156, DEC-157 [6])', () => {
  const auditAfter = async (stepId: number, action: string) =>
    (
      await testPool().query<{ after: { assignedTo?: unknown } }>(
        `SELECT after FROM audit_logs WHERE entity = 'spk_assignment' AND entity_id = $1
           AND action = $2 ORDER BY id DESC LIMIT 1`,
        [stepId, action],
      )
    ).rows[0]?.after ?? fail();

  it('DEC-157 [6] a Start of an unassigned step records the claim in step_start', async () => {
    const { spkId, stepIds } = await spkWith('13:00');
    const [step] = stepIds as [number];
    await engine.at(clock, '2026-11-04 13:05');
    expect((await start('agus', spkId, step)).status).toBe(200);
    expect((await auditAfter(step, 'step_start')).assignedTo).toEqual({
      before: null,
      after: { id: agus, name: expect.any(String) },
    });
  });

  it('DEC-157 [6] a Resume of an unassigned paused step claims it at the Resume time and records it', async () => {
    const { spkId, stepIds } = await spkWith('13:00');
    const [step] = stepIds as [number];
    await engine.at(clock, '2026-11-04 13:05');
    expect((await start('agus', spkId, step)).status).toBe(200);
    await engine.at(clock, '2026-11-04 13:10');
    expect((await pause('agus', spkId, step, { reason: 'Break_Shift_End' })).status).toBe(200);
    // Released, as TASK-206's release leaves it.
    await testPool().query(
      `UPDATE spk_assignments SET assigned_to = NULL, claimed_at = NULL WHERE id = $1`,
      [step],
    );
    await engine.at(clock, '2026-11-04 13:20');
    expect((await resume('joko', spkId, step)).status).toBe(200);
    const row = await stepRow(step);
    expect(Number(row.assigned_to)).toBe(joko);
    expect(row.claimed_at?.toISOString()).toBe(wib('13:20').toISOString());
    expect((await auditAfter(step, 'step_resume')).assignedTo).toEqual({
      before: null,
      after: { id: joko, name: expect.any(String) },
    });
    // A Start of a step that is already held records no claim.
    expect((await auditAfter(step, 'step_pause')).assignedTo).toBeUndefined();
  });
});

describe('REQ-ENG-008 DEC-170 the module icon of a step', () => {
  it('REQ-ENG-008 the step workspace and the SPK detail return the registry icon', async () => {
    const { spkId, stepIds } = await spkWith('10:00', ['Icon_Step']);
    const [step] = stepIds as [number];
    expect((await workspace('agus', spkId, step)).step.icon).toBe('wrench');
    expect((await detail('rina', spkId)).steps[0]?.icon).toBe('wrench');
    // A module row without an icon answers null; the web shows the generic grid.
    const plain = await spkWith('10:00', ['Dummy']);
    const [plainStep] = plain.stepIds as [number];
    expect((await workspace('agus', plain.spkId, plainStep)).step.icon).toBeNull();
  });
});
