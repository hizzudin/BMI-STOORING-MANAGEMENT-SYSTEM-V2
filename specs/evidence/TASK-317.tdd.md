# TASK-317 Refuse dates that do not exist

REQ-IAM-008, REQ-INV-004, REQ-IAM-007; FLW-AM-06, FLW-WHM-03, FLW-SA-06; DEC-118, DEC-131, RSK-08, NFR-14. High tier (INV).

Branch `feat/phase3-task317-impossible-dates` from `main` aed3442. Plan `docs/superpowers/plans/2026-12-15-task317-impossible-dates.md`, approved by the owner on 2026-12-15 with "Ya, setujui", with the end time of Planner approval. No migration, no new permission, no DEC, no change of the look.

## What was wrong

A date that does not exist, such as 31/11, has no value in the browser although its text stays in the field. Three older screens read that as an empty field.

| Place | Before | Now |
| --- | --- | --- |
| Planner approval, End time | Switched on **without an end time** (RSK-08) | "Give the end time as a date and time." and no request |
| Goods Receipt, Expiry | Saved and posted without an expiry date | "Enter the expiry date as a date." at the field, for Save draft and Post receipt |
| Audit log, From and To | Fell back to the date of the server, without a word | "Enter a date from 2000 to 2100.", no request, Export off, the other end stays |
| Audit log API and export, `from=2026-13-01` | 500 | 400 with the same sentence |

An optional date that is emptied is still no date.

## What was built

- `apps/web/components/kit/date-field.ts`: one way to read a date or datetime-local field, taken from the stock card of TASK-304. The stock card uses it too, with no changed expectation in its tests.
- `packages/shared/src/schemas/wib-day.ts`: the day rule of the stock card, now also for the Audit log query and its export. A day outside 2000 to 2100 is refused there as well. The sentence "Enter a date as YYYY-MM-DD." became the shared one. The OpenAPI file follows.

## TDD (RED, then GREEN)

| Part | RED | GREEN |
| --- | --- | --- |
| `dateField` | Module missing | 4 passed |
| Planner approval, Change and Switch on | 2 of 2: the panel had closed, the approval was sent | passed |
| Receipt expiry, Save draft and Post receipt | 2 of 2: the field was not marked | passed |
| Audit log page | No sentence | passed |
| Shared query, page and export | 5 failed | shared 26 passed |
| Audit log API, page and export | 2 of 2: 500 instead of 400 | audit and stock card integration 24 passed |

The steps in the three journeys were written after the code. They type 31 November with real keys, check that the browser has `badInput`, and work in either order of day and month. In Planner approval one is typed into the empty field and sent with Enter, without leaving it.

## Gates (local)

| Gate | Result |
| --- | --- |
| typecheck, lint, format, layers, secrets, client, coverage | OK |
| unit and component | shared 609, API 400, web 584, all passed |
| API integration | 857 passed, 2 failed, 1 skipped. BR-10 `identity-schema` and NFR-14 `real-transactions` are known local-only failures |
| E2E, full | 64 passed (database session in UTC) |

## Screens

Production build, 1440 x 900: Planner approval, New Goods Receipt and Audit log, each with 31/11/2026 typed and its sentence shown. The sentences use the places that each screen already had for a refusal, so no artboard changes. Screenshots: `.data/task317-qa/` (not in the repository). The temporary script was not committed.

## Rulings made while building

- The tests of all four places were written and seen to fail together, then one commit holds the fix, instead of a commit per place: the places share the helper and the schema.
- On the Audit log the rows of the last right filter stay visible under the sentence, as they already did for a From after the To.
- A From after the To on the Audit log is now refused before the request, with the same sentence as from the server.

## Not verified

- Other browsers than Chromium. Firefox and Safari set `badInput` by the same standard, but were not run.
- BR-10 and NFR-14 locally; they pass in CI.

## Independent review (ADR-0002)

Pending.
