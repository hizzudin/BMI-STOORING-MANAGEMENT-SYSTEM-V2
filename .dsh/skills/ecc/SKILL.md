---
name: ecc
description: "Project-local index of the ECC (everything-claude-code) skills this project uses. Load it when CLAUDE.md, WORKFLOW_STANDARDS, or a task line names an `ecc:<skill>`: DSH names are kebab-case only, so the pack is installed under bare names in this repo's .dsh/skills/ and this file is the name map."
---

# ECC pack — project-local index

This repository carries its own skill set in `.dsh/skills/` (DSH project root, rank 100:
it wins over any user-level copy and is picked up as soon as the project is opened).
The project documents call these `ecc:<name>`; a DSH skill name cannot contain a colon,
so each is installed under its bare name:

| Documented name | DSH skill |
|---|---|
| `ecc:search-first` | `search-first` |
| `ecc:coding-standards` | `coding-standards` |
| `ecc:git-workflow` | `git-workflow` |
| `ecc:verification-loop` | `verification-loop` |
| `ecc:tdd-workflow` | `tdd-workflow` |
| `ecc:architecture-decision-records` | `architecture-decision-records` |
| `ecc:nestjs-patterns` | `nestjs-patterns` |
| `ecc:backend-patterns` | `backend-patterns` |
| `ecc:api-design` | `api-design` |
| `ecc:error-handling` | `error-handling` |
| `ecc:hexagonal-architecture` | `hexagonal-architecture` |
| `ecc:postgres-patterns` | `postgres-patterns` |
| `ecc:database-migrations` | `database-migrations` |
| `ecc:redis-patterns` | `redis-patterns` |
| `ecc:frontend-patterns` | `frontend-patterns` |
| `ecc:react-patterns` | `react-patterns` |
| `ecc:react-performance` | `react-performance` |
| `ecc:design-system` | `design-system` |
| `ecc:make-interfaces-feel-better` | `make-interfaces-feel-better` |
| `ecc:motion-foundations` | `motion-foundations` |
| `ecc:frontend-a11y` | `frontend-a11y` |
| `ecc:frontend-design-direction` | `frontend-design-direction` |
| `ecc:react-native-patterns` | `react-native-patterns` |
| `ecc:accessibility` | `accessibility` |
| `ecc:react-testing` | `react-testing` |
| `ecc:e2e-testing` | `e2e-testing` |
| `ecc:browser-qa` | `browser-qa` |
| `ecc:security-review` | `security-review` |
| `ecc:production-audit` | `production-audit` |
| `ecc:deployment-patterns` | `deployment-patterns` |
| `ecc:docker-patterns` | `docker-patterns` |
| `ecc:delivery-gate` | `delivery-gate` |
| `ecc:canary-watch` | `canary-watch` |
| `ecc:living-docs-governance` | `living-docs-governance` |
| `ecc:benchmark` | `benchmark` |

`ecc:architect` and `ecc:code-reviewer`, which appear in `specs/evidence/`, are roles
assumed by a reviewing agent — not skills. Use `code-reviewer` for the review itself.

## Adding one more

The rest of the pack (about 290 skills this project does not use) stays outside the
repo at `%USERPROFILE%\.dsh\skill-packs\ecc\skills\<name>`. Copy one directory into
`.dsh/skills/` only when a task needs it; every installed skill costs catalog context
in every session.
