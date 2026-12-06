import type { ComposerStep } from './composer.js';

/**
 * TASK-208 (specs/design.md 5.32, REQ-REG-005, DEC-149, DEC-162 (5)): the steps Start from
 * preset puts on the form. A step whose module is no longer offered is left out and named.
 */
export function startFromPreset(
  preset: { steps: readonly (ComposerStep & { sequenceNo: number })[] },
  modules: readonly { code: string; name: string; offered: boolean }[],
): { steps: ComposerStep[]; leftOut: { stepNo: number; name: string }[] } {
  const steps: ComposerStep[] = [];
  const leftOut: { stepNo: number; name: string }[] = [];
  for (const { sequenceNo, ...step } of [...preset.steps].sort(
    (a, b) => a.sequenceNo - b.sequenceNo,
  )) {
    const row = modules.find((found) => found.code === step.module);
    if (row?.offered) steps.push(step);
    else leftOut.push({ stepNo: sequenceNo, name: row?.name ?? step.module });
  }
  return { steps, leftOut };
}

/**
 * DEC-162 (6), DEC-163: the version Save preset will probably make: 1 for a new name, otherwise the
 * newest + 1 of the name matched regardless of case. A hint only; the server's answer wins.
 */
export function nextPresetVersion(
  presets: readonly { name: string; version: number }[],
  name: string,
): number {
  const key = name.trim().toLowerCase();
  const versions = presets
    .filter((preset) => preset.name.toLowerCase() === key)
    .map((preset) => preset.version);
  return versions.length === 0 ? 1 : Math.max(...versions) + 1;
}
