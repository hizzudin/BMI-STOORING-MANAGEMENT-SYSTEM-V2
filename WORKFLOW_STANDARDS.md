# Workflow Standards — BMI Stooring System v2

> **Enforced identically for every agent, every session.**
> This file codifies the "How an agent works a task" rules from specs/tasks.md §6.
> No exceptions. No variations. No "I'll just do it differently this time."

---

## 1. Session Start Protocol (Mandatory, Every Session)

```
☐ 1. Read AGENT_GUIDE.md completely
☐ 2. Read specs/CONTEXT.md — active task, blockers, last session, PRD version
☐ 3. Read specs/requirements.md — refresh requirement index for current phase
☐ 4. Read specs/design.md — refresh architecture, file structure, skill map
☐ 5. Read specs/tasks.md — find next [ ] task (never skip, never reorder)
☐ 6. Open the task's artboard(s) in Design Artifact/ (visual target)
☐ 7. Read EVERY file listed on the task's _Read_ line
☐ 8. Read FULL PRD text of EVERY ID on: checkbox line, _Acceptance_, _Rules_
☐ 9. Load the always-on skills + the area skills for each part of the code the task touches (§7)
☐ 10. ASK THE PRODUCT OWNER what the spec leaves open — one message, in Indonesian, two or three
      options each, recommendation first. Each answer becomes a DEC (number from next-numbers.mjs),
      written into PRD.md, docs/prd/history.md, design.md and tasks.source.mjs, then committed as
      `docs(spec): ... [TASK-nnn]` BEFORE any code
☐ 11. PLAN FIRST — see §2A below; wait for the owner's approval
☐ 12. WRITE E2E TESTS FIRST (Playwright) — specs/tdd-user-journeys.md for every FLW of the task
      (exception for a branch whose code already exists: §2B)
☐ 13. Write unit/integration tests FIRST (RED) from three sources:
      a) Every AC on _Acceptance_ → specs/acceptance-tests.md
      b) Every FLW on _Journey_ → specs/tdd-user-journeys.md
      c) Every rule/transition on _Rules_
☐ 14. Implement (GREEN) → Refactor
☐ 15. Verify: run _Verify_ commands + `node specs/tools/check-coverage.mjs --tests` + artboard compare
☐ 16. Write specs/evidence/TASK-nnn.tdd.md
☐ 17. Update specs/tools/tasks.source.mjs → regenerate tasks.md → check-coverage.mjs
☐ 18. Update CONTEXT.md session log + Append to AGENT_LOG.md
☐ 19. QA UI COMPARISON (Mandatory) — compare EVERY screen with Design Artifact side-by-side (ecc:browser-qa) as FINAL step before marking task done
☐ 20. WORKFLOW AUDIT before asking for the PR — go through this checklist, and tell the owner
      plainly every step that was skipped or done differently; record it in AGENT_LOG.md
```

**Do not write code until steps 1-13 are complete.**

---

## 2. Task Claim Protocol (Two-Agent Rule)

| Rule | Enforcement |
|------|-------------|
| **One task, one agent** | The agent that claims a task does ALL of it — from PO questions to merge |
| **Claim by branching** | Create task branch from `main` BEFORE any work: `git checkout -b feat/phaseN-taskNNN-slug main` |
| **Run next-numbers.mjs first** | `node specs/tools/next-numbers.mjs` — lists claimed tasks + next free DEC, PRD version, migration, CONTEXT row |
| **Take every number from it** | Use the numbers it gives you; renumber before merge if other agent's branch merged first |
| **Own folder (worktree)** | Each agent works in its own git worktree; never switch branches in other agent's folder |
| **No parallel e2e/dev servers** | One database, ports, ~1 GB free — coordinate with other agent |

**If Kiro gets a task:** Create thin spec in `.kiro/specs/task-nnn-slug/` pointing at PRD IDs + specs/, never copying them.

---

## 2A. Plan-Driven Implementation

**Every task MUST have an implementation plan before any code is written.**

```
☐ 1. Load the writing-plans skill (.claude/skills/writing-plans; Kiro: .kiro/skills/writing-plans)
     and write the plan in its format
☐ 2. Create plan with: Goal, Architecture, File Structure, Task Decomposition, Interfaces, Tests, Review Focus
☐ 3. Plan MUST define: clear goal, success criteria (goal-driven execution), exact interfaces, test assertions
☐ 4. Save to `docs/superpowers/plans/YYYY-MM-DD-<feature-name>.md` and commit it with the task
☐ 5. Present plan for human review in Indonesian: confirm goal captured (execution method only if
     subagents are proposed)
☐ 6. ONLY after plan approval → proceed to implementation
```

**Plan Quality Checklist (self-review before presenting):**
- [ ] Spec coverage: Every requirement in spec has a task implementing it
- [ ] Step scan: Every step lets implementer write exactly one reasonable thing
- [ ] Type consistency: Types, signatures, property names match across tasks
- [ ] Review Focus: Five uncovered input classes/failure modes listed with test ownership
- [ ] Proportion: Plan is concise, not a transcript (replace bodies with signatures)

---

## 2B. Fixing a Branch Whose Code Already Exists

When a task branch was started by another session or agent and does not meet the spec:

```
☐ 1. Read the branch: build, typecheck, check:layers, tests; list what is wrong against the PRD,
     design.md and the artboards
☐ 2. Ask the owner: fix the branch in place, or start again from main
☐ 3. Ask the open spec questions (§1 step 10) and write the DEC before code
☐ 4. Plan the fix (§2A), named `YYYY-MM-DD-taskNNN-fix.md`, and wait for approval
☐ 5. Write the failing tests for each part before fixing it (RED → GREEN). The E2E specs may be
     written or rewritten together with the fix instead of before it; say so in the evidence
☐ 6. Evidence: a "What was wrong on the branch and is fixed" section; AGENT_LOG: say that the
     earlier entry described an unfinished branch
```

---

## 3. TDD Enforcement (Three Test Sources — All Required)

| Source | File | Naming | Coverage |
|--------|------|--------|----------|
| **Acceptance Criteria** | `specs/acceptance-tests.md` | One+ test per AC ID (e.g., `AC-SPK-003`) | Every AC of task |
| **User Flows** | `specs/tdd-user-journeys.md` | One E2E spec per FLW ID (e.g., `FLW-PLN-01.spec.ts`) | Every FLW of task |
| **Rules & Transitions** | PRD §3, §5 | Unit/integration per transition (SM-SPK T1-T15, SM-STEP, BR-01..18) | Every rule/transition of task |

**Test Commands:**
- Unit: `pnpm --filter @bmi/shared test -t "SM-SPK|AC-SPK-003"`
- Integration: `pnpm --filter @bmi/api test:int -t "REQ-SPK-010"`
- E2E, full run: `TEST_DATABASE_URL=postgres://bmi:bmi_local_dev@localhost:5432/bmi_dev pnpm e2e`
- E2E, one spec: `pnpm --filter @bmi/web build`, then in `apps/web`: `npx playwright test e2e/<name>.spec.ts`
  (same `TEST_DATABASE_URL`)
- After an API contract change: `pnpm gen:client && pnpm --filter @bmi/api-client build`

**Mocked web tests never replace the E2E run.** A web test with a mocked API cannot see a request
that the real API reads differently (TASK-125: the list query); run the E2E before marking `[x]`.

---

## 4. Verification Gate (Must Pass Before Marking Task `[x]`)

```
☐ Run EVERY _Verify_ command on the task line (exact commands listed)
☐ Run `node specs/tools/check-coverage.mjs --tests` → MUST print "Coverage OK"
☐ Compare EACH screen with its artboard side-by-side (ecc:browser-qa skill), at 1440 x 900, with
  data typed for the QA (local accounts from .data/local-accounts.md, or the e2e database);
  never paste credentials in chat, specs, commits or tests
☐ Write specs/evidence/TASK-nnn.tdd.md with: test results (counts per suite, and a checklist per
  test when the owner asks), artboard comparison, any deviations
☐ A test that fails for a reason outside the task (local environment) is listed separately with
  its cause; it never counts as passed, and the task's own tests must all pass
☐ Update specs/tools/tasks.source.mjs (mark task done, add any new tasks discovered)
☐ Run `node specs/tools/build-tasks.mjs` → regenerates tasks.md
☐ Run `node specs/tools/check-coverage.mjs` → MUST print "Coverage OK"
```

**If any check fails → task is NOT done. Fix and re-verify.**

`check-coverage.mjs` takes each task's declared `phase` in `specs/tools/tasks.source.mjs` as authoritative for dependency order; the hundreds of the task number are only a fallback (for example TASK-329 is declared phase 6). A task may depend only on a task in the same or an earlier declared phase, and every dependency must exist.

---

## 5. Divergence Protocol (Zero Tolerance for Silent Drift)

| Situation | Required Action |
|-----------|-----------------|
| Implementation differs from design.md | **STOP** → Describe conflict in CONTEXT.md Divergences → Wait for PO approval → Update design.md FIRST → Then continue |
| PRD unclear or contradicts itself | **STOP** → Document in CONTEXT.md Open Questions → Ask PO → Wait for answer |
| Artboard has control/field not in PRD | **STOP** → Ask PO (don't build, don't ignore) — PRD §0.1 row 3 |
| Built screen kept different from its artboard on purpose | Ask PO before the PR → record the answer in CONTEXT.md Divergences, design.md and the evidence |
| Must add requirement not in PRD | **STOP** → Ask PO → If approved, update PRD first, then tasks.source.mjs, then implement |

**Never:**
- Reduce, merge, rename, simplify, or postpone any requirement/field/control/rule without PO approval
- Add anything not in PRD
- Update design.md AFTER implementation (must be BEFORE or concurrently)

---

## 6. Git Control Discipline (Every Task — Mandatory Sequence)

### 6.1 Task Start: Branch & Checkout
```
☐ Run `node specs/tools/next-numbers.mjs` — get task number, DEC, PRD version, migration, CONTEXT row
☐ Create branch from `main`: `git checkout -b feat/phaseN-taskNNN-slug main`
☐ Verify branch: `git branch` shows * on new branch
```

### 6.2 Plan-Driven Implementation (§2A)
```
☐ Create implementation plan per §2A
☐ Human review: confirm goal captured, select execution method (Native/Subagent)
☐ ONLY after plan approval → proceed to implementation
```

### 6.3 Implementation: Commit & Push
```
☐ Implement task (TDD: RED → GREEN → Refactor)
☐ Run ALL verification gates (Verification Gate §4)
☐ Stage specific files: `git add <exact-files>` — NEVER `git add -A`
☐ Commit with Conventional Commits: `git commit -m "type(scope): message [TASK-NNN, REQ-XXX, AC-YYY]"`
☐ Push to origin: `git push origin feat/phaseN-taskNNN-slug`
```

### 6.4 User Confirmation Gate (Mandatory)
```
☐ Report to user: "Implementation complete. Verification passed. Artboard matched. Ready for your review."
☐ WAIT for explicit user confirmation: "Implementation is correct, proceed to PR"
☐ DO NOT create PR without user confirmation
```

### 6.5 PR Creation & Merge (User-Initiated)
```
☐ User says "create PR" → `gh pr create --base main --head <branch> --title "..." --body "..."`
☐ User reviews PR (or assigns reviewer)
☐ User says "merge PR" → `gh pr merge --squash --delete-branch` (or user merges via GitHub UI)
☐ After merge: `git checkout main && git pull origin main`
☐ Clean up local branch: `git branch -d feat/phaseN-taskNNN-slug`
```

### 6.6 Git Rules Summary

| Rule | Example |
|------|---------|
| **Branch naming** | `feat/phase1-task125-spk-list-detail` |
| **Conventional Commits** | `feat(spk): list tabs + detail with step cards [TASK-125, REQ-SPK-010, REQ-SPK-011]` |
| **Reference TASK + REQ IDs** | Every commit message includes `[TASK-NNN, REQ-XXX, AC-YYY]` |
| **Stage specific files** | `git add apps/web/components/spk/SpkList.tsx apps/web/components/spk/SpkDetail.tsx` |
| **Never `git add -A`** | Explicit files only |
| **Never force-push** | `git push origin feat/phase1-task125-spk-list-detail` (no `--force`) |
| **Never `reset --hard`** | Use `git revert` or new commits |
| **Never skip hooks** | Pre-commit, commit-msg, pre-push all run |
| **Branch from main only** | `git checkout -b <branch> main` |
| **User confirms before PR** | Mandatory gate — no auto-PR |

---

## 7. Skill Loading Order (Deterministic)

```
1. ALWAYS-ON (every task):
   ecc:search-first
   ecc:coding-standards
   ecc:git-workflow
   ecc:verification-loop
   ecc:architecture-decision-records

2. AREA-SPECIFIC (from task's _Skill_ line):
   - API: nestjs-expert, api-designer, fullstack-guardian, ecc:nestjs-patterns, ecc:backend-patterns, ecc:api-design, ecc:error-handling
   - Data: postgres-pro, database-optimizer, ecc:postgres-patterns, ecc:database-migrations, ecc:benchmark
   - Jobs: ecc:redis-patterns
   - Web: nextjs-developer, impeccable, frontend-design-direction, ecc:frontend-patterns, ecc:react-patterns, ecc:react-performance, ecc:design-system, ecc:make-interfaces-feel-better, ecc:motion-foundations, ecc:frontend-a11y
   - Mobile: react-native-expert, ecc:react-native-patterns, ecc:accessibility
   - Tests: test-master, ecc:tdd-workflow, ecc:react-testing, ecc:e2e-testing, ecc:browser-qa
   - Security: security-reviewer, ecc:security-review, ecc:production-audit
   - Deploy: ecc:deployment-patterns, ecc:docker-patterns, ecc:delivery-gate, ecc:canary-watch
   - Docs: code-documenter, ecc:living-docs-governance

3. Hexagonal Architecture (data seam tasks): ecc:hexagonal-architecture
```

**Load the always-on skills, plus the area skills of each part of the code the task touches**
(an API change loads the API group, a gateway or port change the hexagonal skill, a screen the Web
group), before writing that part. A group the task does not touch is not loaded, even if it is on
the _Skill_ line. Write in the evidence which skills were loaded. If a skill or the ECC plugin is
not installed, skip it and say so in the report.

---

## 8. Permission Model Enforcement (Three Layers — DEC-93)

| Layer | Implementation | Never Do This |
|-------|----------------|---------------|
| **L1 Capability** | `@RequireCapability('spk.create')` decorator on endpoint | Check `user.role === 'Planner'` |
| **L2 Record Rule** | Policy function `canUserActOnRecord(user, record, action)` | Check role in service |
| **L3 Interface** | `GET /me` returns `capabilities[]`; record response includes `allowedActions[]` | Show/hide buttons based on role name |

**Menu items** → from capability catalogue (PRD §2.4 menu table)
**Buttons** → from record's `allowedActions` (computed by L1+L2)

---

## 9. Hexagonal Architecture (Non-Negotiable)

```
Domain (core/)          Ports (ports/)           Adapters (infra/)
─────────────────       ─────────────            ────────────────
SpkService           →  SpkGateway (interface)  →  SpkGatewayPg (Drizzle)
VehicleService       →  VehicleGateway          →  VehicleGatewayPg
NotificationService  →  NotificationGateway     →  NotificationGatewayPg
IamService           →  IamGateway              →  IamGatewayPg
```

**Rules:**
- Domain code (`core/**`) imports ONLY from `ports/` and `packages/shared`
- Domain code NEVER imports from `infra/`, `http/`, `@nestjs/*`, `drizzle-orm`, `pg`
- Adapters (`infra/db/*gateway.ts`) implement port interfaces
- DI tokens in `app.tokens.ts` wire ports to adapters
- CI enforces: `dependency-cruiser` forbids `core/**` → `infra/**` imports

---

## 10. Spec File Maintenance (Generated vs Source)

| File | Type | How to Modify |
|------|------|---------------|
| `specs/tasks.md` | **[GEN]** | Edit `specs/tools/tasks.source.mjs` → `node specs/tools/build-tasks.mjs` |
| `specs/requirements.md` | **[GEN]** | Update PRD → regenerated |
| `specs/design.md` | **[GEN]** | Update PRD + decisions → regenerated |
| `specs/decision-index.md` | **[GEN]** | Update PRD §11 → regenerated |
| `packages/api-client/*` | **[GEN]** | Change API → `pnpm gen:client` |
| `docs/prd/areas/*.md` | **[SRC]** | Edit directly (part of PRD) |
| `docs/prd/data-model.md` | **[SRC]** | Edit directly (part of PRD) |
| `Design Artifact/**/*.html` | **[SRC]** | Edit directly (visual target) |

**Never edit generated files directly.** They will be overwritten.

**Generated files and checks (Plan D, DEC-188/DEC-189).** `node specs/tools/build-tasks.mjs` regenerates `specs/tasks.md`, `specs/decision-index.md` and `specs/acceptance-tests.md` from `specs/tools/tasks.source.mjs`; run `node specs/tools/check-coverage.mjs --tests` after it and expect `Coverage OK`. The PRD, not the task file, is the authority for a shared step: `assignment_modules.shareable` is true only for `Part_Purchase`, `Stock`, `Mechanic_Action` and `Document` (screen `DocStep`), a shared step is one `shared_steps` header plus one ordinary `spk_assignments` slice per connected SPK (`shared_step_id`), and it is never Optional. Its tables and guard triggers are documented in `docs/prd/data-model.md` §9.6/§9.13.2 (`shared_step*`, `spk_assignments.shared_step_id`, `goods_issues.shared_step_id`, `goods_receipts.shared_step_id`, `goods_receipt_items.shared_step_allocation_id`, `tyres.shared_step_id`); the module rules are `specs/design.md` §5.49; the backlog entries are TASK-323, TASK-324 and TASK-325 (unchecked). Do not add a Purchase Run, Purchase Document or Stock Request module, do not mark a shared slice Optional, and do not let a task source assign a tyre table to a phase before TASK-501 creates the tyres schema (R52).

**Driver Call rules and checks (Plan E, DEC-190).** The same three commands must stay green (`build-tasks`, then `check-coverage --tests` → `Coverage OK`). The PRD, not this file, is the authority: `Driver_Call` is a Vehicle-target-only module, never shared, executed by the Driver through `drivercall.execute` (System Admin on behalf under RL-3, audited; no new role), with a Workshop `spk_targets` row (address, geopoint, `geofence_radius_m` 50–1000, default 100) as destination and no stooring fee; the planned day is `spk_schedule.planned_date` in Asia/Jakarta (WIB), acceptance is confirmation only and Start work is allowed only on the planned day with a live acceptance for it; a move, Missed/roll-forward or reassign clears the acceptance and decline and the Driver is notified again; the server validates the geofence arrival only while `In Progress` and not paused (manual Submit always available while In Progress); the trail (`mobilisation_location_trail`, step-scoped by `assignment_id`) runs only while In Progress and not paused, is visible only to Planner and System Admin on the verify view/SPK detail and every view is access-logged; audit rows never store coordinates. Its tables and guard triggers are documented in `docs/prd/data-model.md` §9.6/§9.11/§9.13.3 (`driver_call_details`, `spk_targets.geofence_radius_m`, `mobilisation_location_trail` reused with `ix_mobilisation_location_trail_assignment`); design note `specs/design.md` §5.50; new area `docs/prd/areas/4.24-dcl.md`; ADR `docs/adr/0008-driver-call-schedule-geofence.md`. Backlog: TASK-326 (phase 6, server/web, schedule event hooks, tests) and TASK-327 (phase 7, Driver mobile); AC-DCL-001..012 and AC-SCH-008 are homed to TASK-326 (ACCEPTANCE_HOME) and the phone AC-MOB-006..008 to TASK-327; SCREEN_HOME maps `DriverCall` → TASK-326 and `DriverCallMobile` → TASK-327. Do not claim Driver Call as a shared step, do not reuse Mobilisasi's fee or destination rule, and do not edit a done task.

**Stock Opname via SPK rules and checks (Plan F, DEC-191; final program check).** The same three commands must stay green (`build-tasks`, then `check-coverage --tests` → `Coverage OK`). The PRD, not this file, is the authority: `Stock_Opname` is a Warehouse-target-only step module, never shared; the Planner or System Admin selects the parts (`step_config.partSkus`, non-empty unique active SKUs) and writes the instructions; the Warehouse Manager assigned to the SPK target warehouse in `warehouse_users` counts through the existing `inventory.manage` (System Admin on all warehouses, audited on behalf; no new capability, role or approval), verified by a Planner or System Admin with `step.verify`. The count is blind: before the count is submitted (`stock_adjustments.counted_at` NULL) every executor query, response, DTO and screen omits `system_qty`, `variance`, average cost and any derived value; the executor may stop early and uncounted rows stay `Not_Counted` (physical NULL, never zero, never adjusted). Submitting the count reveals system quantity and variance of the counted rows and locks the quantities; a counted non-zero variance needs the existing reason code and a non-blank note (`STOCK_OPNAME_REASON_REQUIRED` under the row until complete), a zero variance none. There is no separate stock-opname approval: the Planner Verify and a verifier Return post nothing; only the T13 completion approval posts each counted non-zero variance once as an `SA` adjustment through the per-warehouse ledger at the SPK target warehouse, sets the opname `Approved`, and refuses the counter as approver while Live (System Admin included; Setup keeps the marked Self-approved exception). Nothing posts on a cancelled, rejected or returned SPK, a step removed/skipped unrevealed, or a retry after approval; a part on a Draft/Pending_SPK_Completion opname cannot be deactivated and the DEC-177 (9) GR correction lock applies; negative `SA` cards raise the per-warehouse Low Stock alert with the existing per-card dedupe. The standalone route (REQ-INV-010/011, TASK-310, SM-SA) is unchanged and the SPK route (`approval_route = 'SPK'`) never enters the Warehouse-tab queue (the decided filter `approval_route = 'Standalone'`; refusal `STOCK_OPNAME_NOT_STANDALONE`). Tables and guards: `docs/prd/data-model.md` §9.8 and §9.13.4 (`approval_route_t`, route columns/CHECKs/indexes, `stock_adjustment_items.is_counted` and nullable `physical_qty`, `stock_adjustment_spk_guard()`, `stock_adjustment_item_spk_guard()`); design note §5.51; ADR `docs/adr/0009-stock-opname-via-spk.md`; requirements `docs/prd/areas/4.13-inv.md` REQ-INV-027..031 (AC-INV-028..039, AC-INV-004) and `4.15-apr.md` AC-APR-006. Backlog: TASK-328 (phase 3, unchecked); TASK-310, TASK-318, TASK-321, TASK-512, TASK-513 and TASK-314 (depends TASK-328) updated; `StockOpnameSPK` maps to TASK-328; AC-APR-006 is homed to TASK-328. Do not rewrite a done task, do not add a second stock-opname line table, do not show system quantity to the executor before the reveal, and do not let an SPK-route opname into the standalone queue. **Program close:** Plans A–F are documentation-complete on branch `docs-workflow-redesign-plans-b-f` (stacked on `docs-workflow-redesign-plan-a`), not pushed and not merged; the independent gate is the combined whole-branch final review, then the owner's literal "Ya, buat PR" and "Ya, merge setelah hijau". Final counts after Plan F: 153 tasks, 181 decisions, 285 ACs; `check-coverage --tests` Coverage OK (337 REQ, 285 AC, 113 tables).

**SPK and Report Breakdown group discussion rules and checks (Plan G, DEC-192; final records).** The same three commands must stay green (`node specs/tools/build-tasks.mjs` → **155 tasks / 182 decisions / 307 ACs**, then `node specs/tools/check-coverage.mjs --tests` → `Coverage OK`, 347 REQ / 307 AC / 116 tables, 262 test files / 76 finished tasks). The PRD, not this file, is the authority. One `spk_discussions` thread exists per Report Breakdown and per SPK; a report's thread is the **same thread continued into the SPK** made from it (`Create SPK from Report Breakdown`, the automatic Urgent SPK, any conversion route): same id, same messages, no copy (`TX-27`, `TX-28`). Reading and posting are a server-computed participant rule over existing capabilities and facts — **no new role, no new `role_permissions.permission_code` row**; thread `allowedActions` carry `discussion.read` and, while Open for a participant, `discussion.post`. Report phase (Open, no SPK link): the reporter (`breakdown_reports.entered_by`, the user who submitted/entered the report; never the subject driver's user id) plus active `breakdown.view` holders (Planner, System Admin, Field Coordinator; the Field Coordinator may send, not read-only); no Approver access before an SPK exists. SPK phase (Open, SPK link): active `spk.create` and `spk.approve` holders (an Approver may send), current `spk_assignments.assigned_to` any step or slice, every user ever recorded as executing one (`executed_by`, Start/Submit actor in append-only `step_time_events`, `shared_steps.claimed_by`) and the shared-step header's `assignee_id`/`claimed_by` with a slice in this SPK; removed before executing loses access, executed keeps it, report-only non-qualified participants do not carry into the SPK phase and their messages remain; another SPK's thread is never reachable. Messages are immutable (no edit/delete for anyone), text up to 4,000 characters and/or one attachment, text-only / attachment-only / text + one attachment, empty refused; Photo uses the existing Photo profile; **Video** (MP4/WebM ≤50 MB ≤60 s) and **Voice notes** (WebM/Opus, OGG/Opus or MP4/AAC ≤10 MB ≤5 min) are **discussion-only** message attachments — the explicit exception to DEC-31/NFR-06; every other upload slot keeps its existing accepted types and refuses video and audio; private storage, magic-byte/container/codec validation, no public links, no live calls; discussion media (photos, videos, voice notes and thumbnails/posters) is served/streamed only through the API (authenticated proxy or range stream) after a per-request participant + thread Open + attachment Active/stored file Ready check, never via a pre-signed object-store URL or redirect (R70); closure returns HTTP 410 immediately even before the worker deletes the object. Terminal closure happens in the same transaction as the terminal status: **SPK Completed** (`SPK_Completed`, report-origin keeps both links), **Report Rejected** including the linked Draft SPK cancelled under REQ-BRK-007 (`Report_Rejected`), **SPK Cancelled that does not return the report to New** (`SPK_Cancelled`, no report link). From commit the API refuses media (HTTP 410 `DISCUSSION_MEDIA_UNAVAILABLE`) and the retrying worker (`TX-32`) deletes original, thumbnail/poster and derivatives and marks the rows `Purged` while the text and attachment metadata (kind, MIME, bytes, duration, timestamps, purge status, attempts) stay as audit data forever; existing `stored_files` rows of other slots are never purged, and `stored_files_purge_guard()` (BEFORE INSERT OR UPDATE) enforces that a new row cannot start in a purge state and only a Closed discussion attachment can enter purge. **SPK Cancelled returning the report to New is not terminal**: the thread stays `Open`, `spk_id` is cleared, media stays, and the next conversion reuses the same thread (`TX-30`). Archive read-only: every effective `spk.view` holder for `SPK_Completed`/`SPK_Cancelled`; the reporter and active `breakdown.view` holders for `Report_Rejected`; no reopen. The contract is `docs/adr/0010-spk-group-discussion.md`, `specs/design.md` §5.52, `docs/prd/areas/4.25-dsc.md` (`REQ-DSC-001..010`, `AC-DSC-001..021`) and `docs/prd/data-model.md` §9.6/§9.12/§9.13.5 (tables `spk_discussions`, `spk_discussion_messages`, `spk_discussion_attachments`; `stored_files` profiles `Photo`/`Document`/`PDF`/`Video`/`Voice`, `duration_ms`, `purge_requested_at`, `purged_at`, `purge_attempts`, statuses `PurgePending`/`Purged`; trigger functions `spk_discussion_guard()`, `spk_discussion_close_guard()`, `spk_discussion_message_guard()`, deferred `spk_discussion_message_content_guard()`, `spk_discussion_attachment_guard()`, `stored_files_purge_guard()`; transactions TX-27..32). Screens: `SPKDiscussion` (web) and `MobileSPKDiscussion` (phone), with entries on `SPKDetail`, `SPKList`, `MechanicMobileStep`, `BreakdownReports`, `CreateSPKFromReport`, `MobileReports` and the index (199 pages); evidence `docs/superpowers/plans/evidence/2026-12-20-g-*.png` (17, Playwright primary 1.64.1 via `specs/tools/serve-artifact.mjs`, 1440×900, zero console/page/request errors). Backlog: **TASK-330** (phase 6 server/web core, migration, media, participant policy, closure/purge, report continuity, AC-DSC-001..009 and 013..019) and **TASK-331** (phase 7 `MobileSPKDiscussion`, photo/short-video/voice capture, direct-route tests, AC-DSC-010..012; depends TASK-330, TASK-704, TASK-705; builds no entry). TASK-707 (depends TASK-331) owns the `MobileReports` report-discussion entry and its regression QA (AC-DSC-020) but no FLW-MEC-14 flow; TASK-712 (depends TASK-331 and TASK-707 via TASK-708; SCREEN_HOME owner of `MechanicMobileStep`) owns its `SPK discussion` entry (AC-DSC-021) and the end-to-end FLW-MEC-14 flow/E2E; E2E FLW-MEC-14 is on TASK-712 only, not TASK-331/TASK-707. Affected unfinished TASK-609, TASK-610, TASK-707 and TASK-712 record the extensions; done tasks are not rewritten. R63–R70 process rulings apply: one implementer, per-task commits and self-review; independent final whole-branch review is the gate; do not push, open a PR or merge without the literal owner gate; if a new permission code or role seems necessary, stop and report rather than adding it silently. R65 defaults (limits, retention, membership wording) may be refined later in the PRD and tests first. R66: the reporter is `breakdown_reports.entered_by`, never the subject driver's user id. R67: migration order extend/create → backfill the final rows while the final triggers are not yet enabled → install/enable the final guards; a pre-existing database fixture must migrate. R68/R69: phone entries are `MobileReports` (TASK-707) and `MechanicMobileStep` (TASK-712, assigned Mechanic) only; TASK-331 is direct-route/component only; no new mobile menu or bottom bar; P1 Approver-mobile entry out of scope. R70: discussion media is served only through the API, never via a pre-signed URL or redirect.
---

## 11. Session End Protocol (Every Session)

```
☐ Update CONTEXT.md:
   - Resume block: active task, phase, blockers, spec version
   - Session log: add row (date, summary, files changed)
   - Move resolved open questions to design.md
   - Record any divergences from design.md pending update
☐ Append to AGENT_LOG.md:
   - Date, Agent/Session, Task, Action, Files Changed, Outcome, Notes
☐ Commit all changes (if any) with proper message
☐ Push branch to origin
☐ If task complete: run the workflow audit (§1 step 20), then ask the owner whether to create the
  PR (§6.4); create it only on their yes
☐ Leave untracked files you did not create alone: do not commit or delete them
```

---

## 12. Escalation Matrix (When to Stop and Ask)

| Trigger | Escalate To | Via |
|---------|-------------|-----|
| PRD ambiguity | Product Owner | CONTEXT.md Open Questions + direct ask |
| Artboard vs PRD conflict | Product Owner | CONTEXT.md Divergences + direct ask |
| Design.md update needed | Product Owner | CONTEXT.md Divergences + direct ask |
| Q-03 blocks deploy task | Product Owner | Mark BLOCKED in CONTEXT.md + AGENT_LOG.md |
| Two agents same task | Other agent / PO | STOP immediately — one task, one agent |
| Security concern | Security reviewer | Run `ecc:security-review` skill |
| Performance concern | Benchmark skill | Run `ecc:benchmark` skill |

---

## 13. Quick Reference: Task Status Meanings

| Status | Meaning |
|--------|---------|
| `[ ]` | Not started — next up if dependencies met |
| `[~]` | In progress — claimed by an agent, branch exists |
| `[x]` | Done — verified, coverage OK, artboard matched, evidence written |
| `[BLOCKED]` | Waiting on external dependency (Q-03, PO decision, other agent) |
| `[SKIP]` | Explicitly deferred with PO approval (recorded in CONTEXT.md) |

---

*This workflow is the contract. Every agent, every session, every task — identical.*
*Last updated: 2026-11-16 (owner questions and DEC before code, §2B, skills per part touched, workflow audit, from TASK-125) | Based on specs/tasks.md §6 + CLAUDE.md + PRD §8.3*