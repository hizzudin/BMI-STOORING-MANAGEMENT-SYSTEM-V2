import type { DagEdge } from './graph.js';

// TASK-318 (DEC-198): start-step labels are derived from frozen plan order.

function suffix(index: number): string {
  let value = index;
  let letters = '';
  while (value > 0) {
    value -= 1;
    letters = String.fromCharCode(97 + (value % 26)) + letters;
    value = Math.floor(value / 26);
  }
  return letters;
}

/**
 * `1a`, `1b`, `1c` for multiple start steps in `sequence_no` order; a single start keeps its
 * ordinary step number. Every other step keeps its numeric sequence. Internal numbers stay ints.
 */
export function stepLabels(graph: {
  steps: readonly { id: number; sequenceNo: number }[];
  edges: readonly Pick<DagEdge, 'fromKey' | 'toKey'>[];
}): Map<number, string> {
  const incoming = new Set(graph.edges.map((edge) => edge.toKey));
  const starts = graph.steps
    .filter((step) => !incoming.has(`Step:${step.id}`))
    .sort((a, b) => a.sequenceNo - b.sequenceNo || a.id - b.id);
  const labels = new Map(graph.steps.map((step) => [step.id, String(step.sequenceNo)]));
  if (starts.length > 1) {
    starts.forEach((step, index) => labels.set(step.id, `1${suffix(index + 1)}`));
  }
  return labels;
}
