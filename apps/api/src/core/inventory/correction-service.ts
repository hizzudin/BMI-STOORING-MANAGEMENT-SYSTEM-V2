import { parseDecimal, toAmount, type GrCorrectionRequest } from '@bmi/shared';
import type { ClockPort } from '../../ports/clock.js';
import type { StoredFileRow } from '../../ports/files.js';
import {
  ReceiptNotFoundError,
  ReceiptRefusedError,
  type ReceiptGateways,
  type SheetRow,
} from '../../ports/goods-receipts.js';
import type { IdempotentRequest } from '../../ports/idempotency.js';
import type { UnitOfWork } from '../../ports/unit-of-work.js';
import type { Actor } from '../iam/actions.js';
import { runIdempotent, type IdempotentResponse } from '../idempotency/run-idempotent.js';
import { correctedFigures } from './receipt-figures.js';
import { assertWhole, lockReceipt, savedReceipt } from './receipt-service.js';
import { StockLedger } from './stock-ledger.js';

const NOT_USABLE = 'This file cannot be used here.';

function sheetSentence({ number, kind, approved }: SheetRow): string {
  const why =
    kind === 'Opening'
      ? `opening balance ${number} set the stock of this part after the receipt was posted`
      : approved
        ? `stock opname ${number} counted this part after the receipt was posted`
        : `stock opname ${number} counts this part and is not approved yet`;
  return `The quantity cannot be corrected: ${why}. The unit price can still be corrected.`;
}

/** The rules of a step attachment (REQ-FUP-006, REQ-FUP-009); a photo is no invoice (DEC-179). */
function assertUsable(file: StoredFileRow | null, userId: number): asserts file is StoredFileRow {
  if (!file || file.uploadedBy !== userId || file.attachedAt || file.profile === 'Photo') {
    throw new ReceiptRefusedError(NOT_USABLE);
  }
  const name = file.originalName ?? `file ${file.id}`;
  if (file.status === 'Expired') {
    throw new ReceiptRefusedError(`The file ${name} has expired. Upload it again and post.`);
  }
  if (file.status === 'Rejected') {
    const why = file.rejectReason ?? 'it could not be processed.';
    throw new ReceiptRefusedError(`The file ${name} failed: ${why} Replace it and post again.`);
  }
  if (file.status === 'Pending') throw new ReceiptRefusedError('Wait until the file is ready.');
}

/**
 * TASK-303 (specs/design.md 5.40, REQ-INV-005, DEC-177, DEC-179): GR correction. The request holds the
 * figures that should be right; the posted line itself never changes.
 */
export class CorrectionService {
  constructor(
    private readonly unitOfWork: UnitOfWork<ReceiptGateways>,
    private readonly clock: ClockPort,
  ) {}

  correct(
    actor: Actor,
    id: number,
    request: GrCorrectionRequest,
    key: Omit<IdempotentRequest, 'userId'>,
  ): Promise<IdempotentResponse> {
    const userId = actor.user.id;
    return runIdempotent(this.unitOfWork, { ...key, userId }, async (gateways) => {
      const { receipts, parts, files, ledger, numbers, audit, lowStockAlerts } = gateways;
      const receipt = await lockReceipt(gateways, actor, id, 'correct', request.version);
      const line = (await receipts.linesOf([id])).find(({ id: own }) => own === request.lineId);
      if (!line) throw new ReceiptNotFoundError('This line is not in the Goods Receipt.');
      const { quantity, unitPrice, sku } = line;
      if (quantity === null || unitPrice === null || receipt.postedAt === null) {
        throw new Error(`${receipt.number} is posted without its figures`);
      }
      // Files are locked before parts, as in the step engine.
      const file =
        request.invoiceFileId === null
          ? null
          : await files.findById(request.invoiceFileId, { forUpdate: true });
      if (request.invoiceFileId !== null) assertUsable(file, userId);

      const earlier = (await receipts.correctionsOf([id])).filter(
        ({ lineId }) => lineId === line.id,
      );
      const now = correctedFigures({ quantity, unitPrice }, earlier);
      const qtyChange = toAmount(parseDecimal(request.quantity).minus(now.quantity).toFixed());
      const moves = !parseDecimal(qtyChange).eq(0);
      const newUnitPrice = parseDecimal(request.unitPrice).eq(now.unitPrice)
        ? null
        : request.unitPrice;
      if (!moves && newUnitPrice === null) {
        throw new ReceiptRefusedError('Change the quantity or the unit price.');
      }
      if (moves) {
        // FOR UPDATE, which also waits for an opname row that is not committed yet (§5.40).
        const part = await parts.findById(line.partId, { forUpdate: true });
        if (!part) throw new Error(`${sku} is not in the parts catalog`);
        assertWhole(sku, part.unit, request.quantity);
        const sheet = await receipts.sheetAgainst(sku, receipt.postedAt);
        if (sheet) throw new ReceiptRefusedError(sheetSentence(sheet));
      }

      await ledger.lockPositions([sku]);
      const at = this.clock.now();
      const number = await numbers.next('GRC', at);
      await receipts.insertCorrection({
        number,
        lineId: line.id,
        qtyChange,
        newUnitPrice,
        reason: request.reason,
        postedBy: userId,
        postedAt: at,
        invoiceFile: file?.storageKey ?? null,
      });
      await new StockLedger(ledger, lowStockAlerts).post({ number, userId, at, issuedTo: null }, [
        { type: 'GRC', sku, receiptItemId: line.id, qtyChange, newUnitPrice },
      ]);
      if (file) await files.attach(file.id, at);
      await receipts.touch(id, receipt.version);
      await audit.write({
        entity: 'goods_receipt',
        entityId: id,
        action: 'correct',
        before: { sku, quantity: now.quantity, unitPrice: now.unitPrice },
        after: { sku, quantity: request.quantity, unitPrice: request.unitPrice, number },
        reason: request.reason,
        userId,
        userRole: actor.user.role,
      });
      return savedReceipt(gateways, actor, 201, id);
    });
  }
}
