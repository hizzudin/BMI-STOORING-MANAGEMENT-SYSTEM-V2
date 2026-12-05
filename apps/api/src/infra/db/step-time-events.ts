import type { PauseReason, Role, TimeEventKind } from '@bmi/shared';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { effectiveAt } from '../../core/steps/step-time.js';
import type { StepTimeFacts, StoredTimeEvent, TimePerson } from '../../ports/engine.js';
import {
  spkAssignments,
  stepTimeCorrections,
  stepTimeEvents,
  userRoles,
  users,
} from './schema/index.js';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { DbTransaction } from './unit-of-work.js';

/** A transaction, or the pool for reads outside one. */
type Db = NodePgDatabase | DbTransaction;

/**
 * TASK-204, specs/design.md 5.28: the step time log as the engine and the SPK detail read it. Every
 * writer holds the SPK row lock first (DEC-153 review 4); the order of events is their id.
 */

/** The Open event of these steps, at their current attempt (DEC-153 review 16); actor NULL. */
export async function insertOpenEvents(
  db: Db,
  stepIds: readonly number[],
  at: Date,
): Promise<void> {
  if (stepIds.length === 0) return;
  const rows = await db
    .select({ id: spkAssignments.id, attemptNo: spkAssignments.attemptNo })
    .from(spkAssignments)
    .where(inArray(spkAssignments.id, [...stepIds]));
  if (rows.length === 0) return;
  await db.insert(stepTimeEvents).values(
    rows.map((row) => ({
      assignmentId: row.id,
      attemptNo: row.attemptNo,
      event: 'Open',
      at,
      recordedAt: at,
    })),
  );
}

async function people(db: Db, ids: readonly number[]): Promise<Map<number, TimePerson>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await db
    .select({ id: users.id, name: users.name, role: userRoles.role })
    .from(users)
    .leftJoin(userRoles, eq(userRoles.userId, users.id))
    .where(inArray(users.id, unique));
  return new Map(rows.map((row) => [row.id, { name: row.name, role: row.role as Role | null }]));
}

/** Every event of these steps with its corrections and effective time, by attempt then id. */
export async function readStepEvents(
  db: Db,
  stepIds: readonly number[],
): Promise<StoredTimeEvent[]> {
  if (stepIds.length === 0) return [];
  const events = await db
    .select()
    .from(stepTimeEvents)
    .where(inArray(stepTimeEvents.assignmentId, [...stepIds]))
    .orderBy(
      asc(stepTimeEvents.assignmentId),
      asc(stepTimeEvents.attemptNo),
      asc(stepTimeEvents.id),
    );
  const corrections =
    events.length === 0
      ? []
      : await db
          .select()
          .from(stepTimeCorrections)
          .where(
            inArray(
              stepTimeCorrections.eventId,
              events.map((e) => e.id),
            ),
          )
          .orderBy(asc(stepTimeCorrections.id));
  const who = await people(db, [
    ...events.flatMap((e) => (e.actorId === null ? [] : [e.actorId])),
    ...corrections.map((c) => c.correctedBy),
  ]);
  return events.map((e) => {
    const own = corrections
      .filter((c) => c.eventId === e.id)
      .map((c) => ({
        id: c.id,
        oldAt: c.oldAt,
        newAt: c.newAt,
        reason: c.reason,
        correctedBy: who.get(c.correctedBy) ?? { name: '', role: null },
        correctedAt: c.correctedAt,
      }));
    return {
      id: e.id,
      stepId: e.assignmentId,
      attemptNo: e.attemptNo,
      event: e.event as TimeEventKind,
      at: effectiveAt(e.at, own),
      eventAt: e.at,
      recordedAt: e.recordedAt,
      pauseReason: e.pauseReason as PauseReason | null,
      note: e.note,
      enteredLate: e.enteredLate,
      clockFlag: e.clockFlag,
      actorId: e.actorId,
      actor: e.actorId === null ? null : (who.get(e.actorId) ?? null),
      onBehalfOf: e.onBehalfOf,
      corrections: own,
    };
  });
}

/** Paused (the last Pause or Resume of the current attempt, by id) and whether any time exists. */
export async function readStepTimeFacts(
  db: Db,
  stepIds: readonly number[],
): Promise<Map<number, StepTimeFacts>> {
  const facts = new Map<number, StepTimeFacts>();
  if (stepIds.length === 0) return facts;
  const lastPause = await db
    .selectDistinctOn([stepTimeEvents.assignmentId], {
      stepId: stepTimeEvents.assignmentId,
      event: stepTimeEvents.event,
      at: stepTimeEvents.at,
      reason: stepTimeEvents.pauseReason,
      note: stepTimeEvents.note,
    })
    .from(stepTimeEvents)
    .innerJoin(
      spkAssignments,
      and(
        eq(spkAssignments.id, stepTimeEvents.assignmentId),
        eq(spkAssignments.attemptNo, stepTimeEvents.attemptNo),
      ),
    )
    .where(
      and(
        inArray(stepTimeEvents.assignmentId, [...stepIds]),
        inArray(stepTimeEvents.event, ['Pause', 'Resume']),
      ),
    )
    .orderBy(asc(stepTimeEvents.assignmentId), sql`${stepTimeEvents.id} DESC`);
  const timed = await db
    .selectDistinct({ stepId: stepTimeEvents.assignmentId })
    .from(stepTimeEvents)
    .where(
      and(
        inArray(stepTimeEvents.assignmentId, [...stepIds]),
        inArray(stepTimeEvents.event, ['Start', 'Pause', 'Resume', 'Submit']),
      ),
    );
  const hasTime = new Set(timed.map((row) => row.stepId));
  for (const id of stepIds) {
    const last = lastPause.find((row) => row.stepId === id);
    const paused = last?.event === 'Pause';
    facts.set(id, {
      paused,
      pausedAt: paused ? last.at : null,
      pauseReason: paused ? (last.reason as PauseReason | null) : null,
      pauseNote: paused ? last.note : null,
      hasTimeEvents: hasTime.has(id),
    });
  }
  return facts;
}
