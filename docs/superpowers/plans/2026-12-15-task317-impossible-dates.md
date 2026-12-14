# TASK-317 Refuse dates that do not exist: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A date or time that does not exist, such as 31/11, is refused with a sentence wherever an empty date has a meaning of its own.

**Architecture:** A native date field with an impossible date has the value `''` and `validity.badInput`. One shared helper, taken from `PeriodFields` of TASK-304, turns that into a text that every date check refuses, so each screen keeps its own checks and sentences. The query of the Audit log takes the day rule of the stock card.

**Tech Stack:** React, Zod, Vitest, Playwright.

**Spec:** REQ-INV-004 (expiry of a receipt line), REQ-IAM-007 and DEC-131 (filters of the Audit log), REQ-IAM-008, DEC-118 and RSK-08 (end time of Planner approval), C-34 (one sentence), NFR-14. Finding I-1 of `specs/evidence/TASK-304.tdd.md`. No rule changes, so no DEC and no PRD version.

## Where it goes wrong today (read from the code)

| Place | An impossible date becomes | Effect |
| --- | --- | --- |
| Planner approval, End time | no end time | Planners keep the right to approve until someone switches it off (RSK-08) |
| Goods Receipt, Expiry date of a line | no expiry date | The line is saved and posted without it; a posted receipt is never edited |
| Audit log, From and To | the default range | List and export cover other days than the field shows |
| API of the Audit log, `2026-13-01` | passes the check | 500 in place of 400 |

## Global constraints

- Clearing an optional date still works: an emptied field has `badInput` false.
- No change to the look of a screen, no new control, no migration, no new dependency.
- Files are staged by name; commits name TASK-317 and the rule IDs. One test command at a time.

## Success criteria

- Each of the four places has a test that failed first.
- Real key presses in Chromium prove the three screens, in either order of day and month.
- The stock card tests of TASK-304 pass without a changed expectation.

## Review focus

1. The impossible date is typed into an empty field: the browser sends no change, so leaving the field tells (Task 1).
2. An impossible date is corrected or cleared: the sentence goes and the right value is sent (Tasks 1 to 4).
3. Only one end of the Audit log filter is impossible: no request, the other end stays (Task 4).
4. Export of the Audit log while a date is impossible: off (Task 4).
5. Enter in the End time, without leaving the field first: no request (Task 2).

## File structure

- Create `apps/web/components/kit/date-field.ts`: the helper. Test `date-field.test.tsx` beside it.
- Modify `apps/web/components/inventory/{PeriodFields,CheckedField}.tsx`, `apps/web/components/access/{PlannerApprovalCard,AuditLog}.tsx`.
- Modify `packages/shared/src/schemas/{stock-cards,audit}.ts`; create `packages/shared/src/schemas/wib-day.ts` for the shared rule.
- Move `overTyped` from `apps/web/e2e/inventory-flw-whm-04.spec.ts` to `apps/web/e2e/date-helpers.ts`.

---

### Task 1: One way to read a date field

**Interfaces:** Produces `IMPOSSIBLE_DATE: 'impossible'` and `dateField(value: string, onValue: (value: string) => void)`, which returns `value`, `onChange`, `onBlur` and `onKeyDown` for an `<input>`. `onValue` gets the date, `''` when the field is empty, or `IMPOSSIBLE_DATE`, and only when that differs from `value`.

- [ ] **Step 1: Failing test** `date-field.test.tsx`: an impossible date over a date gives `'impossible'` on change; in an empty field on blur and on Enter; a cleared field gives `''`; the same value gives no call; `'impossible'` shows as `''`.
- [ ] **Step 2:** Run `npx vitest run components/kit/date-field.test.tsx`. Expected: FAIL, module missing.
- [ ] **Step 3:** Move the code of `PeriodFields` into `dateField`; `PeriodFields` uses it.
- [ ] **Step 4:** Run it with `components/inventory/stock-card.test.tsx`. Expected: PASS, no expectation changed.
- [ ] **Step 5:** Commit.

### Task 2: End time of Planner approval

- [ ] **Step 1: Failing test** in `planner-approval.test.tsx`: with an impossible End time, Switch on shows "Give the end time as a date and time." and `api.set` is not called; after clearing the field it is called with `until: null`.
- [ ] **Step 2:** Run it. Expected: FAIL, `api.set` was called with `until: null`.
- [ ] **Step 3:** `{...dateField(end, setEnd)}` on the input; the check in `submit` already refuses the text.
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit.

### Task 3: Expiry date of a receipt line

- [ ] **Step 1: Failing test** in `receipt-form.test.tsx`: an impossible expiry date, then Save draft: "Enter the expiry date as a date." under the cell and no request; the same for Post; a cleared date saves `expiryDate: null`.
- [ ] **Step 2:** Run it. Expected: FAIL, the draft was saved with `expiryDate: null`.
- [ ] **Step 3:** `CellInput` uses `dateField` when its `type` is `date`.
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit. The Date of the receipt itself is refused already ("Enter the date.") and stays as it is.

### Task 4: Audit log, API and page

**Interfaces:** Produces `WibDaySchema` and `WIB_DAY_MESSAGE` ("Enter a date from 2000 to 2100.") in `wib-day.ts`; `STOCK_CARD_MESSAGES.date` and `AUDIT_MESSAGES.dateFormat` both hold it.

- [ ] **Step 1: Failing tests** in `audit.test.ts` (`2026-13-01`, `2026-11-31` and `0001-01-01` are refused, page and export), in the integration test of the Audit log (`from=2026-13-01` answers 400), and in `audit-log.test.tsx` (an impossible To: the sentence, no new request, Export off, From unchanged; a right date brings them back).
- [ ] **Step 2:** Run them. Expected: FAIL; the API answers 500.
- [ ] **Step 3:** The shared day rule in both schemas; in `AuditLog` `dateField` on both inputs, and no request while `AuditLogQuerySchema` refuses the filters. The one old expectation of "Enter a date as YYYY-MM-DD." becomes the shared sentence.
- [ ] **Step 4:** Run them. Expected: PASS.
- [ ] **Step 5:** Commit.

### Task 5: Browser proof, gates and records

- [ ] **Step 1:** Add `overTyped` steps to the journeys `planner-approval`, `inventory-flw-whm-03` and `audit-log-flw-sa-06`.
- [ ] **Step 2:** All gates, full E2E, `check-coverage --tests`, screenshots of the three screens.
- [ ] **Step 3:** `specs/evidence/TASK-317.tdd.md`, `specs/CONTEXT.md` row 74, `AGENT_LOG.md`, `FILE_MAP.md`, task marked done.
- [ ] **Step 4:** Independent review of the branch in its own session after the owner's yes (INV is high tier, ADR-0002), then the PR gate.
