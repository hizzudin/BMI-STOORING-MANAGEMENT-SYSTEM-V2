import { formatRupiah } from '../format/index.js';
import {
  type DocumentCap,
  type DocumentPlacement,
  type DocumentStep,
  type DocumentStepV2,
  type DocumentStepV3,
  type SpkDocument,
  type SpkDocumentV2,
  type SpkDocumentV3,
} from '../schemas/documents.js';
import { SPK_BMI_LOGO_DATA_URI } from './spk-document-logo.js';
import { PAUSE_REASON_LABELS } from '../schemas/step-time.js';
import { formatDateTimeWib } from '../time/wib.js';

/**
 * TASK-212 (DEC-171/DEC-172): the one template engine. Pure: no DOM, database, clock or crypto; the
 * same model and template version always produce the same HTML. The web prints this HTML in an iframe
 * and the PDF worker renders the same string in Chromium.
 */

const e = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

const human = (value: string): string => value.replaceAll('_', ' ');

const dateTime = (iso: string | null): string =>
  iso === null ? '—' : `${formatDateTimeWib(new Date(iso))} WIB`;

const clock = (seconds: number): string => {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

const lead = (seconds: number | null): string => {
  if (seconds === null) return '—';
  const days = Math.floor(seconds / 86400);
  const rest = seconds % 86400;
  return days > 0 ? `${days} d ${clock(rest)}` : clock(rest);
};

const money = (value: string | null): string => (value === null ? '—' : formatRupiah(value));

const pauseLabel = (reason: keyof typeof PAUSE_REASON_LABELS): string =>
  PAUSE_REASON_LABELS[reason] ?? human(reason);

/** The 8-hex footer value; uppercase per DEC-172 [N1]. */
const shortChecksum = (checksum: string | null): string =>
  checksum === null ? '— (not final)' : checksum.slice(0, 8).toUpperCase();

const selfMark = (cap: DocumentCap): string => {
  if (cap.selfApproved) return '<div class="spk-self">Self-approved</div>';
  if (cap.selfVerified) return '<div class="spk-self">Self-verified</div>';
  return '';
};

/** One system cap: header, the empty wet-signature area, then name, role, NIP and WIB time. */
const cap = (value: DocumentCap | null, empty: string): string => {
  if (value === null) {
    // M5: one dash only; the old body printed three bare dashes below the signature area.
    return `<div class="spk-cap spk-cap-empty"><div class="spk-cap-h"><img class="spk-cap-logo" src="${SPK_BMI_LOGO_DATA_URI}" alt="" aria-hidden="true"><b>—</b></div><div class="spk-cap-sub">${e(empty)}</div><div class="spk-cap-sig" role="img" aria-label="Signature area"></div></div>`;
  }
  // QA drift fixed: the artboard keeps the decorative BMI logo and the action alone in the black
  // bar and the context on the line under it, so a 40-character context never wraps inside the bar.
  return `<div class="spk-cap"><div class="spk-cap-h"><img class="spk-cap-logo" src="${SPK_BMI_LOGO_DATA_URI}" alt="" aria-hidden="true"><b>${e(value.action)}</b></div><div class="spk-cap-sub">${e(value.context)}</div><div class="spk-cap-sig" role="img" aria-label="Signature area"></div><div class="spk-cap-b"><b>${e(value.name)}</b><div>${e(value.role === null ? '—' : human(value.role))} · NIP ${e(value.nip ?? '—')}</div><div>${dateTime(value.at)}</div>${selfMark(value)}</div></div>`;
};

const rowsOf = (step: DocumentStep): string => {
  const rows = step.rows
    .map((row) => `<div class="spk-row"><span>${e(row.label)}</span><b>${e(row.value)}</b></div>`)
    .join('');
  const files = step.files
    .map(
      (file) =>
        `<div class="spk-file">${e(file.name)} <span>(${e(human(file.type))} · ${e(file.uploadedBy)} · ${dateTime(file.at)})</span></div>`,
    )
    .join('');
  return rows + (files.length > 0 ? `<div class="spk-files"><b>Files:</b>${files}</div>` : '');
};

const stepBlock = (step: DocumentStep): string => {
  const opened = dateTime(step.openedAt);
  const started = dateTime(step.startedAt);
  const submitted = dateTime(step.submittedAt);
  const verified = dateTime(step.verifiedAt);
  const pauses = step.pauses
    .map(
      (pause) =>
        `<div class="spk-pause">Paused ${dateTime(pause.at)}: ${e(pauseLabel(pause.reason))}${pause.note ? ` — ${e(pause.note)}` : ''}</div>`,
    )
    .join('');
  const noWork = step.tracksWorkTime
    ? ''
    : '<div class="spk-note">No Start/Pause: module without work time (DEC-95).</div>';
  return `<div class="spk-step-row">
  <div class="spk-main">
    <div class="spk-step-h"><span class="spk-n">${step.sequenceNo}</span><b>${e(step.name)}</b><span class="spk-status">${e(human(step.status))}</span></div>
    <div class="spk-times">Opened ${opened} · Started ${started} · Submitted ${submitted} · Verified ${verified}</div>
    ${pauses}
    ${noWork}
    ${step.returnCount > 0 ? `<div class="spk-note">Returns: ${step.returnCount}</div>` : ''}
    ${rowsOf(step)}
  </div>
  <div class="spk-caps">${cap(step.executor, '— (not submitted yet)')}${cap(step.verifier, '— (not verified yet)')}</div>
</div>`;
};

const costRows = (model: SpkDocument): string =>
  model.steps
    .map(
      (step) =>
        `<tr><td>${step.sequenceNo} ${e(step.name)}</td><td class="num">${money(step.costs.parts)}</td><td class="num">${money(step.costs.services)}</td><td class="num">${money(step.costs.stooring)}</td><td class="num">${money(step.costs.document)}</td><td class="num">${money(step.costs.total)}</td></tr>`,
    )
    .join('');

const executionRows = (model: SpkDocument): string =>
  model.steps
    .map((step) => {
      const t = step.times;
      const lo = (phase: string) =>
        t.longestPhase === phase ? ' <span class="spk-mark">Longest</span>' : '';
      const marks = [step.enteredLate ? 'entered' : '', step.inProgress ? 'in progress' : '']
        .filter(Boolean)
        .join(' · ');
      return `<tr><td>${step.sequenceNo} ${e(step.name)}${marks ? ` <span class="spk-mark">${e(marks)}</span>` : ''}</td><td class="num">${clock(t.workingSeconds)}${lo('working')}</td><td class="num">${clock(t.waitingToStartSeconds)}${lo('waitingToStart')}</td><td class="num">${clock(t.pausedSeconds)}${lo('paused')}</td><td class="num">${clock(t.waitingVerificationSeconds)}${lo('waitingVerification')}</td><td class="num">${t.returns}</td><td class="num">${lead(t.leadSeconds)}</td></tr>`;
    })
    .join('');

const placementTable = (model: SpkDocument): string => {
  const rows = model.placement.rows
    .map(
      (row) =>
        `<tr><td>${e(row.position)}</td><td>${e(row.type)}</td><td>${e(row.action)}</td><td>${e(row.old)}</td><td>${e(row.new)}</td><td>${e(row.by)}</td><td>${dateTime(row.at)}</td></tr>`,
    )
    .join('');
  // M6: no hardcoded FRONT/P6/P7 SVG and no artboard sample rows; the placement snapshot is
  // TASK-508/509 and prints `—` until then. The normal fixture carries no placement rows.
  const note =
    model.placement.rows.length === 0
      ? '<div class="spk-note">No placement change.</div>'
      : '<div class="spk-note">The drawing\'s position codes come from the Part Replacement snapshot; until then, —.</div>';
  return `${note}<div class="spk-note">The black-and-white drawing appears from the Part Replacement snapshot (TASK-508/509); until then, —.</div><table class="spk-table"><thead><tr><th>Position</th><th>Type</th><th>Action</th><th>Old</th><th>New</th><th>By</th><th>Time</th></tr></thead><tbody>${rows}</tbody></table>`;
};

/** The version 1 document (DEC-171/DEC-172); kept byte-identical for the stored v1 snapshots. */
function renderV1(model: SpkDocument, templateVersion: number = model.templateVersion): string {
  const h = model.head;
  const creationApproval = model.creationCap;
  const approvalWaits = `Approval waits: creation ${model.execution.creationWaitSeconds === null ? '— (not requested yet)' : clock(model.execution.creationWaitSeconds)} · completion ${model.execution.completionWaitSeconds === null ? '— (not requested yet)' : clock(model.execution.completionWaitSeconds)}`;
  const executionTotal = `<tr><td colspan="7"><b>Total active (working)</b> ${clock(model.execution.totalWorkingSeconds)} · <b>Paused</b> ${clock(model.execution.totalPausedSeconds)} · <b>Waiting (to start + verification)</b> ${clock(model.execution.totalWaitingSeconds)} · <b>Lead time</b> ${lead(model.execution.leadSeconds)}</td></tr>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SURAT PERINTAH KERJA ${e(h.number)}</title>
<style>${SPK_DOCUMENT_CSS}</style>
</head>
<body>
<div class="spk-doc" data-template-version="${templateVersion}">
<header class="spk-head">
  <img class="spk-logo" src="${SPK_BMI_LOGO_DATA_URI}" alt="" aria-hidden="true">
  <div class="spk-ht"><div class="spk-kicker">BMI STOORING SYSTEM</div><b>SURAT PERINTAH KERJA</b><div class="spk-no">${e(h.number)}</div></div>
  <div class="spk-hm"><b>${h.notFinal ? 'NOT FINAL' : 'COMPLETED'}</b><small>${e(human(h.status))}</small></div>
</header>
${h.notFinal ? '<div class="spk-notfinal">NOT FINAL — FINAL ONLY AFTER THE SPK IS COMPLETED</div>' : `<div class="spk-final">FINAL — COMPLETED ON ${dateTime(model.completionCap?.at ?? null)}</div>`}
<h1 class="spk-title">${e(h.number)} · ${e(h.title)}</h1>
<div class="spk-summary">
  <div><b>Created by</b> ${e(model.creator.name)}${model.creator.nip ? ` · NIP ${e(model.creator.nip)}` : ''} · ${dateTime(model.createdAt)}</div>
  <div><b>Creation approval</b> ${creationApproval ? `${e(creationApproval.name)} · NIP ${e(creationApproval.nip ?? '—')} · ${dateTime(creationApproval.at)}` : '— (not approved yet)'}</div>
  <div><b>Vehicle</b> ${e(model.vehicle.licensePlate)} · ${e(model.vehicle.className)}</div>
  <div><b>Type</b> ${e(human(h.category))} · <b>Priority</b> ${e(human(h.priority))} · <b>Source</b> ${e(human(h.source))}</div>
  ${h.reportReference ? `<div><b>Report reference</b> ${e(h.reportReference)}</div>` : ''}
  <div class="spk-desc"><b>Description</b> ${e(model.description)}</div>
</div>
<section class="spk-section">
  <h2 class="spk-section-h">CREATION APPROVAL (ABOVE THE STEP ROWS)</h2>
  <div class="spk-creation">${cap(model.creationCap, '— (not approved yet)')}</div>
</section>
<section class="spk-steps">${model.steps.map(stepBlock).join('')}</section>
<section class="spk-section">
  <h2 class="spk-section-h">COST PER STEP ASSIGNMENT (PARTS, SERVICES AND STOORING)</h2>
  <table class="spk-table"><thead><tr><th>Step</th><th class="num">Parts</th><th class="num">Services</th><th class="num">Stooring/Mobilisasi</th><th class="num">Document</th><th class="num">Amount</th></tr></thead><tbody>${costRows(model)}</tbody><tfoot><tr><td><b>TOTAL of this SPK</b></td><td class="num"><b>${money(model.costs.parts)}</b></td><td class="num"><b>${money(model.costs.services)}</b></td><td class="num"><b>${money(model.costs.stooring)}</b></td><td class="num"><b>${money(model.costs.document)}</b></td><td class="num"><b>${money(model.costs.total)}</b></td></tr></tfoot></table>
</section>
<section class="spk-section">
  <h2 class="spk-section-h">EXECUTION TIME</h2>
  <table class="spk-table"><thead><tr><th>Step</th><th class="num">Working</th><th class="num">Waiting to start</th><th class="num">Paused</th><th class="num">Waiting for verification</th><th class="num">Returns</th><th class="num">Lead time</th></tr></thead><tbody>${executionRows(model)}</tbody><tfoot>${executionTotal}</tfoot></table>
  <div class="spk-note">${approvalWaits}</div>
  <div class="spk-note">"Longest" marks the largest phase (AC-SPKD-008); "entered" marks a start entered earlier; "in progress" marks the open phase.</div>
</section>
<section class="spk-section">
  <h2 class="spk-section-h">PLACEMENT CHANGES</h2>
  ${placementTable(model)}
</section>
<section class="spk-section">
  <h2 class="spk-section-h">COMPLETION APPROVAL (AT THE VERY BOTTOM)</h2>
  <div class="spk-completion">${cap(model.completionCap, '— (not requested yet)')}</div>
</section>
<footer class="spk-foot"><span>${e(h.number)} · ${h.notFinal ? 'Not final' : 'Final'}</span><span>Checksum ${shortChecksum(model.checksum)} · Template v${templateVersion} · No photos (DEC-33)</span></footer>
</div>
</body>
</html>`;
}

/* ------------------------------------------------------------------ *
 * TASK-216 (DEC-173, DEC-174): the version 2 layout. The v1 renderer above stays untouched.
 * ------------------------------------------------------------------ */

const field = (label: string, value: string): string =>
  value.length === 0
    ? ''
    : `<div class="spk-fld"><span class="spk-fl">${e(label)}</span><span class="spk-fv">${e(value)}</span></div>`;

const placementBlockV2 = (placement: DocumentPlacement): string => {
  const drawing = placement.drawing
    ? `<svg class="spk-placement-map" viewBox="0 0 150 170" role="img" aria-label="Placement drawing: the changed positions on the vehicle"><rect x="1" y="1" width="148" height="168" fill="none" stroke="#111" stroke-width="1"/><rect x="34" y="12" width="82" height="146" fill="none" stroke="#111" stroke-width="1.3"/><line x1="42" y1="20" x2="108" y2="20" stroke="#111" stroke-width="4"/><line x1="42" y1="150" x2="108" y2="150" stroke="#111" stroke-width="4"/><g stroke="#111" stroke-width="1.2" fill="#fff"><rect x="30" y="35" width="12" height="24"/><rect x="108" y="35" width="12" height="24"/><rect x="30" y="82" width="12" height="24"/><rect x="108" y="82" width="12" height="24"/><rect x="30" y="119" width="12" height="24"/><rect x="108" y="119" width="12" height="24"/></g></svg>`
    : '';
  const rows = placement.rows
    .map(
      (row) =>
        `<tr><td>${e(row.position)}</td><td>${e(row.old)}</td><td>${e(row.new)}</td><td>${e(row.action)}</td><td>${e(row.by)}</td><td>${dateTime(row.at)}</td></tr>`,
    )
    .join('');
  return `<div class="spk-placement${placement.drawing ? '' : ' no-drawing'}"><div class="spk-placement-h"><b>Placement</b> — changed positions</div>${drawing}<table class="spk-table"><thead><tr><th>Position</th><th>Old</th><th>New</th><th>Action</th><th>By</th><th>Time</th></tr></thead><tbody>${rows}</tbody></table></div>`;
};

const stepBlockV2 = (step: DocumentStepV2): string => {
  const work = step.work.length
    ? field('Work', step.work.map((row) => `${row.label}: ${row.value}`).join(' · '))
    : '';
  const parts = step.parts.length
    ? field('Spare parts', step.parts.map((part) => `${part.name} × ${part.qty}`).join(' · '))
    : '';
  const results = step.rows.length
    ? field('Results', step.rows.map((row) => `${row.label}: ${row.value}`).join(' · '))
    : '';
  const notes = step.notes.length ? field('Notes', step.notes.join(' · ')) : '';
  // I1/DEC-173: the step's pauses print with their time, reason label and note.
  const pauses = step.pauses
    .map(
      (pause) =>
        `<div class="spk-pause">Paused ${dateTime(pause.at)}: ${e(pauseLabel(pause.reason))}${pause.note ? ` — ${e(pause.note)}` : ''}</div>`,
    )
    .join('');
  const files = step.files.length
    ? field(
        'Attachments',
        step.files
          .map(
            (file) =>
              `${file.name} (${human(file.type)} · ${file.uploadedBy} · ${dateTime(file.at)})`,
          )
          .join(' · '),
      )
    : '';
  const firstAction = step.tracksWorkTime
    ? ''
    : ` · <b>First action</b> ${dateTime(step.firstActionAt)}`;
  // I2/DEC-173: an entered start prints "(entered)" after Started, as the v1 execution table did.
  const entered = step.enteredLate ? ' (entered)' : '';
  const t = step.times;
  const longest = ((): string => {
    if (t.longestPhase === null) return '';
    const label = {
      working: 'working',
      waitingToStart: 'waiting to start',
      paused: 'paused',
      waitingVerification: 'waiting for verification',
    }[t.longestPhase];
    const value = {
      working: t.workingSeconds,
      waitingToStart: t.waitingToStartSeconds,
      paused: t.pausedSeconds,
      waitingVerification: t.waitingVerificationSeconds,
    }[t.longestPhase];
    return ` · <b>Longest</b> ${label} ${clock(value)}`;
  })();
  const placement =
    step.placement && step.placement.rows.length > 0 ? placementBlockV2(step.placement) : '';
  return `<div class="spk-step-row">
  <div class="spk-main">
    <h3 class="spk-step-h"><span class="spk-n">${step.sequenceNo}</span><b>${e(step.name)}</b><span class="spk-status">${e(human(step.status))}</span></h3>
    ${work}${parts}${results}${notes}${files}${pauses}
    ${placement}
    <div class="spk-times">
      <div class="spk-time-line"><b>Opened</b> ${dateTime(step.openedAt)} · <b>Started</b> ${dateTime(step.startedAt)}${entered}${firstAction} · <b>Submitted</b> ${dateTime(step.submittedAt)} · <b>Verified</b> ${dateTime(step.verifiedAt)}</div>
      <div class="spk-time-line">${step.tracksWorkTime ? `<b>Working</b> ${clock(t.workingSeconds)} · <b>Paused</b> ${clock(t.pausedSeconds)}` : '<b>Working</b> — · <b>Paused</b> —'} · <b>Waiting to start</b> ${clock(t.waitingToStartSeconds)} · <b>Waiting for verification</b> ${step.tracksWorkTime ? clock(t.waitingVerificationSeconds) : '—'} · <b>Lead</b> ${step.tracksWorkTime ? lead(t.leadSeconds) : '—'} · <b>Returns</b> ${t.returns}${step.tracksWorkTime ? longest : ''}</div>
    </div>
  </div>
  <div class="spk-caps">${cap(step.executor, '— (not submitted yet)')}${cap(step.verifier, '— (not verified yet)')}</div>
</div>`;
};

const COST_COLUMNS = [
  ['parts', 'Parts'],
  ['services', 'Services'],
  ['stooring', 'Stooring'],
  ['document', 'Document'],
] as const;

type CostStep = SpkDocumentV2['steps'][number] | DocumentStepV3;
const costTableV2 = (
  model: Pick<SpkDocumentV2, 'costs'> & { steps: readonly CostStep[] },
  stepCell: (step: CostStep) => string = (step) => `${step.sequenceNo} ${e(step.name)}`,
): string => {
  const hasValue = (key: (typeof COST_COLUMNS)[number][0]): boolean =>
    model.steps.some((step) => step.costs[key] !== null) || model.costs[key] !== null;
  const columns = COST_COLUMNS.filter(([key]) => hasValue(key));
  const costSteps = model.steps.filter((step) =>
    COST_COLUMNS.some(([key]) => step.costs[key] !== null),
  );
  const totalOnly = COST_COLUMNS.filter(
    ([key]) => model.costs[key] !== null && !model.steps.some((step) => step.costs[key] !== null),
  );
  const head = `<thead><tr><th>Step</th>${columns.map(([, label]) => `<th class="num">${label}</th>`).join('')}<th class="num">Amount</th></tr></thead>`;
  const rows = costSteps
    .map((step) => {
      // I4/DEC-174 [S1]: the area is `—` beside the fee until TASK-405 carries `stooring_rates`.
      const area = step.stooringArea
        ? ` · ${e(step.stooringArea)}`
        : step.costs.stooring !== null
          ? ' · —'
          : '';
      return `<tr><td>${stepCell(step)}${area}</td>${columns
        .map(([key]) => `<td class="num">${money(step.costs[key])}</td>`)
        .join('')}<td class="num">${money(step.costs.total)}</td></tr>`;
    })
    .join('');
  const only = totalOnly
    .map(([onlyKey]) => {
      return `<tr><td>Total only</td>${columns
        .map(([key]) => `<td class="num">${key === onlyKey ? money(model.costs[key]) : '—'}</td>`)
        .join('')}<td class="num">${money(model.costs[onlyKey])}</td></tr>`;
    })
    .join('');
  const total = `<tr class="total"><td>Total of this SPK</td>${columns
    .map(([key]) => `<td class="num">${money(model.costs[key])}</td>`)
    .join('')}<td class="num">${money(model.costs.total)}</td></tr>`;
  const cols = `<colgroup><col class="step">${columns.map(() => '<col class="cat">').join('')}<col class="amt"></colgroup>`;
  return `<table class="spk-table spk-cost">${cols}${head}<tbody>${rows}${only}${total}</tbody></table>`;
};

/** The version 2 document (DEC-173/DEC-174): the step assignment, the filtered cost and the bottom approval. */
function renderV2(model: SpkDocumentV2, templateVersion: number = 2): string {
  const h = model.head;
  // I5/DEC-175: a completion request that is not yet approved keeps its pending state and wait.
  const pendingCompletion =
    model.completionCap === null && model.completionRequestedAt !== null
      ? `<div class="spk-cap spk-cap-empty"><div class="spk-cap-h"><img class="spk-cap-logo" src="${SPK_BMI_LOGO_DATA_URI}" alt="" aria-hidden="true"><b>—</b></div><div class="spk-cap-sub">Completion requested · waiting for approval</div><div class="spk-cap-sig" role="img" aria-label="Signature area"></div></div>`
      : '';
  const completionWait =
    model.completionCap !== null
      ? model.execution.completionWaitSeconds === null
        ? '—'
        : clock(model.execution.completionWaitSeconds)
      : model.completionRequestedAt !== null
        ? `Waiting for approval${
            model.execution.completionWaitSeconds === null
              ? ''
              : ` ${clock(model.execution.completionWaitSeconds)}`
          }`
        : '—';
  const creationWait =
    model.execution.creationWaitSeconds === null ? '—' : clock(model.execution.creationWaitSeconds);
  const approvalWaits = `Approval wait creation ${creationWait} · completion ${completionWait}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SURAT PERINTAH KERJA ${e(h.number)}</title>
<style>${SPK_DOCUMENT_CSS_V2}</style>
</head>
<body>
<div class="spk-doc" data-template-version="${templateVersion}">
<header class="spk-head">
  <img class="spk-logo" src="${SPK_BMI_LOGO_DATA_URI}" alt="BMI logo">
  <div class="spk-ht"><div class="spk-kicker">BMI STOORING SYSTEM</div><b>SURAT PERINTAH KERJA</b><div class="spk-no">${e(h.number)}</div></div>
  <div class="spk-hm"><b>${h.notFinal ? 'NOT FINAL' : 'COMPLETED'}</b><small>${e(human(h.status))}</small></div>
</header>
${h.notFinal ? '<div class="spk-notfinal">NOT FINAL</div>' : `<div class="spk-final">FINAL — COMPLETED ON ${dateTime(model.completionCap?.at ?? null)}</div>`}
<h1 class="spk-title">${e(h.number)} · ${e(h.title)}</h1>
<div class="spk-summary">
  <div><b>Created by</b> ${e(model.creator.name)}${model.creator.nip ? ` · NIP ${e(model.creator.nip)}` : ''} · ${dateTime(model.createdAt)}</div>
  <div><b>Vehicle</b> ${e(model.vehicle.licensePlate)} · ${e(model.vehicle.className)}</div>
  <div><b>Type</b> ${e(human(h.category))} · <b>Priority</b> ${e(human(h.priority))} · <b>Source</b> ${e(human(h.source))}</div>
  ${h.reportReference ? `<div><b>Report reference</b> ${e(h.reportReference)}</div>` : ''}
  <div class="spk-desc"><b>Description</b> ${e(model.description)}</div>
</div>
<h2 class="spk-section-h">STEP ASSIGNMENT</h2>
<section class="spk-steps">${model.steps.map(stepBlockV2).join('')}</section>
<div class="spk-totals"><b>Total working</b> ${clock(model.execution.totalWorkingSeconds)} · <b>Paused</b> ${clock(model.execution.totalPausedSeconds)} · <b>Waiting</b> ${clock(model.execution.totalWaitingSeconds)} · <b>Lead time</b> ${lead(model.execution.leadSeconds)}</div>
<h2 class="spk-section-h">COST</h2>
${costTableV2(model)}
<section class="spk-approval-block">
  <h2 class="spk-section-h">APPROVAL</h2>
  <div class="spk-approval">${cap(model.creationCap, '— (not approved yet)')}${
    model.completionCap
      ? cap(model.completionCap, '— (not requested yet)')
      : model.completionRequestedAt !== null
        ? pendingCompletion
        : cap(null, '— (not requested yet)')
  }</div>
  <div class="spk-approval-wait">${approvalWaits}</div>
</section>
<footer class="spk-foot"><span>${e(h.number)} · ${h.notFinal ? 'Not final' : 'Final'}</span><span>Checksum ${shortChecksum(model.checksum)} · Template v${templateVersion}</span></footer>
</div>
</body>
</html>`;
}

/** TASK-318, DEC-193: v2 layout with each step's frozen Title and the Workflow decisions section. */
function stepBlockV3(step: DocumentStepV3): string {
  const v2: DocumentStepV2 = { ...step, name: step.title };
  return stepBlockV2(v2).replace(
    `<span class="spk-n">${step.sequenceNo}</span>`,
    `<span class="spk-n">${e(step.label)}</span>`,
  );
}

const workflowDecisionsV3 = (model: SpkDocumentV3): string => {
  const rows = model.workflowDecisions
    .map((decision) => {
      const decider = decision.decider
        ? `${decision.decider.name}${decision.decider.role ? ` · ${human(decision.decider.role)}` : ''}`
        : '—';
      const active = decision.activeBranchKeys.length ? decision.activeBranchKeys.join(', ') : '—';
      const notTaken = decision.notTakenBranchKeys.length
        ? decision.notTakenBranchKeys.join(', ')
        : '—';
      return `<tr><td>${e(decision.title)}</td><td>${e(`${decision.mode} ${decision.direction.toLowerCase()}`)}</td><td>${e(decision.status)}</td><td>${e(active)}</td><td>${e(notTaken)}</td><td>${e(decider)}</td><td>${dateTime(decision.decidedAt)}</td><td>${e(decision.source ?? '—')}</td></tr>`;
    })
    .join('');
  const body = rows || '<tr><td colspan="8">No gateway or split decision.</td></tr>';
  return `<h2 class="spk-section-h">WORKFLOW DECISIONS</h2>
<table class="spk-table spk-workflow"><thead><tr><th>Node</th><th>Junction</th><th>Status</th><th>Active branches</th><th>Not taken</th><th>Decider</th><th>Decided at</th><th>Source</th></tr></thead><tbody>${body}</tbody></table>`;
};

function renderV3(model: SpkDocumentV3, templateVersion: number = 3): string {
  const h = model.head;
  const pendingCompletion =
    model.completionCap === null && model.completionRequestedAt !== null
      ? `<div class="spk-cap spk-cap-empty"><div class="spk-cap-h"><img class="spk-cap-logo" src="${SPK_BMI_LOGO_DATA_URI}" alt="" aria-hidden="true"><b>—</b></div><div class="spk-cap-sub">Completion requested · waiting for approval</div><div class="spk-cap-sig" role="img" aria-label="Signature area"></div></div>`
      : '';
  const completionWait =
    model.completionCap !== null
      ? model.execution.completionWaitSeconds === null
        ? '—'
        : clock(model.execution.completionWaitSeconds)
      : model.completionRequestedAt !== null
        ? `Waiting for approval${
            model.execution.completionWaitSeconds === null
              ? ''
              : ` ${clock(model.execution.completionWaitSeconds)}`
          }`
        : '—';
  const creationWait =
    model.execution.creationWaitSeconds === null ? '—' : clock(model.execution.creationWaitSeconds);
  const approvalWaits = `Approval wait creation ${creationWait} · completion ${completionWait}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SURAT PERINTAH KERJA ${e(h.number)}</title>
<style>${SPK_DOCUMENT_CSS_V3}</style>
</head>
<body>
<div class="spk-doc" data-template-version="${templateVersion}">
<header class="spk-head">
  <img class="spk-logo" src="${SPK_BMI_LOGO_DATA_URI}" alt="BMI logo">
  <div class="spk-ht"><div class="spk-kicker">BMI STOORING SYSTEM</div><b>SURAT PERINTAH KERJA</b><div class="spk-no">${e(h.number)}</div></div>
  <div class="spk-hm"><b>${h.notFinal ? 'NOT FINAL' : 'COMPLETED'}</b><small>${e(human(h.status))}</small></div>
</header>
${h.notFinal ? '<div class="spk-notfinal">NOT FINAL</div>' : `<div class="spk-final">FINAL — COMPLETED ON ${dateTime(model.completionCap?.at ?? null)}</div>`}
<h1 class="spk-title">${e(h.number)} · ${e(h.title)}</h1>
<div class="spk-summary">
  <div><b>Created by</b> ${e(model.creator.name)}${model.creator.nip ? ` · NIP ${e(model.creator.nip)}` : ''} · ${dateTime(model.createdAt)}</div>
  <div><b>Vehicle</b> ${e(model.vehicle.licensePlate)} · ${e(model.vehicle.className)}</div>
  <div><b>Type</b> ${e(human(h.category))} · <b>Priority</b> ${e(human(h.priority))} · <b>Source</b> ${e(human(h.source))}</div>
  ${h.reportReference ? `<div><b>Report reference</b> ${e(h.reportReference)}</div>` : ''}
  <div class="spk-desc"><b>Description</b> ${e(model.description)}</div>
</div>
<h2 class="spk-section-h">STEP ASSIGNMENT</h2>
<section class="spk-steps">${model.steps.map(stepBlockV3).join('')}</section>
<div class="spk-totals"><b>Total working</b> ${clock(model.execution.totalWorkingSeconds)} · <b>Paused</b> ${clock(model.execution.totalPausedSeconds)} · <b>Waiting</b> ${clock(model.execution.totalWaitingSeconds)} · <b>Lead time</b> ${lead(model.execution.leadSeconds)}</div>
${workflowDecisionsV3(model)}
<h2 class="spk-section-h">COST</h2>
${costTableV2(model, (step) => {
  const v3 = step as DocumentStepV3;
  return `${e(v3.label)} ${e(v3.title)}`;
})}
<section class="spk-approval-block">
  <h2 class="spk-section-h">APPROVAL</h2>
  <div class="spk-approval">${cap(model.creationCap, '— (not approved yet)')}${
    model.completionCap
      ? cap(model.completionCap, '— (not requested yet)')
      : model.completionRequestedAt !== null
        ? pendingCompletion
        : cap(null, '— (not requested yet)')
  }</div>
  <div class="spk-approval-wait">${approvalWaits}</div>
</section>
<footer class="spk-foot"><span>${e(h.number)} · ${h.notFinal ? 'Not final' : 'Final'}</span><span>Checksum ${shortChecksum(model.checksum)} · Template v${templateVersion}</span></footer>
</div>
</body>
</html>`;
}

/** DEC-174 [B1]: the stored `template_version` selects the renderer. */
export function renderSpkDocument(
  model: SpkDocument | SpkDocumentV2 | SpkDocumentV3,
  templateVersion: number = model.templateVersion,
): string {
  if (templateVersion === 1) return renderV1(model as SpkDocument, 1);
  if (templateVersion === 2) return renderV2(model as SpkDocumentV2, 2);
  if (templateVersion === 3) return renderV3(model as SpkDocumentV3, 3);
  throw new Error(`Unknown SPK document template version ${templateVersion}.`);
}

/** The stable canonical JSON the server hashes; the checksum field itself is omitted (no self-reference). */
export function canonicalDocumentJson(
  model: SpkDocument | SpkDocumentV2 | SpkDocumentV3,
  version: number = model.templateVersion,
): string {
  if (version === 1) return canonicalJsonV1(model as SpkDocument);
  if (version === 2) return canonicalJsonV2(model as SpkDocumentV2);
  if (version === 3) return canonicalJsonV3(model as SpkDocumentV3);
  throw new Error(`Unknown SPK document template version ${version}.`);
}

function canonicalJsonV1(model: SpkDocument): string {
  const { checksum: _checksum, ...rest } = model;
  return stable(rest);
}

function canonicalJsonV2(model: SpkDocumentV2): string {
  const { checksum: _checksum, ...rest } = model;
  return stable(rest);
}

function canonicalJsonV3(model: SpkDocumentV3): string {
  const { checksum: _checksum, ...rest } = model;
  return stable(rest);
}

function stable(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stable(record[key])}`).join(',')}}`;
}

/** The A4/one-page CSS; scoped under .spk-doc so the web shell and the PDF share it. */
export const SPK_DOCUMENT_CSS = `
@page { size: A4; margin: 8mm; }
/* DEC-172 [B9]: the page numbers print in the margin box on every page; no data is cut. */
@page {
  @bottom-center { content: "Page " counter(page) " of " counter(pages); font: 6pt Arial, Helvetica, sans-serif; color: #111; }
}
/* Bug 1: the screen is a fixed A4 sheet (210 × 297 mm) with the 8 mm print padding inside it. */
html, body { margin: 0; padding: 0; background: #fff; }
.spk-doc { box-sizing: border-box; width: 210mm; min-height: 297mm; margin: 0 auto; padding: 8mm; color: #111; background: #fff; font: 7.5pt/1.2 Arial, Helvetica, sans-serif; overflow-wrap: anywhere; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
.spk-doc * { box-sizing: border-box; }
.spk-head { display: flex; gap: 10px; align-items: center; border-bottom: 2px solid #111; padding-bottom: 4px; }
/* Bug 2: the real BMI logo, grayscale, exactly as the artboard header. */
.spk-logo { width: 38px; height: 38px; object-fit: contain; filter: grayscale(1); flex: 0 0 auto; }
.spk-ht { flex: 1; min-width: 0; }
.spk-kicker { font-size: 7px; font-weight: 700; letter-spacing: .16em; text-transform: uppercase; }
.spk-ht b { display: block; font-size: 14px; line-height: 1.15; letter-spacing: .04em; }
.spk-no { font-size: 10px; font-weight: 700; }
.spk-hm { text-align: right; font-size: 9px; font-weight: 700; line-height: 1.5; white-space: nowrap; }
.spk-hm small { display: block; font-size: 7px; font-weight: 600; color: #333; }
.spk-notfinal { margin: 5px 0 0; border: 2px dashed #111; padding: 2px 6px; font-size: 7.5px; font-weight: 800; letter-spacing: .08em; text-align: center; }
.spk-final { margin: 5px 0 0; border: 2px solid #111; padding: 2px 6px; font-size: 7.5px; font-weight: 800; letter-spacing: .08em; text-align: center; background: #111; color: #fff; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
.spk-title { font-size: 13px; margin: 4px 0 2px; }
.spk-summary { border: 1px solid #111; padding: 3px 6px; display: grid; grid-template-columns: 1fr 1fr; gap: 1px 10px; font-size: 7.5px; }
.spk-summary b { font-weight: 700; }
.spk-desc { grid-column: 1 / -1; }
.spk-section { margin-top: 4px; }
.spk-section-h { font-size: 7px; font-weight: 800; letter-spacing: .1em; border-bottom: 1px solid #111; padding-bottom: 1px; margin: 0 0 3px; }
.spk-creation, .spk-completion { display: flex; justify-content: flex-end; }
.spk-step-row { display: grid; grid-template-columns: minmax(0, 1fr) 280px; gap: 0; border-top: 1px solid #111; break-inside: avoid; }
.spk-main { padding: 4px 8px 5px 0; border-right: 1px solid #111; min-width: 0; }
.spk-caps { padding: 4px 0 5px 7px; display: grid; grid-template-columns: 1fr 1fr; gap: 5px; }
.spk-step-h { display: flex; align-items: baseline; gap: 5px; }
.spk-n { font-weight: 800; font-size: 11px; }
.spk-step-h b { font-size: 9px; font-weight: 800; }
.spk-status { margin-left: auto; font-size: 6.5px; font-weight: 800; border: 1px solid #111; padding: 0 3px; }
.spk-times { font-size: 6.5px; color: #333; margin-top: 1px; }
.spk-pause, .spk-note { font-size: 6.5px; color: #333; margin-top: 1px; }
.spk-row { display: flex; gap: 6px; font-size: 7px; margin-top: 1px; }
.spk-row span { color: #333; min-width: 64px; }
.spk-files { margin-top: 1px; font-size: 6.5px; }
.spk-file { color: #333; }
.spk-file span { color: #555; }
.spk-cap { border: 2px solid #111; min-height: 72px; display: flex; flex-direction: column; background: #fff; }
.spk-cap-h { background: #111; color: #fff; padding: 1px 3px; font-size: 6.5px; font-weight: 800; letter-spacing: .03em; text-align: center; white-space: nowrap; position: relative; }
/* The artboard's cap bar: the same logo, inverted to white on the black bar. */
.spk-cap-logo { position: absolute; left: 3px; top: 1px; width: 11px; height: 11px; object-fit: contain; filter: grayscale(1) brightness(0) invert(1); }
.spk-cap-sub { padding: 1px 3px 0; font-size: 6px; font-weight: 700; border-bottom: 1px solid #111; }
.spk-cap-sig { flex: 1; min-height: 20px; border-bottom: 1px solid #111; }
.spk-cap-b { padding: 2px 3px 3px; font-size: 6.5px; }
.spk-cap-b b { font-size: 7.5px; }
.spk-self { margin-top: 1px; font-size: 6px; font-weight: 800; border: 1px solid #111; display: inline-block; padding: 0 2px; }
.spk-cap-empty { border-style: dashed; }
.spk-table { width: 100%; border-collapse: collapse; font-size: 6.5px; }
.spk-table th, .spk-table td { border: 1px solid #111; padding: 1px 2px; text-align: left; vertical-align: top; }
.spk-table th { background: #eee; font-weight: 800; }
.spk-table .num { text-align: right; white-space: nowrap; }
.spk-mark { font-size: 5.5px; font-weight: 800; border: 1px solid #111; padding: 0 2px; }
.spk-drawing { width: 130px; height: 46px; display: block; margin-bottom: 2px; font-size: 6px; }
.spk-foot { display: flex; justify-content: space-between; gap: 8px; border-top: 1px solid #111; margin-top: 3px; padding-top: 1px; font-size: 6px; color: #333; }
@media print {
  /* The PDF keeps the @page 8 mm margin: the sheet rule and the padding are screen-only. */
  .spk-doc { width: auto; min-height: auto; max-width: none; margin: 0; padding: 0; }
  .spk-step-row, .spk-section { break-inside: avoid; }
}
`;

/** TASK-216 (DEC-173/DEC-174): the version 2 CSS, built on the shared sheet/cap/table rules. */
export const SPK_DOCUMENT_CSS_V2 = `${SPK_DOCUMENT_CSS}
.spk-doc[data-template-version="2"] .spk-summary { display: block; }
.spk-doc[data-template-version="2"] .spk-step-row { grid-template-columns: minmax(0, 1fr) 250px; }
.spk-doc[data-template-version="2"] .spk-main { padding: 3px 8px 4px 0; }
.spk-doc[data-template-version="2"] .spk-caps { gap: 4px; }
.spk-doc[data-template-version="2"] .spk-cap { min-height: 96px; }
.spk-doc[data-template-version="2"] .spk-step-h { margin: 0; font-size: inherit; font-weight: 400; }
.spk-doc[data-template-version="2"] .spk-step-h b { font-size: 9px; }
.spk-doc[data-template-version="2"] .spk-fld { display: grid; grid-template-columns: 58px minmax(0, 1fr); column-gap: 5px; align-items: baseline; margin-top: 1px; }
.spk-doc[data-template-version="2"] .spk-fl { font-size: 6.2px; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; color: #222; }
.spk-doc[data-template-version="2"] .spk-fv { font-size: 7.1px; line-height: 1.25; min-width: 0; }
.spk-doc[data-template-version="2"] .spk-times { border-top: 1px dotted #999; margin-top: 2px; padding-top: 1px; }
.spk-doc[data-template-version="2"] .spk-time-line { font-size: 6.4px; color: #111; line-height: 1.3; }
.spk-doc[data-template-version="2"] .spk-placement { display: grid; grid-template-columns: 76px minmax(0, 1fr); gap: 6px; align-items: center; border-top: 1px dotted #999; margin-top: 2px; padding-top: 2px; }
.spk-doc[data-template-version="2"] .spk-placement.no-drawing { grid-template-columns: minmax(0, 1fr); }
.spk-doc[data-template-version="2"] .spk-placement-h { grid-column: 1 / -1; font-size: 6.4px; font-weight: 700; }
.spk-doc[data-template-version="2"] .spk-placement-map { width: 100%; height: auto; display: block; }
.spk-doc[data-template-version="2"] .spk-totals { font-size: 6.8px; margin-top: 3px; padding-top: 1px; }
.spk-doc[data-template-version="2"] .spk-cost { table-layout: fixed; }
.spk-doc[data-template-version="2"] .spk-cost col.step { width: 34%; }
.spk-doc[data-template-version="2"] .spk-cost col.cat { width: 15%; }
.spk-doc[data-template-version="2"] .spk-cost col.amt { width: 18%; }
.spk-doc[data-template-version="2"] .spk-approval { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; align-items: stretch; }
.spk-doc[data-template-version="2"] .spk-approval .spk-cap { min-height: 126px; }
.spk-doc[data-template-version="2"] .spk-approval .spk-cap-sig { min-height: 38px; }
.spk-doc[data-template-version="2"] .spk-approval-wait { font-size: 6.8px; margin-top: 2px; }
.spk-doc[data-template-version="2"] .spk-foot { margin-top: 3px; }
@media print {
  .spk-doc[data-template-version="2"] .spk-step-row,
  .spk-doc[data-template-version="2"] .spk-approval,
  .spk-doc[data-template-version="2"] .spk-placement,
  .spk-doc[data-template-version="2"] .spk-cost { break-inside: avoid; }
}
`;

/** TASK-318, DEC-193: the v2 sheet for template 3 plus the Workflow decisions table rules. */
export const SPK_DOCUMENT_CSS_V3 = `${SPK_DOCUMENT_CSS_V2.replaceAll(
  '[data-template-version="2"]',
  '[data-template-version="3"]',
)}
.spk-doc[data-template-version="3"] .spk-workflow { margin: 1px 0 2px; font-size: 6px; table-layout: auto; }
.spk-doc[data-template-version="3"] .spk-workflow td { vertical-align: top; }
.spk-doc[data-template-version="3"] .spk-workflow th,
.spk-doc[data-template-version="3"] .spk-workflow td { padding: 0 2px; }
.spk-doc[data-template-version="3"] .spk-approval .spk-cap { min-height: 114px; }
.spk-doc[data-template-version="3"] .spk-foot { margin-top: 1px; }
`;
