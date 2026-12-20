# Acceptance tests — one or more tests for every acceptance criterion

> **Generated** by `node specs/tools/build-tasks.mjs` from the AC tables of `docs/prd/areas/*.md`. Read the AC text in its area file before writing the test.
> Every AC below gets at least one **integration test** (real PostgreSQL) whose name starts with the AC ID, for example `it('AC-SPK-001 refuses approval by the creator; accepts a Supervisor')`, written RED before the code of its task. Where the AC is about a screen or a whole journey it is also asserted in the E2E spec of the journeys listed. `node specs/tools/check-coverage.mjs --tests` fails when an AC of a finished task has no test with its ID.

| AC | Verifies | Area file | Task (written RED here) | Also asserted in journey | Test name prefix |
| --- | --- | --- | --- | --- | --- |
| AC-APR-001 | REQ-APR-001 | `docs/prd/areas/4.15-apr.md` | TASK-122 | FLW-APR-01 | `AC-APR-001 ` |
| AC-APR-002 | REQ-APR-005 | `docs/prd/areas/4.15-apr.md` | TASK-122 | FLW-APR-01 | `AC-APR-002 ` |
| AC-APR-003 | REQ-APR-006 | `docs/prd/areas/4.15-apr.md` | TASK-122 | FLW-APR-01 | `AC-APR-003 ` |
| AC-APR-004 | REQ-APR-004 | `docs/prd/areas/4.15-apr.md` | TASK-122 | FLW-APR-01 | `AC-APR-004 ` |
| AC-APR-005 | REQ-APR-011 | `docs/prd/areas/4.15-apr.md` | TASK-512 | FLW-APR-08 | `AC-APR-005 ` |
| AC-APR-006 | REQ-APR-003, REQ-INV-029 | `docs/prd/areas/4.15-apr.md` | TASK-328 | FLW-APR-03, FLW-PLN-20 | `AC-APR-006 ` |
| AC-BIL-001 | REQ-BIL-002 | `docs/prd/areas/4.23-bil.md` | TASK-702 | FLW-ACC-01 | `AC-BIL-001 ` |
| AC-BIL-002 | REQ-BIL-005 | `docs/prd/areas/4.23-bil.md` | TASK-703 | FLW-ACC-01 | `AC-BIL-002 ` |
| AC-BIL-003 | REQ-BIL-006 | `docs/prd/areas/4.23-bil.md` | TASK-703 | FLW-ACC-01 | `AC-BIL-003 ` |
| AC-BIL-004 | REQ-BIL-009 | `docs/prd/areas/4.23-bil.md` | TASK-702 | FLW-ACC-01 | `AC-BIL-004 ` |
| AC-BIL-005 | REQ-BIL-003 | `docs/prd/areas/4.23-bil.md` | TASK-702 | FLW-ACC-01 | `AC-BIL-005 ` |
| AC-BRK-001 | REQ-BRK-002 | `docs/prd/areas/4.11a-brk.md` | TASK-609 | FLW-MEC-06, FLW-MEC-10 | `AC-BRK-001 ` |
| AC-BRK-002 | REQ-BRK-001 | `docs/prd/areas/4.11a-brk.md` | TASK-609 | FLW-MEC-06, FLW-FC-01 | `AC-BRK-002 ` |
| AC-BRK-003 | REQ-BRK-003 | `docs/prd/areas/4.11a-brk.md` | TASK-609 | FLW-DRV-01, FLW-FC-01 | `AC-BRK-003 ` |
| AC-BRK-004 | REQ-BRK-004 | `docs/prd/areas/4.11a-brk.md` | TASK-610 | FLW-DRV-01, FLW-PLN-11 | `AC-BRK-004 ` |
| AC-BRK-005 | REQ-BRK-005 | `docs/prd/areas/4.11a-brk.md` | TASK-610 | FLW-FC-01 | `AC-BRK-005 ` |
| AC-BRK-006 | REQ-BRK-006 | `docs/prd/areas/4.11a-brk.md` | TASK-610 | FLW-PLN-11 | `AC-BRK-006 ` |
| AC-BRK-007 | REQ-BRK-007 | `docs/prd/areas/4.11a-brk.md` | TASK-610 | FLW-PLN-11 | `AC-BRK-007 ` |
| AC-BRK-008 | REQ-BRK-009 | `docs/prd/areas/4.11a-brk.md` | TASK-609 | FLW-MEC-06, FLW-MEC-11 | `AC-BRK-008 ` |
| AC-BRK-009 | REQ-BRK-008 | `docs/prd/areas/4.11a-brk.md` | TASK-713 | FLW-MEC-06, FLW-MEC-11 | `AC-BRK-009 ` |
| AC-BSL-001 | REQ-BSL-004 | `docs/prd/areas/4.12-bsl.md` | TASK-511 | FLW-SA-03 | `AC-BSL-001 ` |
| AC-BSL-002 | REQ-BSL-002 | `docs/prd/areas/4.12-bsl.md` | TASK-511 | FLW-SA-01 | `AC-BSL-002 ` |
| AC-BSL-003 | REQ-BSL-004 | `docs/prd/areas/4.12-bsl.md` | TASK-511 | FLW-SA-03 | `AC-BSL-003 ` |
| AC-BSL-004 | REQ-BSL-005 | `docs/prd/areas/4.12-bsl.md` | TASK-511 | FLW-SA-03 | `AC-BSL-004 ` |
| AC-BSL-005 | REQ-BSL-009 | `docs/prd/areas/4.12-bsl.md` | TASK-512 | FLW-APR-08 | `AC-BSL-005 ` |
| AC-CHK-001 | REQ-CHK-002 | `docs/prd/areas/4.2-eng.md` | TASK-403 | FLW-MEC-08 | `AC-CHK-001 ` |
| AC-CHK-002 | REQ-CHK-003 | `docs/prd/areas/4.2-eng.md` | TASK-404 | FLW-PLN-10 | `AC-CHK-002 ` |
| AC-CHK-003 | REQ-CHK-004 | `docs/prd/areas/4.2-eng.md` | TASK-404 | FLW-PLN-10 | `AC-CHK-003 ` |
| AC-CHK-004 | REQ-CHK-007 | `docs/prd/areas/4.2-eng.md` | TASK-702 | FLW-MEC-08 | `AC-CHK-004 ` |
| AC-CR-001 | REQ-CR-001, REQ-CR-002 | `docs/prd/areas/4.8-cr.md` | TASK-611 | FLW-PLN-06, FLW-MEC-05 | `AC-CR-001 ` |
| AC-CR-002 | REQ-CR-005 | `docs/prd/areas/4.8-cr.md` | TASK-611 | FLW-APR-02 | `AC-CR-002 ` |
| AC-CR-003 | REQ-CR-004 | `docs/prd/areas/4.8-cr.md` | TASK-611 | FLW-APR-02 | `AC-CR-003 ` |
| AC-CR-004 | REQ-CR-003 | `docs/prd/areas/4.8-cr.md` | TASK-611 | FLW-PLN-06 | `AC-CR-004 ` |
| AC-CR-005 | REQ-CR-008 | `docs/prd/areas/4.8-cr.md` | TASK-611 | FLW-PLN-06 | `AC-CR-005 ` |
| AC-CR-006 | REQ-CR-003, REQ-CR-008 | `docs/prd/areas/4.8-cr.md` | TASK-611 | FLW-PLN-13 | `AC-CR-006 ` |
| AC-CR-007 | REQ-CR-003, REQ-CR-008 | `docs/prd/areas/4.8-cr.md` | TASK-611 | FLW-PLN-18 | `AC-CR-007 ` |
| AC-CR-008 | REQ-CR-008 | `docs/prd/areas/4.8-cr.md` | TASK-611 | FLW-PLN-18 | `AC-CR-008 ` |
| AC-DCL-001 | REQ-DCL-001 | `docs/prd/areas/4.24-dcl.md` | TASK-326 | FLW-PLN-19 | `AC-DCL-001 ` |
| AC-DCL-002 | REQ-DCL-002 | `docs/prd/areas/4.24-dcl.md` | TASK-326 | FLW-PLN-19 | `AC-DCL-002 ` |
| AC-DCL-003 | REQ-DCL-003 | `docs/prd/areas/4.24-dcl.md` | TASK-326 | FLW-PLN-19, FLW-DRV-05 | `AC-DCL-003 ` |
| AC-DCL-004 | REQ-DCL-004 | `docs/prd/areas/4.24-dcl.md` | TASK-326 | FLW-PLN-19, FLW-DRV-05 | `AC-DCL-004 ` |
| AC-DCL-005 | REQ-DCL-004 | `docs/prd/areas/4.24-dcl.md` | TASK-326 | FLW-PLN-19, FLW-DRV-05 | `AC-DCL-005 ` |
| AC-DCL-006 | REQ-DCL-005 | `docs/prd/areas/4.24-dcl.md` | TASK-326 | FLW-PLN-19, FLW-DRV-05 | `AC-DCL-006 ` |
| AC-DCL-007 | REQ-DCL-005, REQ-DCL-006 | `docs/prd/areas/4.24-dcl.md` | TASK-326 | FLW-DRV-06 | `AC-DCL-007 ` |
| AC-DCL-008 | REQ-DCL-006 | `docs/prd/areas/4.24-dcl.md` | TASK-326 | FLW-DRV-06 | `AC-DCL-008 ` |
| AC-DCL-009 | REQ-DCL-007 | `docs/prd/areas/4.24-dcl.md` | TASK-326 | FLW-PLN-19, FLW-DRV-06 | `AC-DCL-009 ` |
| AC-DCL-010 | REQ-DCL-008 | `docs/prd/areas/4.24-dcl.md` | TASK-326 | FLW-PLN-19, FLW-DRV-06 | `AC-DCL-010 ` |
| AC-DCL-011 | REQ-DCL-009 | `docs/prd/areas/4.24-dcl.md` | TASK-326 | FLW-PLN-19, FLW-DRV-05 | `AC-DCL-011 ` |
| AC-DCL-012 | REQ-DCL-010 | `docs/prd/areas/4.24-dcl.md` | TASK-326 | FLW-PLN-19, FLW-DRV-06 | `AC-DCL-012 ` |
| AC-DOC-001 | REQ-DOC-004 | `docs/prd/areas/4.7-doc.md` | TASK-602 | FLW-SA-02 | `AC-DOC-001 ` |
| AC-DOC-002 | REQ-DOC-005 | `docs/prd/areas/4.7-doc.md` | TASK-604 | FLW-SA-02 | `AC-DOC-002 ` |
| AC-DOC-003 | REQ-DOC-007 | `docs/prd/areas/4.7-doc.md` | TASK-603 | FLW-SA-02 | `AC-DOC-003 ` |
| AC-DOC-004 | REQ-DOC-008 | `docs/prd/areas/4.7-doc.md` | TASK-601 | FLW-SA-01 | `AC-DOC-004 ` |
| AC-DOC-005 | REQ-DOC-008 | `docs/prd/areas/4.7-doc.md` | TASK-601 | FLW-SA-01 | `AC-DOC-005 ` |
| AC-DOC-006 | REQ-DOC-009 | `docs/prd/areas/4.7-doc.md` | TASK-601 | FLW-SA-02 | `AC-DOC-006 ` |
| AC-DOC-007 | REQ-DOC-014 | `docs/prd/areas/4.7-doc.md` | TASK-325 | FLW-SA-12 | `AC-DOC-007 ` |
| AC-DOC-008 | REQ-DOC-015 | `docs/prd/areas/4.7-doc.md` | TASK-325 | FLW-SA-12 | `AC-DOC-008 ` |
| AC-DOC-009 | REQ-DOC-015 | `docs/prd/areas/4.7-doc.md` | TASK-325 | FLW-SA-12 | `AC-DOC-009 ` |
| AC-DOC-010 | REQ-DOC-016 | `docs/prd/areas/4.7-doc.md` | TASK-325 | FLW-SA-12 | `AC-DOC-010 ` |
| AC-DSC-001 | REQ-DSC-001 | `docs/prd/areas/4.25-dsc.md` | TASK-330 | FLW-PLN-21 | `AC-DSC-001 ` |
| AC-DSC-002 | REQ-DSC-001 | `docs/prd/areas/4.25-dsc.md` | TASK-330 | FLW-PLN-21, FLW-FC-07 | `AC-DSC-002 ` |
| AC-DSC-003 | REQ-DSC-002 | `docs/prd/areas/4.25-dsc.md` | TASK-330 | FLW-PLN-21, FLW-FC-07, FLW-MEC-14 | `AC-DSC-003 ` |
| AC-DSC-004 | REQ-DSC-003 | `docs/prd/areas/4.25-dsc.md` | TASK-330 | FLW-PLN-21, FLW-MEC-14 | `AC-DSC-004 ` |
| AC-DSC-005 | REQ-DSC-003 | `docs/prd/areas/4.25-dsc.md` | TASK-330 | FLW-PLN-21, FLW-FC-07 | `AC-DSC-005 ` |
| AC-DSC-006 | REQ-DSC-004 | `docs/prd/areas/4.25-dsc.md` | TASK-330 | FLW-PLN-21, FLW-MEC-14 | `AC-DSC-006 ` |
| AC-DSC-007 | REQ-DSC-005 | `docs/prd/areas/4.25-dsc.md` | TASK-330 | FLW-PLN-21, FLW-MEC-14 | `AC-DSC-007 ` |
| AC-DSC-008 | REQ-DSC-005, REQ-DSC-010 | `docs/prd/areas/4.25-dsc.md` | TASK-330 | FLW-PLN-21, FLW-FC-07 | `AC-DSC-008 ` |
| AC-DSC-009 | REQ-DSC-006 | `docs/prd/areas/4.25-dsc.md` | TASK-330 | FLW-PLN-21 | `AC-DSC-009 ` |
| AC-DSC-010 | REQ-DSC-006 | `docs/prd/areas/4.25-dsc.md` | TASK-331 | FLW-MEC-14 | `AC-DSC-010 ` |
| AC-DSC-011 | REQ-DSC-005, REQ-DSC-006 | `docs/prd/areas/4.25-dsc.md` | TASK-331 | FLW-MEC-14 | `AC-DSC-011 ` |
| AC-DSC-012 | REQ-DSC-006, REQ-DSC-009 | `docs/prd/areas/4.25-dsc.md` | TASK-331 | FLW-MEC-14 | `AC-DSC-012 ` |
| AC-DSC-013 | REQ-DSC-007 | `docs/prd/areas/4.25-dsc.md` | TASK-330 | FLW-PLN-21 | `AC-DSC-013 ` |
| AC-DSC-014 | REQ-DSC-007 | `docs/prd/areas/4.25-dsc.md` | TASK-330 | FLW-PLN-21 | `AC-DSC-014 ` |
| AC-DSC-015 | REQ-DSC-007 | `docs/prd/areas/4.25-dsc.md` | TASK-330 | FLW-PLN-21 | `AC-DSC-015 ` |
| AC-DSC-016 | REQ-DSC-008 | `docs/prd/areas/4.25-dsc.md` | TASK-330 | FLW-PLN-21 | `AC-DSC-016 ` |
| AC-DSC-017 | REQ-DSC-008, REQ-DSC-010 | `docs/prd/areas/4.25-dsc.md` | TASK-330 | FLW-PLN-21 | `AC-DSC-017 ` |
| AC-DSC-018 | REQ-DSC-009 | `docs/prd/areas/4.25-dsc.md` | TASK-330 | FLW-PLN-21, FLW-FC-07 | `AC-DSC-018 ` |
| AC-DSC-019 | REQ-DSC-010 | `docs/prd/areas/4.25-dsc.md` | TASK-330 | FLW-PLN-21 | `AC-DSC-019 ` |
| AC-DSC-020 | REQ-DSC-006 | `docs/prd/areas/4.25-dsc.md` | TASK-707 | FLW-MEC-14 | `AC-DSC-020 ` |
| AC-DSC-021 | REQ-DSC-006 | `docs/prd/areas/4.25-dsc.md` | TASK-712 | FLW-MEC-14 | `AC-DSC-021 ` |
| AC-ENG-001 | REQ-ENG-002 | `docs/prd/areas/4.2-eng.md` | TASK-202 | FLW-MEC-01 | `AC-ENG-001 ` |
| AC-ENG-002 | REQ-ENG-006 | `docs/prd/areas/4.2-eng.md` | TASK-210 | FLW-PLN-07 | `AC-ENG-002 ` |
| AC-ENG-003 | REQ-ENG-004 | `docs/prd/areas/4.2-eng.md` | TASK-208 | FLW-PLN-08 | `AC-ENG-003 ` |
| AC-ENG-004 | REQ-ENG-007 | `docs/prd/areas/4.2-eng.md` | TASK-205 | FLW-PLN-05 | `AC-ENG-004 ` |
| AC-ENG-005 | REQ-ENG-005 | `docs/prd/areas/4.2-eng.md` | TASK-205 | FLW-PLN-05, FLW-MEC-04 | `AC-ENG-005 ` |
| AC-ENG-006 | REQ-ENG-011 | `docs/prd/areas/4.2-eng.md` | TASK-206 | FLW-PLN-09 | `AC-ENG-006 ` |
| AC-ENG-007 | REQ-ENG-012 | `docs/prd/areas/4.2-eng.md` | TASK-204 | FLW-MEC-07 | `AC-ENG-007 ` |
| AC-ENG-008 | REQ-ENG-013 | `docs/prd/areas/4.2-eng.md` | TASK-204 | FLW-MEC-07 | `AC-ENG-008 ` |
| AC-ENG-009 | REQ-ENG-014 | `docs/prd/areas/4.2-eng.md` | TASK-204 | FLW-MEC-07 | `AC-ENG-009 ` |
| AC-ENG-010 | REQ-ENG-017 | `docs/prd/areas/4.2-eng.md` | TASK-204 | FLW-MEC-03, FLW-MEC-07 | `AC-ENG-010 ` |
| AC-ENG-011 | REQ-ENG-018 | `docs/prd/areas/4.2-eng.md` | TASK-318 | FLW-PLN-12 | `AC-ENG-011 ` |
| AC-ENG-012 | REQ-ENG-018, REQ-ENG-022 | `docs/prd/areas/4.2-eng.md` | TASK-318 | FLW-PLN-12 | `AC-ENG-012 ` |
| AC-ENG-013 | REQ-ENG-018, REQ-ENG-024 | `docs/prd/areas/4.2-eng.md` | TASK-318 | FLW-PLN-12, FLW-PLN-13 | `AC-ENG-013 ` |
| AC-ENG-014 | REQ-ENG-019 | `docs/prd/areas/4.2-eng.md` | TASK-318 | FLW-PLN-13, FLW-MEC-12 | `AC-ENG-014 ` |
| AC-ENG-015 | REQ-ENG-019, REQ-ENG-020 | `docs/prd/areas/4.2-eng.md` | TASK-318 | FLW-MEC-12 | `AC-ENG-015 ` |
| AC-ENG-016 | REQ-ENG-019, REQ-ENG-020 | `docs/prd/areas/4.2-eng.md` | TASK-318 | FLW-MEC-12 | `AC-ENG-016 ` |
| AC-ENG-017 | REQ-ENG-020, REQ-ENG-021 | `docs/prd/areas/4.2-eng.md` | TASK-318 | FLW-PLN-14, FLW-MEC-12 | `AC-ENG-017 ` |
| AC-ENG-018 | REQ-ENG-020, REQ-ENG-021 | `docs/prd/areas/4.2-eng.md` | TASK-318 | FLW-PLN-14, FLW-MEC-12 | `AC-ENG-018 ` |
| AC-ENG-019 | REQ-ENG-020 | `docs/prd/areas/4.2-eng.md` | TASK-318 | — (AC-only: integration or unit test) | `AC-ENG-019 ` |
| AC-ENG-020 | REQ-ENG-020, REQ-ENG-025 | `docs/prd/areas/4.2-eng.md` | TASK-318 | — (AC-only: integration or unit test) | `AC-ENG-020 ` |
| AC-ENG-021 | REQ-ENG-019, REQ-ENG-024 | `docs/prd/areas/4.2-eng.md` | TASK-318 | FLW-PLN-14, FLW-MEC-12 | `AC-ENG-021 ` |
| AC-ENG-022 | REQ-ENG-019, REQ-ENG-024 | `docs/prd/areas/4.2-eng.md` | TASK-318 | FLW-PLN-14, FLW-MEC-12 | `AC-ENG-022 ` |
| AC-ENG-023 | REQ-ENG-021 | `docs/prd/areas/4.2-eng.md` | TASK-318 | FLW-PLN-14 | `AC-ENG-023 ` |
| AC-ENG-024 | REQ-ENG-022 | `docs/prd/areas/4.2-eng.md` | TASK-318 | FLW-MEC-12 | `AC-ENG-024 ` |
| AC-ENG-025 | REQ-ENG-022 | `docs/prd/areas/4.2-eng.md` | TASK-318 | FLW-MEC-12 | `AC-ENG-025 ` |
| AC-ENG-026 | REQ-ENG-021 | `docs/prd/areas/4.2-eng.md` | TASK-318 | FLW-PLN-14 | `AC-ENG-026 ` |
| AC-ENG-027 | REQ-ENG-020, REQ-ENG-021, REQ-ENG-024 | `docs/prd/areas/4.2-eng.md` | TASK-318 | FLW-PLN-13, FLW-PLN-14, FLW-MEC-12 | `AC-ENG-027 ` |
| AC-ENG-028 | REQ-ENG-023 | `docs/prd/areas/4.2-eng.md` | TASK-318 | FLW-PLN-13, FLW-MEC-12 | `AC-ENG-028 ` |
| AC-ENG-029 | REQ-ENG-024 | `docs/prd/areas/4.2-eng.md` | TASK-318 | FLW-PLN-07, FLW-PLN-14 | `AC-ENG-029 ` |
| AC-ENG-030 | REQ-ENG-024 | `docs/prd/areas/4.2-eng.md` | TASK-318 | FLW-PLN-14, FLW-MEC-12 | `AC-ENG-030 ` |
| AC-ENG-031 | REQ-ENG-025 | `docs/prd/areas/4.2-eng.md` | TASK-318 | FLW-PLN-12 | `AC-ENG-031 ` |
| AC-ENG-032 | REQ-ENG-026 | `docs/prd/areas/4.2-eng.md` | TASK-323 | FLW-PLN-17, FLW-PLN-18 | `AC-ENG-032 ` |
| AC-ENG-033 | REQ-ENG-027 | `docs/prd/areas/4.2-eng.md` | TASK-325 | FLW-PLN-17, FLW-PLN-18 | `AC-ENG-033 ` |
| AC-ENG-034 | REQ-ENG-027, REQ-ENG-023 | `docs/prd/areas/4.2-eng.md` | TASK-323 | FLW-PLN-17, FLW-PLN-18 | `AC-ENG-034 ` |
| AC-ENG-035 | REQ-ENG-028 | `docs/prd/areas/4.2-eng.md` | TASK-323 | FLW-PLN-17, FLW-PLN-18 | `AC-ENG-035 ` |
| AC-ENG-036 | REQ-ENG-028, REQ-030 | `docs/prd/areas/4.2-eng.md` | TASK-323 | FLW-PLN-17 | `AC-ENG-036 ` |
| AC-ENG-037 | REQ-ENG-029 | `docs/prd/areas/4.2-eng.md` | TASK-323 | FLW-PLN-17 | `AC-ENG-037 ` |
| AC-ENG-038 | REQ-ENG-030 | `docs/prd/areas/4.2-eng.md` | TASK-324 | FLW-PLN-17, FLW-PLN-18 | `AC-ENG-038 ` |
| AC-ENG-039 | REQ-ENG-030, REQ-ENG-026 | `docs/prd/areas/4.2-eng.md` | TASK-323 | FLW-PLN-17, FLW-PLN-18 | `AC-ENG-039 ` |
| AC-ENG-040 | REQ-ENG-028 | `docs/prd/areas/4.2-eng.md` | TASK-323 | FLW-PLN-17 | `AC-ENG-040 ` |
| AC-ENG-041 | REQ-ENG-027, REQ-ENG-028 | `docs/prd/areas/4.2-eng.md` | TASK-323 | FLW-PLN-17 | `AC-ENG-041 ` |
| AC-FUP-001 | REQ-FUP-003 | `docs/prd/areas/8.1-fup.md` | TASK-114 | FLW-MEC-11 | `AC-FUP-001 ` |
| AC-FUP-002 | REQ-FUP-002 | `docs/prd/areas/8.1-fup.md` | TASK-114 | FLW-MEC-11 | `AC-FUP-002 ` |
| AC-FUP-003 | REQ-FUP-005 | `docs/prd/areas/8.1-fup.md` | TASK-114 | FLW-MEC-11 | `AC-FUP-003 ` |
| AC-FUP-004 | REQ-FUP-006 | `docs/prd/areas/8.1-fup.md` | TASK-115 | FLW-MEC-11 | `AC-FUP-004 ` |
| AC-FUP-005 | REQ-FUP-002 | `docs/prd/areas/8.1-fup.md` | TASK-114 | FLW-MEC-11 | `AC-FUP-005 ` |
| AC-FUP-006 | REQ-FUP-009 | `docs/prd/areas/8.1-fup.md` | TASK-114 | FLW-MEC-11 | `AC-FUP-006 ` |
| AC-FUP-007 | REQ-FUP-013 | `docs/prd/areas/8.1-fup.md` | TASK-705 | FLW-MEC-11 | `AC-FUP-007 ` |
| AC-FUP-008 | REQ-FUP-002 | `docs/prd/areas/8.1-fup.md` | TASK-114 | FLW-MEC-11 | `AC-FUP-008 ` |
| AC-FUP-009 | REQ-FUP-007 | `docs/prd/areas/8.1-fup.md` | TASK-115 | FLW-MEC-11 | `AC-FUP-009 ` |
| AC-IAM-001 | REQ-IAM-004 | `docs/prd/areas/4.18-iam.md` | TASK-107 | FLW-AM-01 | `AC-IAM-001 ` |
| AC-IAM-002 | REQ-IAM-004 | `docs/prd/areas/4.18-iam.md` | TASK-107 | FLW-AM-01 | `AC-IAM-002 ` |
| AC-IAM-003 | REQ-IAM-003 | `docs/prd/areas/4.18-iam.md` | TASK-107 | FLW-SA-06 | `AC-IAM-003 ` |
| AC-IAM-004 | REQ-IAM-002 | `docs/prd/areas/4.18-iam.md` | TASK-107 | FLW-AM-01 | `AC-IAM-004 ` |
| AC-IAM-005 | REQ-IAM-008 | `docs/prd/areas/4.18-iam.md` | TASK-122 | FLW-AM-06 | `AC-IAM-005 ` |
| AC-IAM-006 | REQ-IAM-010 | `docs/prd/areas/4.18-iam.md` | TASK-111 | FLW-PLN-01, FLW-SA-08 | `AC-IAM-006 ` |
| AC-IAM-007 | REQ-IAM-011 | `docs/prd/areas/4.18-iam.md` | TASK-616 | FLW-SA-08 | `AC-IAM-007 ` |
| AC-IAM-008 | REQ-IAM-012, REQ-IAM-013 | `docs/prd/areas/4.18-iam.md` | TASK-310 | FLW-AM-06 | `AC-IAM-008 ` |
| AC-IAM-009 | REQ-IAM-012, REQ-IAM-013 | `docs/prd/areas/4.18-iam.md` | TASK-119 | FLW-AM-01 | `AC-IAM-009 ` |
| AC-IAM-010 | REQ-IAM-014 | `docs/prd/areas/4.18-iam.md` | TASK-703 | FLW-AM-06, FLW-ACC-01 | `AC-IAM-010 ` |
| AC-INV-001 | REQ-INV-004 | `docs/prd/areas/4.13-inv.md` | TASK-303 | FLW-WHM-03 | `AC-INV-001 ` |
| AC-INV-002 | REQ-INV-005 | `docs/prd/areas/4.13-inv.md` | TASK-303 | FLW-WHM-03 | `AC-INV-002 ` |
| AC-INV-003 | REQ-INV-010 | `docs/prd/areas/4.13-inv.md` | TASK-310 | FLW-WHM-05 | `AC-INV-003 ` |
| AC-INV-004 | REQ-INV-011 | `docs/prd/areas/4.13-inv.md` | TASK-310 | FLW-WHM-05, FLW-PLN-20 | `AC-INV-004 ` |
| AC-INV-005 | REQ-INV-003 | `docs/prd/areas/4.13-inv.md` | TASK-302 | FLW-WHM-04 | `AC-INV-005 ` |
| AC-INV-006 | REQ-INV-013 | `docs/prd/areas/4.13-inv.md` | TASK-311 | FLW-SA-08 | `AC-INV-006 ` |
| AC-INV-007 | REQ-INV-016 | `docs/prd/areas/4.13-inv.md` | TASK-321 | FLW-WHM-01, FLW-WHM-03, FLW-WHM-04 | `AC-INV-007 ` |
| AC-INV-008 | REQ-INV-016, REQ-STK-003 | `docs/prd/areas/4.13-inv.md` | TASK-306 | FLW-WHM-01 | `AC-INV-008 ` |
| AC-INV-009 | REQ-INV-016, REQ-INV-017 | `docs/prd/areas/4.13-inv.md` | TASK-321 | FLW-WHM-11 | `AC-INV-009 ` |
| AC-INV-010 | REQ-INV-017 | `docs/prd/areas/4.13-inv.md` | TASK-321 | FLW-WHM-04 | `AC-INV-010 ` |
| AC-INV-011 | REQ-INV-018 | `docs/prd/areas/4.13-inv.md` | TASK-321 | FLW-WHM-01, FLW-WHM-03, FLW-WHM-05, FLW-APR-04, FLW-SA-08 | `AC-INV-011 ` |
| AC-INV-012 | REQ-INV-018, REQ-TYR-006, REQ-TYR-007 | `docs/prd/areas/4.13-inv.md` | TASK-503 | FLW-WHM-01, FLW-WHM-06, FLW-WHM-07, FLW-WHM-08, FLW-WHM-09 | `AC-INV-012 ` |
| AC-INV-013 | REQ-INV-019 | `docs/prd/areas/4.13-inv.md` | TASK-321 | FLW-WHM-03, FLW-WHM-04 | `AC-INV-013 ` |
| AC-INV-014 | REQ-INV-019 | `docs/prd/areas/4.13-inv.md` | TASK-321 | FLW-WHM-03, FLW-WHM-04, FLW-SA-08 | `AC-INV-014 ` |
| AC-INV-015 | REQ-INV-020, REQ-INV-003 | `docs/prd/areas/4.13-inv.md` | TASK-321 | FLW-WHM-04 | `AC-INV-015 ` |
| AC-INV-016 | REQ-INV-020 | `docs/prd/areas/4.13-inv.md` | TASK-321 | FLW-WHM-04 | `AC-INV-016 ` |
| AC-INV-017 | REQ-INV-015 | `docs/prd/areas/4.13-inv.md` | TASK-321 | FLW-SA-11 | `AC-INV-017 ` |
| AC-INV-018 | REQ-INV-015 | `docs/prd/areas/4.13-inv.md` | TASK-321 | FLW-WHM-01, FLW-WHM-02, FLW-WHM-03, FLW-WHM-05, FLW-WHM-06, FLW-WHM-09, FLW-SA-11 | `AC-INV-018 ` |
| AC-INV-019 | REQ-INV-021 | `docs/prd/areas/4.13-inv.md` | TASK-321 | — (AC-only: integration or unit test) | `AC-INV-019 ` |
| AC-INV-020 | REQ-INV-021, REQ-INV-016 | `docs/prd/areas/4.13-inv.md` | TASK-321 | FLW-WHM-03 | `AC-INV-020 ` |
| AC-INV-021 | REQ-INV-022 | `docs/prd/areas/4.13-inv.md` | TASK-322 | FLW-PLN-16 | `AC-INV-021 ` |
| AC-INV-022 | REQ-INV-023 | `docs/prd/areas/4.13-inv.md` | TASK-322 | FLW-WHM-11 | `AC-INV-022 ` |
| AC-INV-023 | REQ-INV-024, REQ-INV-016 | `docs/prd/areas/4.13-inv.md` | TASK-322 | FLW-WHM-11 | `AC-INV-023 ` |
| AC-INV-024 | REQ-INV-024, REQ-INV-009 | `docs/prd/areas/4.13-inv.md` | TASK-507 | FLW-WHM-11 | `AC-INV-024 ` |
| AC-INV-025 | REQ-INV-025 | `docs/prd/areas/4.13-inv.md` | TASK-322 | FLW-PLN-16 | `AC-INV-025 ` |
| AC-INV-026 | REQ-INV-026 | `docs/prd/areas/4.13-inv.md` | TASK-322 | FLW-PLN-16, FLW-WHM-11 | `AC-INV-026 ` |
| AC-INV-027 | REQ-INV-026, REQ-INV-023 | `docs/prd/areas/4.13-inv.md` | TASK-322 | FLW-PLN-16, FLW-WHM-11 | `AC-INV-027 ` |
| AC-INV-028 | REQ-INV-027 | `docs/prd/areas/4.13-inv.md` | TASK-328 | FLW-WHM-13, FLW-PLN-20 | `AC-INV-028 ` |
| AC-INV-029 | REQ-INV-028 | `docs/prd/areas/4.13-inv.md` | TASK-328 | FLW-WHM-13 | `AC-INV-029 ` |
| AC-INV-030 | REQ-INV-028 | `docs/prd/areas/4.13-inv.md` | TASK-328 | FLW-WHM-13 | `AC-INV-030 ` |
| AC-INV-031 | REQ-INV-028 | `docs/prd/areas/4.13-inv.md` | TASK-328 | FLW-WHM-13 | `AC-INV-031 ` |
| AC-INV-032 | REQ-INV-029 | `docs/prd/areas/4.13-inv.md` | TASK-328 | FLW-WHM-13, FLW-PLN-20 | `AC-INV-032 ` |
| AC-INV-033 | REQ-INV-029 | `docs/prd/areas/4.13-inv.md` | TASK-328 | FLW-APR-03, FLW-PLN-20 | `AC-INV-033 ` |
| AC-INV-034 | REQ-INV-029 | `docs/prd/areas/4.13-inv.md` | TASK-328 | FLW-APR-03, FLW-PLN-20 | `AC-INV-034 ` |
| AC-INV-035 | REQ-INV-029 | `docs/prd/areas/4.13-inv.md` | TASK-328 | FLW-APR-03, FLW-PLN-20 | `AC-INV-035 ` |
| AC-INV-036 | REQ-INV-029 | `docs/prd/areas/4.13-inv.md` | TASK-328 | FLW-APR-03, FLW-PLN-20 | `AC-INV-036 ` |
| AC-INV-037 | REQ-INV-029 | `docs/prd/areas/4.13-inv.md` | TASK-328 | FLW-WHM-13 | `AC-INV-037 ` |
| AC-INV-038 | REQ-INV-030 | `docs/prd/areas/4.13-inv.md` | TASK-328 | FLW-WHM-05, FLW-APR-04, FLW-PLN-20 | `AC-INV-038 ` |
| AC-INV-039 | REQ-INV-031 | `docs/prd/areas/4.13-inv.md` | TASK-328 | FLW-PLN-20 | `AC-INV-039 ` |
| AC-MBL-001 | REQ-MBL-001 | `docs/prd/areas/4.5a-mbl.md` | TASK-405 | FLW-MEC-09 | `AC-MBL-001 ` |
| AC-MBL-002 | REQ-MBL-004 | `docs/prd/areas/4.5a-mbl.md` | TASK-406 | FLW-MEC-09, FLW-SA-07 | `AC-MBL-002 ` |
| AC-MBL-003 | REQ-MBL-005 | `docs/prd/areas/4.5a-mbl.md` | TASK-405 | FLW-MEC-09 | `AC-MBL-003 ` |
| AC-MBL-004 | REQ-MBL-006 | `docs/prd/areas/4.5a-mbl.md` | TASK-405 | FLW-MEC-09 | `AC-MBL-004 ` |
| AC-MEC-001 | REQ-MEC-002 | `docs/prd/areas/4.5-mec.md` | TASK-402 | FLW-MEC-01 | `AC-MEC-001 ` |
| AC-MEC-002 | REQ-MEC-003 | `docs/prd/areas/4.5-mec.md` | TASK-402 | FLW-MEC-02 | `AC-MEC-002 ` |
| AC-MEC-003 | BR-07 | `docs/prd/areas/4.5-mec.md` | TASK-402 | FLW-MEC-01 | `AC-MEC-003 ` |
| AC-MEC-004 | REQ-MEC-008 | `docs/prd/areas/4.5-mec.md` | TASK-402 | FLW-MEC-01 | `AC-MEC-004 ` |
| AC-MEC-005 | REQ-MEC-009 | `docs/prd/areas/4.5-mec.md` | TASK-402 | FLW-MEC-01, FLW-SA-07 | `AC-MEC-005 ` |
| AC-MEC-006 | REQ-MEC-011 | `docs/prd/areas/4.5-mec.md` | TASK-325 | FLW-MEC-13 | `AC-MEC-006 ` |
| AC-MEC-007 | REQ-MEC-013 | `docs/prd/areas/4.5-mec.md` | TASK-325 | FLW-MEC-13 | `AC-MEC-007 ` |
| AC-MEC-008 | REQ-MEC-012 | `docs/prd/areas/4.5-mec.md` | TASK-325 | FLW-MEC-13 | `AC-MEC-008 ` |
| AC-MEC-009 | REQ-MEC-011, REQ-MEC-013 | `docs/prd/areas/4.5-mec.md` | TASK-325 | FLW-MEC-13 | `AC-MEC-009 ` |
| AC-MOB-001 | REQ-SPKD-005 | `docs/prd/areas/4.20-mob.md` | TASK-708 | FLW-MEC-06, FLW-SA-07 | `AC-MOB-001 ` |
| AC-MOB-003 | REQ-MOB-001 | `docs/prd/areas/4.20-mob.md` | TASK-704 | FLW-DRV-01 | `AC-MOB-003 ` |
| AC-MOB-005 | REQ-MOB-010 | `docs/prd/areas/4.20-mob.md` | TASK-712 | FLW-MEC-06 | `AC-MOB-005 ` |
| AC-MOB-006 | REQ-MOB-011, REQ-MOB-012 | `docs/prd/areas/4.20-mob.md` | TASK-327 | — (AC-only: integration or unit test) | `AC-MOB-006 ` |
| AC-MOB-007 | REQ-MOB-013 | `docs/prd/areas/4.20-mob.md` | TASK-327 | — (AC-only: integration or unit test) | `AC-MOB-007 ` |
| AC-MOB-008 | REQ-MOB-014 | `docs/prd/areas/4.20-mob.md` | TASK-327 | — (AC-only: integration or unit test) | `AC-MOB-008 ` |
| AC-PLC-001 | REQ-PLC-003 | `docs/prd/areas/4.6-plc.md` | TASK-508 | FLW-MEC-03 | `AC-PLC-001 ` |
| AC-PLC-002 | REQ-PLC-006 | `docs/prd/areas/4.6-plc.md` | TASK-508 | FLW-MEC-03 | `AC-PLC-002 ` |
| AC-PLC-003 | REQ-PLC-005 | `docs/prd/areas/4.6-plc.md` | TASK-508 | FLW-MEC-03 | `AC-PLC-003 ` |
| AC-PLC-004 | REQ-PLC-007 | `docs/prd/areas/4.6-plc.md` | TASK-508 | FLW-MEC-03 | `AC-PLC-004 ` |
| AC-PLC-005 | REQ-PLC-012 | `docs/prd/areas/4.6-plc.md` | TASK-509 | FLW-FC-01 | `AC-PLC-005 ` |
| AC-PLC-006 | REQ-PLC-010 | `docs/prd/areas/4.6-plc.md` | TASK-509 | FLW-MEC-03 | `AC-PLC-006 ` |
| AC-PLC-007 | REQ-PLC-017 | `docs/prd/areas/4.6-plc.md` | TASK-116 | FLW-MEC-03, FLW-SA-05 | `AC-PLC-007 ` |
| AC-PLC-008 | REQ-PLC-018 | `docs/prd/areas/4.6-plc.md` | TASK-512 | FLW-APR-08, FLW-SA-01 | `AC-PLC-008 ` |
| AC-PLC-009 | REQ-PLC-019 | `docs/prd/areas/4.6-plc.md` | TASK-508 | FLW-MEC-03 | `AC-PLC-009 ` |
| AC-PLC-010 | REQ-PLC-017 | `docs/prd/areas/4.6-plc.md` | TASK-116 | FLW-MEC-03, FLW-SA-05 | `AC-PLC-010 ` |
| AC-PM-001 | REQ-PM-001 | `docs/prd/areas/4.11-pm.md` | TASK-607 | — (AC-only: integration or unit test) | `AC-PM-001 ` |
| AC-PM-002 | REQ-PM-004 | `docs/prd/areas/4.11-pm.md` | TASK-609 | FLW-SA-04, FLW-DRV-01 | `AC-PM-002 ` |
| AC-PM-003 | REQ-PM-001 | `docs/prd/areas/4.11-pm.md` | TASK-607 | FLW-PLN-02 | `AC-PM-003 ` |
| AC-PM-004 | REQ-PM-010 | `docs/prd/areas/4.11-pm.md` | TASK-608 | FLW-PLN-08 | `AC-PM-004 ` |
| AC-PM-005 | REQ-PM-009 | `docs/prd/areas/4.11-pm.md` | TASK-607 | FLW-PLN-02 | `AC-PM-005 ` |
| AC-PTR-001 | REQ-PTR-001 | `docs/prd/areas/4.12a-ptr.md` | TASK-315 | — (AC-only: integration or unit test) | `AC-PTR-001 ` |
| AC-PTR-002 | REQ-PTR-002 | `docs/prd/areas/4.12a-ptr.md` | TASK-315 | — (AC-only: integration or unit test) | `AC-PTR-002 ` |
| AC-PTR-003 | REQ-PTR-002 | `docs/prd/areas/4.12a-ptr.md` | TASK-315 | — (AC-only: integration or unit test) | `AC-PTR-003 ` |
| AC-PTR-004 | REQ-PTR-003 | `docs/prd/areas/4.12a-ptr.md` | TASK-515 | — (AC-only: integration or unit test) | `AC-PTR-004 ` |
| AC-PTR-005 | REQ-PTR-004 | `docs/prd/areas/4.12a-ptr.md` | TASK-516 | — (AC-only: integration or unit test) | `AC-PTR-005 ` |
| AC-PTR-006 | REQ-PTR-005 | `docs/prd/areas/4.12a-ptr.md` | TASK-516 | — (AC-only: integration or unit test) | `AC-PTR-006 ` |
| AC-PUR-001 | REQ-PUR-003 | `docs/prd/areas/4.4a-pur.md` | TASK-309 | FLW-FC-01 | `AC-PUR-001 ` |
| AC-PUR-002 | REQ-PUR-003 | `docs/prd/areas/4.4a-pur.md` | TASK-309 | FLW-FC-01 | `AC-PUR-002 ` |
| AC-PUR-003 | REQ-PUR-006 | `docs/prd/areas/4.4a-pur.md` | TASK-309 | FLW-FC-01 | `AC-PUR-003 ` |
| AC-PUR-004 | REQ-PUR-009 | `docs/prd/areas/4.4a-pur.md` | TASK-513 | FLW-APR-03 | `AC-PUR-004 ` |
| AC-PUR-005 | REQ-PUR-003 | `docs/prd/areas/4.4a-pur.md` | TASK-309 | FLW-FC-01 | `AC-PUR-005 ` |
| AC-PUR-006 | REQ-PUR-002 | `docs/prd/areas/4.4a-pur.md` | TASK-309 | FLW-FC-01 | `AC-PUR-006 ` |
| AC-PUR-007 | REQ-PUR-005, REQ-TYR-007 | `docs/prd/areas/4.4a-pur.md` | TASK-508 | FLW-MEC-03 | `AC-PUR-007 ` |
| AC-PUR-008 | REQ-PUR-005, REQ-TYR-007 | `docs/prd/areas/4.4a-pur.md` | TASK-513 | FLW-APR-03, FLW-APR-05 | `AC-PUR-008 ` |
| AC-PUR-009 | REQ-PUR-010 | `docs/prd/areas/4.4a-pur.md` | TASK-324 | FLW-FC-06 | `AC-PUR-009 ` |
| AC-PUR-010 | REQ-PUR-011 | `docs/prd/areas/4.4a-pur.md` | TASK-324 | FLW-FC-06 | `AC-PUR-010 ` |
| AC-PUR-011 | REQ-PUR-012 | `docs/prd/areas/4.4a-pur.md` | TASK-324 | FLW-FC-06 | `AC-PUR-011 ` |
| AC-PUR-012 | REQ-PUR-013 | `docs/prd/areas/4.4a-pur.md` | TASK-324 | FLW-FC-06 | `AC-PUR-012 ` |
| AC-PUR-013 | REQ-PUR-014 | `docs/prd/areas/4.4a-pur.md` | TASK-324 | FLW-FC-06 | `AC-PUR-013 ` |
| AC-PUR-014 | REQ-PUR-011, REQ-PUR-014 | `docs/prd/areas/4.4a-pur.md` | TASK-324 | FLW-FC-06 | `AC-PUR-014 ` |
| AC-REG-001 | REQ-REG-004 | `docs/prd/areas/4.3-reg.md` | TASK-207 | FLW-PLN-01 | `AC-REG-001 ` |
| AC-REG-002 | REQ-REG-001 | `docs/prd/areas/4.3-reg.md` | TASK-207 | FLW-PLN-01 | `AC-REG-002 ` |
| AC-REG-003 | REQ-REG-006 | `docs/prd/areas/4.3-reg.md` | TASK-212 | FLW-PLN-08 | `AC-REG-003 ` |
| AC-REG-004 | REQ-REG-001, REQ-SPK-018 | `docs/prd/areas/4.3-reg.md` | TASK-319 | FLW-PLN-01 | `AC-REG-004 ` |
| AC-REG-005 | REQ-REG-003 | `docs/prd/areas/4.3-reg.md` | TASK-208 | FLW-PLN-01, FLW-PLN-08 | `AC-REG-005 ` |
| AC-REG-006 | REQ-REG-003, REQ-REG-004 | `docs/prd/areas/4.3-reg.md` | TASK-319 | FLW-PLN-12 | `AC-REG-006 ` |
| AC-REG-007 | REQ-REG-009 | `docs/prd/areas/4.3-reg.md` | TASK-320 | FLW-PLN-15 | `AC-REG-007 ` |
| AC-REG-008 | REQ-REG-009, REQ-SPK-028 | `docs/prd/areas/4.3-reg.md` | TASK-320 | FLW-PLN-12, FLW-PLN-15 | `AC-REG-008 ` |
| AC-REG-009 | REQ-REG-009 | `docs/prd/areas/4.3-reg.md` | TASK-320 | FLW-PLN-15 | `AC-REG-009 ` |
| AC-REG-010 | REQ-REG-003, REQ-SPK-017, REQ-SPK-027 | `docs/prd/areas/4.3-reg.md` | TASK-320 | FLW-PLN-12, FLW-PLN-15 | `AC-REG-010 ` |
| AC-REG-011 | REQ-ENG-026, REQ-ENG-028 | `docs/prd/areas/4.3-reg.md` | TASK-323 | — (AC-only: integration or unit test) | `AC-REG-011 ` |
| AC-SCH-001 | REQ-SCH-002, REQ-SCH-004 | `docs/prd/areas/4.17-sch.md` | TASK-613 | FLW-PLN-04 | `AC-SCH-001 ` |
| AC-SCH-002 | REQ-SCH-002 | `docs/prd/areas/4.17-sch.md` | TASK-612 | FLW-PLN-04 | `AC-SCH-002 ` |
| AC-SCH-003 | REQ-SCH-003 | `docs/prd/areas/4.17-sch.md` | TASK-613 | FLW-PLN-04 | `AC-SCH-003 ` |
| AC-SCH-004 | REQ-SCH-002 | `docs/prd/areas/4.17-sch.md` | TASK-612 | FLW-PLN-04, FLW-FC-01 | `AC-SCH-004 ` |
| AC-SCH-005 | REQ-SCH-007 | `docs/prd/areas/4.17-sch.md` | TASK-613 | FLW-APR-09 | `AC-SCH-005 ` |
| AC-SCH-006 | REQ-SCH-008 | `docs/prd/areas/4.17-sch.md` | TASK-326 | — (AC-only: integration or unit test) | `AC-SCH-006 ` |
| AC-SCH-007 | REQ-SCH-009 | `docs/prd/areas/4.17-sch.md` | TASK-326 | — (AC-only: integration or unit test) | `AC-SCH-007 ` |
| AC-SCH-008 | REQ-SCH-010, REQ-SCH-004, REQ-SCH-007 | `docs/prd/areas/4.17-sch.md` | TASK-326 | — (AC-only: integration or unit test) | `AC-SCH-008 ` |
| AC-SPK-001 | REQ-SPK-006 | `docs/prd/areas/4.1-spk.md` | TASK-122 | FLW-APR-01 | `AC-SPK-001 ` |
| AC-SPK-002 | REQ-SPK-005 | `docs/prd/areas/4.1-spk.md` | TASK-202 | FLW-APR-01 | `AC-SPK-002 ` |
| AC-SPK-003 | REQ-SPK-004 | `docs/prd/areas/4.1-spk.md` | TASK-207 | FLW-PLN-01 | `AC-SPK-003 ` |
| AC-SPK-004 | REQ-SPK-008 | `docs/prd/areas/4.1-spk.md` | TASK-507 | FLW-APR-05 | `AC-SPK-004 ` |
| AC-SPK-005 | REQ-SPK-007 | `docs/prd/areas/4.1-spk.md` | TASK-122 | FLW-PLN-03 | `AC-SPK-005 ` |
| AC-SPK-006 | REQ-SPK-006 | `docs/prd/areas/4.1-spk.md` | TASK-122 | FLW-APR-01 | `AC-SPK-006 ` |
| AC-SPK-007 | REQ-SPK-018 | `docs/prd/areas/4.1-spk.md` | TASK-319 | FLW-PLN-12 | `AC-SPK-007 ` |
| AC-SPK-008 | REQ-SPK-018, REQ-SPK-023 | `docs/prd/areas/4.1-spk.md` | TASK-319 | FLW-PLN-12 | `AC-SPK-008 ` |
| AC-SPK-009 | REQ-SPK-019 | `docs/prd/areas/4.1-spk.md` | TASK-319 | FLW-PLN-12 | `AC-SPK-009 ` |
| AC-SPK-010 | REQ-SPK-019 | `docs/prd/areas/4.1-spk.md` | TASK-319 | FLW-PLN-12 | `AC-SPK-010 ` |
| AC-SPK-011 | REQ-SPK-020 | `docs/prd/areas/4.1-spk.md` | TASK-319 | FLW-PLN-12 | `AC-SPK-011 ` |
| AC-SPK-012 | REQ-SPK-021 | `docs/prd/areas/4.1-spk.md` | TASK-319 | FLW-PLN-12 | `AC-SPK-012 ` |
| AC-SPK-013 | REQ-SPK-021, REQ-SPK-023 | `docs/prd/areas/4.1-spk.md` | TASK-319 | FLW-PLN-12 | `AC-SPK-013 ` |
| AC-SPK-014 | REQ-SPK-022 | `docs/prd/areas/4.1-spk.md` | TASK-319 | FLW-PLN-12 | `AC-SPK-014 ` |
| AC-SPK-015 | REQ-SPK-022 | `docs/prd/areas/4.1-spk.md` | TASK-319 | FLW-PLN-12, FLW-PLN-13 | `AC-SPK-015 ` |
| AC-SPK-016 | REQ-SPK-022, REQ-SPK-023 | `docs/prd/areas/4.1-spk.md` | TASK-319 | FLW-PLN-14 | `AC-SPK-016 ` |
| AC-SPK-017 | REQ-SPK-023 | `docs/prd/areas/4.1-spk.md` | TASK-319 | FLW-PLN-12 | `AC-SPK-017 ` |
| AC-SPK-018 | REQ-SPK-022 | `docs/prd/areas/4.1-spk.md` | TASK-319 | FLW-PLN-14 | `AC-SPK-018 ` |
| AC-SPK-019 | REQ-SPK-022 | `docs/prd/areas/4.1-spk.md` | TASK-319 | FLW-PLN-14 | `AC-SPK-019 ` |
| AC-SPK-020 | REQ-SPK-024 | `docs/prd/areas/4.1-spk.md` | TASK-320 | FLW-PLN-01, FLW-PLN-15 | `AC-SPK-020 ` |
| AC-SPK-021 | REQ-SPK-024, BR-18 | `docs/prd/areas/4.1-spk.md` | TASK-320 | FLW-PLN-15 | `AC-SPK-021 ` |
| AC-SPK-022 | REQ-SPK-024, BR-18 | `docs/prd/areas/4.1-spk.md` | TASK-320 | FLW-PLN-15 | `AC-SPK-022 ` |
| AC-SPK-023 | REQ-SPK-025 | `docs/prd/areas/4.1-spk.md` | TASK-320 | FLW-PLN-15, FLW-SA-11 | `AC-SPK-023 ` |
| AC-SPK-024 | REQ-SPK-025 | `docs/prd/areas/4.1-spk.md` | TASK-320 | FLW-SA-11 | `AC-SPK-024 ` |
| AC-SPK-025 | REQ-SPK-026 | `docs/prd/areas/4.1-spk.md` | TASK-329 | FLW-PLN-15 | `AC-SPK-025 ` |
| AC-SPK-026 | REQ-SPK-027 | `docs/prd/areas/4.1-spk.md` | TASK-329 | FLW-PLN-15 | `AC-SPK-026 ` |
| AC-SPK-027 | REQ-SPK-028, REQ-REG-009 | `docs/prd/areas/4.1-spk.md` | TASK-329 | FLW-PLN-12, FLW-PLN-15 | `AC-SPK-027 ` |
| AC-SPK-028 | REQ-SPK-028, REQ-REG-009 | `docs/prd/areas/4.1-spk.md` | TASK-320 | FLW-PLN-12, FLW-PLN-15 | `AC-SPK-028 ` |
| AC-SPK-029 | REQ-SPK-029 | `docs/prd/areas/4.1-spk.md` | TASK-320 | FLW-PLN-15 | `AC-SPK-029 ` |
| AC-SPK-030 | REQ-SPK-026, REQ-SPK-028, REQ-REG-009 | `docs/prd/areas/4.1-spk.md` | TASK-329 | FLW-PLN-15 | `AC-SPK-030 ` |
| AC-SPK-031 | REQ-SPK-019, REQ-SPK-020 | `docs/prd/areas/4.1-spk.md` | TASK-324 | — (AC-only: integration or unit test) | `AC-SPK-031 ` |
| AC-SPK-032 | REQ-SPK-019, REQ-SPK-020 | `docs/prd/areas/4.1-spk.md` | TASK-324 | — (AC-only: integration or unit test) | `AC-SPK-032 ` |
| AC-SPKD-008 | REQ-SPKD-008 | `docs/prd/areas/4.2-eng.md` | TASK-703 | FLW-MEC-07 | `AC-SPKD-008 ` |
| AC-STK-001 | REQ-STK-004 | `docs/prd/areas/4.4-stk.md` | TASK-307 | FLW-WHM-01 | `AC-STK-001 ` |
| AC-STK-003 | REQ-STK-002 | `docs/prd/areas/4.4-stk.md` | TASK-306 | FLW-WHM-01 | `AC-STK-003 ` |
| AC-STK-004 | REQ-STK-006 | `docs/prd/areas/4.4-stk.md` | TASK-507 | FLW-WHM-01 | `AC-STK-004 ` |
| AC-STK-005 | REQ-STK-008 | `docs/prd/areas/4.4-stk.md` | TASK-308 | FLW-PLN-05, FLW-WHM-02 | `AC-STK-005 ` |
| AC-STK-006 | REQ-STK-004, REQ-PUR-008 | `docs/prd/areas/4.4-stk.md` | TASK-307 | FLW-WHM-01 | `AC-STK-006 ` |
| AC-STK-007 | REQ-STK-013 | `docs/prd/areas/4.4-stk.md` | TASK-324 | FLW-WHM-12 | `AC-STK-007 ` |
| AC-STK-008 | REQ-STK-014 | `docs/prd/areas/4.4-stk.md` | TASK-324 | FLW-WHM-12 | `AC-STK-008 ` |
| AC-STK-009 | REQ-STK-015 | `docs/prd/areas/4.4-stk.md` | TASK-324 | FLW-WHM-12 | `AC-STK-009 ` |
| AC-STK-010 | REQ-STK-016 | `docs/prd/areas/4.4-stk.md` | TASK-324 | FLW-WHM-12 | `AC-STK-010 ` |
| AC-STK-011 | REQ-STK-016 | `docs/prd/areas/4.4-stk.md` | TASK-324 | FLW-WHM-12 | `AC-STK-011 ` |
| AC-STK-017 | REQ-STK-014, REQ-STK-006 | `docs/prd/areas/4.4-stk.md` | TASK-507 | FLW-WHM-12 | `AC-STK-017 ` |
| AC-TYR-001 | REQ-PLC-004 | `docs/prd/areas/4.14-tyr.md` | TASK-508 | FLW-MEC-03 | `AC-TYR-001 ` |
| AC-TYR-002 | REQ-TYR-008 | `docs/prd/areas/4.14-tyr.md` | TASK-505 | FLW-WHM-07 | `AC-TYR-002 ` |
| AC-TYR-003 | REQ-TYR-009 | `docs/prd/areas/4.14-tyr.md` | TASK-505 | FLW-WHM-07 | `AC-TYR-003 ` |
| AC-TYR-004 | REQ-TYR-009 | `docs/prd/areas/4.14-tyr.md` | TASK-505 | FLW-WHM-07 | `AC-TYR-004 ` |
| AC-TYR-005 | REQ-TYR-009 | `docs/prd/areas/4.14-tyr.md` | TASK-505 | FLW-WHM-07 | `AC-TYR-005 ` |
| AC-TYR-006 | REQ-TYR-012 | `docs/prd/areas/4.14-tyr.md` | TASK-506 | FLW-WHM-09, FLW-APR-04 | `AC-TYR-006 ` |
| AC-TYR-007 | REQ-TYR-001 | `docs/prd/areas/4.14-tyr.md` | TASK-502 | FLW-WHM-03 | `AC-TYR-007 ` |
| AC-VEH-001 | REQ-VEH-005 | `docs/prd/areas/4.10-veh.md` | TASK-605 | FLW-SA-03 | `AC-VEH-001 ` |
| AC-VEH-002 | REQ-VEH-007 | `docs/prd/areas/4.10-veh.md` | TASK-605 | FLW-SA-03 | `AC-VEH-002 ` |
| AC-VEH-003 | REQ-VEH-003 | `docs/prd/areas/4.10-veh.md` | TASK-501 | FLW-SA-03 | `AC-VEH-003 ` |
| AC-VEH-004 | REQ-VEH-010 | `docs/prd/areas/4.10-veh.md` | TASK-606 | FLW-SA-10 | `AC-VEH-004 ` |
