---
name: superpowers
description: "Project-local index of the superpowers skills this project uses. Load it when CLAUDE.md, WORKFLOW_STANDARDS, or a task line names a `superpowers:<skill>`: DSH names are kebab-case only, so each is installed bare in this repo's .dsh/skills/ and this file is the name map."
---

# superpowers — project-local index

Installed in this repo's `.dsh/skills/` (project root, rank 100). Documented names use
`superpowers:<name>`; DSH names are kebab-case only, so load the bare name:

| Documented name | DSH skill | Use for |
|---|---|---|
| `superpowers:writing-plans` | `writing-plans` | Write the implementation plan before code |
| `superpowers:executing-plans` | `executing-plans` | Execute a plan inline in this session |
| `superpowers:test-driven-development` | `test-driven-development` | RED → GREEN → refactor |

Those three are the ones this project's workflow actually calls for: a plan in
`docs/superpowers/plans/` before code, inline execution with a ledger, TDD per task.

The rest of the pack stays outside the repo at
`%USERPROFILE%\.dsh\skill-packs\superpowers\skills\` (brainstorming,
systematic-debugging, requesting-code-review, using-git-worktrees, and so on). Copy one
directory into `.dsh/skills/` when a task needs it.
