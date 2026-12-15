import {
  isWholeUnit,
  lineTotal,
  parseDecimal,
  receiptTotal,
  unitLabel,
  wibCalendarDay,
  type GoodsReceipt,
  type GoodsReceiptAction,
  type GoodsReceiptDraftRequest,
  type GoodsReceiptListItem,
  type GoodsReceiptListQuery,
  type GoodsReceiptListResponse,
  type GoodsReceiptPostRequest,
  type GoodsReceiptSavedResponse,
  type GoodsReceiptsPageAction,
  type GoodsReceiptUpdateRequest,
  type GoodsReceiptVersionRequest,
} from '@bmi/shared';
import type { ClockPort } from '../../ports/clock.js';
import { ConcurrentUpdateError } from '../../ports/errors.js';
import type { FileViews } from '../../ports/files.js';
import {
  ReceiptNotFoundError,
  ReceiptRefusedError,
  type CorrectionRow,
  type NewReceiptLine,
  type ReceiptGateways,
  type ReceiptHead,
  type ReceiptLineRow,
  type ReceiptRow,
} from '../../ports/goods-receipts.js';
import type { IdempotentRequest, StoredResponse } from '../../ports/idempotency.js';
import type { PartRow } from '../../ports/parts.js';
import type { UnitOfWork } from '../../ports/unit-of-work.js';
import {
  ActionRefusedError,
  allowedActions,
  assertAllowed,
  NOT_ALLOWED,
  type Actor,
  type Policies,
} from '../iam/actions.js';
import { runIdempotent, type IdempotentResponse } from '../idempotency/run-idempotent.js';
import { partRecordOf } from './part-service.js';
import { correctedFigures } from './receipt-figures.js';
import { StockLedger } from './stock-ledger.js';

type Key = Omit<IdempotentRequest, 'userId'>;

const MANAGE = ['inventory.manage'] as const;

const PAGE_POLICIES: Policies<null, GoodsReceiptsPageAction> = { create: { anyOf: MANAGE } };

/** AC-INV-002: a posted receipt is corrected, never edited. A draft has no owner (DEC-179 (2)). */
const draftOnly = {
  anyOf: MANAGE,
  rules: [
    (_actor: Actor, { status, number }: ReceiptRow) =>
      status === 'Draft'
        ? null
        : `${number} is posted and cannot be edited. Correct it with a GR correction.`,
  ],
};
const RECEIPT_POLICIES: Policies<ReceiptRow, GoodsReceiptAction> = {
  edit: draftOnly,
  post: draftOnly,
  delete: draftOnly,
  correct: {
    anyOf: MANAGE,
    rules: [
      (_actor, { status, number }) =>
        status === 'Posted' ? null : `${number} is a draft: edit it instead of correcting it.`,
    ],
  },
};

/** DEC-177: pcs and set are counted whole. The unit is read while the part is held. */
export function assertWhole(sku: string, unit: PartRow['unit'], quantity: string | null): void {
  if (quantity === null || !isWholeUnit(unit) || parseDecimal(quantity).mod(1).eq(0)) return;
  throw new ReceiptRefusedError(`${sku} is counted in ${unitLabel(unit)}: enter a whole number.`);
}

/** The receipt FOR UPDATE, then the state policy (403), then the version (409). */
export async function lockReceipt(
  { receipts }: ReceiptGateways,
  actor: Actor,
  id: number,
  action: GoodsReceiptAction,
  version: number,
): Promise<ReceiptRow> {
  const receipt = await receipts.findById(id, { forUpdate: true });
  if (!receipt) throw new ReceiptNotFoundError();
  assertAllowed(RECEIPT_POLICIES, actor, receipt, action);
  if (receipt.version !== version) throw new ConcurrentUpdateError();
  return receipt;
}

/** The answer of a write: without file links, because it is kept under the idempotency key. */
export async function savedReceipt(
  { receipts }: ReceiptGateways,
  actor: Actor,
  status: number,
  id: number,
): Promise<StoredResponse> {
  const receipt = await receipts.findById(id);
  if (!receipt) throw new ReceiptNotFoundError();
  const body: GoodsReceiptSavedResponse = {
    receipt: {
      id,
      number: receipt.number,
      status: receipt.status,
      version: receipt.version,
      allowedActions: allowedActions(RECEIPT_POLICIES, actor, receipt),
    },
  };
  return { status, body };
}

const correctionsOfLine = (corrections: readonly CorrectionRow[], lineId: number) =>
  corrections.filter((correction) => correction.lineId === lineId);

/** The line as it is now; a line of a draft may still be empty. */
function figuresOf({ id, quantity, unitPrice }: ReceiptLineRow, corrections: CorrectionRow[]) {
  return quantity === null || unitPrice === null
    ? { quantity, unitPrice, steps: [] }
    : correctedFigures({ quantity, unitPrice }, correctionsOfLine(corrections, id));
}

function listItem(
  receipt: ReceiptRow,
  lines: ReceiptLineRow[],
  corrections: CorrectionRow[],
): GoodsReceiptListItem {
  const { id, number, status, vendorName, poNumber, postedAt } = receipt;
  return {
    id,
    number,
    status,
    vendorName,
    poNumber,
    lineCount: lines.length,
    total: receiptTotal(lines.map((line) => figuresOf(line, corrections))),
    postedDate: postedAt && wibCalendarDay(postedAt),
  };
}

/** The audit record of a receipt. */
const recordOf = (receipt: ReceiptRow, lines: ReceiptLineRow[]) => ({
  number: receipt.number,
  status: receipt.status,
  receivedDate: receipt.receivedDate,
  vendor: receipt.vendorName,
  poNumber: receipt.poNumber,
  invoiceNumber: receipt.invoiceNumber,
  lines: lines.map(({ sku, quantity, unitPrice, expiryDate, rack }) => ({
    sku,
    quantity,
    unitPrice,
    expiryDate,
    rack,
  })),
});

/**
 * TASK-303 (specs/design.md 5.40, REQ-INV-004, AC-INV-001, AC-INV-002, DEC-179): Goods Receipts.
 * `post` is the pattern of every document that moves stock: its own row, its parts held as active,
 * its lines, the stock positions, and only then the time.
 */
export class ReceiptService {
  constructor(
    private readonly unitOfWork: UnitOfWork<ReceiptGateways>,
    private readonly clock: ClockPort,
    private readonly files: FileViews,
  ) {}

  async list(actor: Actor, query: GoodsReceiptListQuery): Promise<GoodsReceiptListResponse> {
    this.assertReader(actor);
    const { q, page, pageSize } = query;
    return this.unitOfWork.run(async ({ receipts }) => {
      const { total, rows } = await receipts.page({
        search: q ?? '',
        offset: (page - 1) * pageSize,
        limit: pageSize,
      });
      const ids = rows.map(({ id }) => id);
      const lines = await receipts.linesOf(ids);
      const corrections = await receipts.correctionsOf(ids);
      return {
        receipts: rows.map((receipt) =>
          listItem(
            receipt,
            lines.filter(({ receiptId }) => receiptId === receipt.id),
            corrections,
          ),
        ),
        pagination: {
          page,
          pageSize,
          total,
          totalPages: Math.max(1, Math.ceil(total / pageSize)),
        },
        allowedActions: allowedActions(PAGE_POLICIES, actor, null),
      };
    });
  }

  async detail(actor: Actor, id: number): Promise<GoodsReceipt> {
    this.assertReader(actor);
    const { receipt, lines, corrections } = await this.unitOfWork.run(async ({ receipts }) => {
      const found = await receipts.findById(id);
      if (!found) throw new ReceiptNotFoundError();
      return {
        receipt: found,
        lines: await receipts.linesOf([id]),
        corrections: await receipts.correctionsOf([id]),
      };
    });
    // After the unit of work: the file views open their own.
    const files = await this.files.views(corrections.flatMap(({ fileId }) => fileId ?? []));

    const figures = new Map(lines.map((line) => [line.id, figuresOf(line, corrections)]));
    const shownLines = lines.map((line) => {
      const { quantity, unitPrice } = figures.get(line.id) ?? line;
      return {
        id: line.id,
        sku: line.sku,
        partName: line.partName,
        unit: line.unit,
        quantity,
        unitPrice,
        total: lineTotal({ quantity, unitPrice }),
        expiryDate: line.expiryDate,
        rack: line.rack,
        partRack: line.partRack,
      };
    });
    const shownCorrections = lines.flatMap(({ id: lineId, sku, partName, unit }) =>
      correctionsOfLine(corrections, lineId).flatMap((correction, index) => {
        const step = figures.get(lineId)?.steps[index];
        if (!step) return [];
        return {
          id: correction.id,
          number: correction.number,
          postedAt: correction.postedAt.toISOString(),
          sku,
          partName,
          unit,
          ...step,
          reason: correction.reason,
          byName: correction.byName,
          file: files.find((file) => file.id === correction.fileId) ?? null,
        };
      }),
    );
    const { vendorId, postedAt } = receipt;
    return {
      id,
      number: receipt.number,
      status: receipt.status,
      version: receipt.version,
      receivedDate: receipt.receivedDate,
      vendor:
        vendorId === null
          ? null
          : {
              id: vendorId,
              name: receipt.vendorName ?? '',
              isActive: receipt.vendorActive ?? false,
            },
      poNumber: receipt.poNumber,
      invoiceNumber: receipt.invoiceNumber,
      total: receiptTotal(shownLines),
      posted: postedAt && { at: postedAt.toISOString(), byName: receipt.postedByName ?? '' },
      lines: shownLines,
      corrections: shownCorrections.sort((a, b) => b.id - a.id),
      allowedActions: allowedActions(RECEIPT_POLICIES, actor, receipt),
    };
  }

  /** Save draft: the number is given at the first save (DEC-111). */
  create(actor: Actor, request: GoodsReceiptDraftRequest, key: Key): Promise<IdempotentResponse> {
    return runIdempotent(this.unitOfWork, { ...key, userId: actor.user.id }, async (gateways) => {
      assertAllowed(PAGE_POLICIES, actor, null, 'create');
      const head = await this.headOf(gateways, request, null);
      const lines = await this.linesToSave(gateways, request.lines);
      const number = await gateways.numbers.next('GR', this.clock.now());
      const id = await gateways.receipts.insert(number, head, actor.user.id);
      await gateways.receipts.replaceLines(id, lines);
      await this.audit(gateways, actor, 'create', id, null);
      return savedReceipt(gateways, actor, 201, id);
    });
  }

  /** The whole draft, its lines included. */
  update(actor: Actor, id: number, request: GoodsReceiptUpdateRequest, key: Key) {
    return this.write(actor, id, 'edit', request.version, key, async (gateways, draft) => {
      const before = recordOf(draft, await gateways.receipts.linesOf([id]));
      const head = await this.headOf(gateways, request, draft.vendorId);
      const lines = await this.linesToSave(gateways, request.lines);
      await gateways.receipts.replaceLines(id, lines);
      await gateways.receipts.update(id, head, draft.version);
      await this.audit(gateways, actor, 'update', id, before);
    });
  }

  /** Delete draft: the number is not used again, and the draft holds no part any more. */
  remove(actor: Actor, id: number, { version }: GoodsReceiptVersionRequest, key: Key) {
    return runIdempotent(this.unitOfWork, { ...key, userId: actor.user.id }, async (gateways) => {
      const { receipts, audit } = gateways;
      const draft = await lockReceipt(gateways, actor, id, 'delete', version);
      const before = recordOf(draft, await receipts.linesOf([id]));
      await receipts.remove(id, version, this.clock.now());
      await audit.write({
        entity: 'goods_receipt',
        entityId: id,
        action: 'delete',
        before,
        userId: actor.user.id,
        userRole: actor.user.role,
      });
      const body: GoodsReceiptSavedResponse = {
        receipt: {
          id,
          number: draft.number,
          status: draft.status,
          version: version + 1,
          allowedActions: [],
        },
      };
      return { status: 200, body };
    });
  }

  /** Post receipt: saves the whole receipt and raises stock and average cost at once (AC-INV-001). */
  post(actor: Actor, id: number, request: GoodsReceiptPostRequest, key: Key) {
    return this.write(actor, id, 'post', request.version, key, async (gateways, draft) => {
      const { receipts, ledger, lowStockAlerts } = gateways;
      const before = recordOf(draft, await receipts.linesOf([id]));
      const head = await this.headOf(gateways, request, draft.vendorId);
      const lines = await this.linesToSave(gateways, request.lines);
      await receipts.replaceLines(id, lines);

      const skus = [...new Set(lines.map(({ sku }) => sku))];
      await ledger.lockPositions(skus);
      // Only now: the times of two documents of one part follow the order of their changes.
      const at = this.clock.now();
      await receipts.update(id, head, draft.version, { by: actor.user.id, at });
      await new StockLedger(ledger, lowStockAlerts).post(
        { number: draft.number, userId: actor.user.id, at, issuedTo: null },
        (await receipts.linesOf([id])).map(({ id: receiptItemId, sku, quantity, unitPrice }) => {
          if (quantity === null || unitPrice === null) throw new Error(`${sku} has no figures`);
          return { type: 'GR', sku, receiptItemId, qty: quantity, unitPrice };
        }),
      );
      await this.moveRacks(gateways, actor, draft.number, lines);
      await receipts.fillRacks(id);
      await this.audit(gateways, actor, 'post', id, before);
    });
  }

  private write(
    actor: Actor,
    id: number,
    action: GoodsReceiptAction,
    version: number,
    key: Key,
    work: (gateways: ReceiptGateways, draft: ReceiptRow) => Promise<void>,
  ): Promise<IdempotentResponse> {
    return runIdempotent(this.unitOfWork, { ...key, userId: actor.user.id }, async (gateways) => {
      await work(gateways, await lockReceipt(gateways, actor, id, action, version));
      return savedReceipt(gateways, actor, 200, id);
    });
  }

  /** A draft keeps the vendor it has, also when that vendor was deactivated since. */
  private async headOf(
    { vendors }: ReceiptGateways,
    { receivedDate, vendorId, poNumber, invoiceNumber }: ReceiptHead,
    savedVendorId: number | null,
  ): Promise<ReceiptHead> {
    if (receivedDate > this.clock.wibToday()) {
      throw new ReceiptRefusedError('The receipt date is today or earlier.');
    }
    if (vendorId !== null && vendorId !== savedVendorId) {
      const vendor = await vendors.findById(vendorId);
      if (!vendor?.isActive || (vendor.kind !== 'Supplier' && vendor.kind !== 'Shop')) {
        throw new ReceiptRefusedError('Choose an active vendor of type Supplier or Shop.');
      }
    }
    return { receivedDate, vendorId, poNumber, invoiceNumber };
  }

  /** The parts held as active, then their units and racks, which nobody but a receipt changes now. */
  private async linesToSave(
    { parts }: ReceiptGateways,
    lines: readonly NewReceiptLine[],
  ): Promise<NewReceiptLine[]> {
    const skus = [...new Set(lines.map(({ sku }) => sku))];
    await parts.holdActive(skus);
    const held = new Map((await parts.bySkus(skus)).map((part) => [part.sku, part]));
    return lines.map((line) => {
      const part = held.get(line.sku);
      if (!part) throw new Error(`${line.sku} was held but not read`);
      assertWhole(line.sku, part.unit, line.quantity);
      return { ...line, rack: line.rack === part.rack ? null : line.rack };
    });
  }

  /** DEC-179 (6): a rack that a person changed becomes the rack of the part; the last line wins. */
  private async moveRacks(
    { parts, audit }: ReceiptGateways,
    actor: Actor,
    receiptNumber: string,
    lines: readonly NewReceiptLine[],
  ): Promise<void> {
    const racks = new Map(lines.flatMap(({ sku, rack }) => (rack === null ? [] : [[sku, rack]])));
    for (const part of await parts.bySkus([...racks.keys()])) {
      const rack = racks.get(part.sku);
      if (rack === undefined || rack === part.rack) continue;
      await parts.moveRack(part.id, rack, part.version);
      await audit.write({
        entity: 'part',
        entityId: part.id,
        action: 'update',
        before: partRecordOf(part),
        after: partRecordOf({ ...part, rack }),
        reason: receiptNumber,
        userId: actor.user.id,
        userRole: actor.user.role,
      });
    }
  }

  private async audit(
    { receipts, audit }: ReceiptGateways,
    actor: Actor,
    action: string,
    id: number,
    before: ReturnType<typeof recordOf> | null,
  ): Promise<void> {
    const after = await receipts.findById(id);
    if (!after) throw new ReceiptNotFoundError();
    await audit.write({
      entity: 'goods_receipt',
      entityId: id,
      action,
      ...(before ? { before } : {}),
      after: recordOf(after, await receipts.linesOf([id])),
      userId: actor.user.id,
      userRole: actor.user.role,
    });
  }

  private assertReader(actor: Actor): void {
    if (!actor.capabilities.has('inventory.manage')) {
      throw new ActionRefusedError('goods receipts', NOT_ALLOWED);
    }
  }
}
