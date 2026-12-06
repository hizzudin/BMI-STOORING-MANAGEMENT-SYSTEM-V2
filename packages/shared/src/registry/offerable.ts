/**
 * REQ-REG-002, REQ-REG-005, DEC-151, DEC-160 (review B1): whether the modules of one request may
 * get a new step. Pure, so the engine's registry service and `core/spk` share it without either
 * importing the other; each maps the answer to its own error.
 */
export function unavailableModule(
  rows: readonly { code: string; isActive: boolean }[],
  codes: readonly string[],
  isImplemented: (code: string) => boolean,
): 'missing' | 'unavailable' | null {
  let answer: 'unavailable' | null = null;
  for (const code of new Set(codes)) {
    const row = rows.find((found) => found.code === code);
    if (!row) return 'missing';
    if (!(row.isActive && isImplemented(row.code))) answer = 'unavailable';
  }
  return answer;
}
