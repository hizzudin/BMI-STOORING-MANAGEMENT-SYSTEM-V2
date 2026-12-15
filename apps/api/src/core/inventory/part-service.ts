import {
  categoryFrom,
  categoryList,
  formatNumber,
  PART_LATEST_ROWS,
  parseDecimal,
  partStatus,
  unitLabel,
  wibCalendarDay,
  type Part,
  type PartAction,
  type PartDetailResponse,
  type PartListItem,
  type PartListResponse,
  type PartRequest,
  type PartsPageAction,
  type PartStatusRequest,
  type PartUpdateRequest,
} from '@bmi/shared';
import { ConcurrentUpdateError } from '../../ports/errors.js';
import type { IdempotentRequest, StoredResponse } from '../../ports/idempotency.js';
import {
  PART_MESSAGES,
  PartHeldError,
  PartNotFoundError,
  PartSkuTakenError,
  type PartBlockers,
  type PartFields,
  type PartGateway,
  type PartGateways,
  type PartRow,
} from '../../ports/parts.js';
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

type Key = Omit<IdempotentRequest, 'userId'>;

const MANAGE = ['inventory.manage'] as const;

const PAGE_POLICIES: Policies<null, PartsPageAction> = {
  create: { anyOf: MANAGE },
  /** TASK-303: Goods Receipt. */
  receive: { anyOf: MANAGE },
  /** TASK-304: Export on the stock card. */
  export: { anyOf: MANAGE },
};

/** What the part itself allows; an open document that names it is a 409 with its number. */
const PART_POLICIES: Policies<PartRow, PartAction> = {
  edit: { anyOf: MANAGE },
  deactivate: {
    anyOf: MANAGE,
    rules: [(_actor, part) => (part.isActive ? null : PART_MESSAGES.alreadyInactive)],
  },
  activate: {
    anyOf: MANAGE,
    rules: [(_actor, part) => (part.isActive ? PART_MESSAGES.alreadyActive : null)],
  },
};

const MOST_NUMBERS = 5;

/** A, B and C; after five numbers "and n more". */
function listed(numbers: readonly string[]): string {
  const named = numbers.slice(0, MOST_NUMBERS);
  const more = numbers.length - named.length;
  const last = more > 0 ? `${more} more` : named.pop();
  return named.length > 0 ? `${named.join(', ')} and ${last}` : `${last}`;
}

/** REQ-INV-003, DEC-178 (7): everything that blocks the deactivation, or null. */
export function deactivateBlockOf(
  { quantity, unit }: Pick<PartRow, 'quantity' | 'unit'>,
  { openSpks, draftReceipts, openOpnames }: PartBlockers,
): string | null {
  const sentence = (numbers: readonly string[], one: string, many: string) =>
    numbers.length === 0 ? [] : [(numbers.length === 1 ? one : many).replace('#', listed(numbers))];
  const sentences = [
    ...(parseDecimal(quantity).eq(0)
      ? []
      : [`${formatNumber(quantity)} ${unitLabel(unit)} are still in stock.`]),
    ...sentence(openSpks, '# is open.', '# are open.'),
    ...sentence(draftReceipts, 'Goods Receipt # is a draft.', 'Goods Receipts # are drafts.'),
    ...sentence(
      openOpnames,
      'Stock opname # is not approved yet.',
      'Stock opnames # are not approved yet.',
    ),
  ];
  return sentences.length > 0 ? sentences.join(' ') : null;
}

const listItem = (part: PartRow): PartListItem => ({ ...part, status: partStatus(part) });

/** The audit record: what a person can change, never the quantity or the cost. */
export const partRecordOf = ({
  sku,
  name,
  category,
  unit,
  brand,
  reorderPoint,
  rack,
  isActive,
}: PartRow) => ({
  sku,
  name,
  category,
  unit,
  brand,
  reorderPoint,
  rack,
  isActive,
});

/** TASK-302 (specs/design.md 5.39, REQ-INV-001 to REQ-INV-003, AC-INV-005, DEC-178): the parts master. */
export class PartService {
  constructor(private readonly unitOfWork: UnitOfWork<PartGateways>) {}

  async list(actor: Actor): Promise<PartListResponse> {
    this.assertReader(actor);
    return this.unitOfWork.run(async ({ parts }) => ({
      parts: (await parts.list()).map(listItem),
      summary: await parts.summary(),
      categories: categoryList(await parts.categoriesInUse()),
      allowedActions: allowedActions(PAGE_POLICIES, actor, null),
    }));
  }

  async detail(actor: Actor, id: number): Promise<PartDetailResponse> {
    this.assertReader(actor);
    return this.unitOfWork.run(async ({ parts }) => {
      const row = await this.found(parts, id);
      const block = deactivateBlockOf(row, await parts.blockers(row.sku));
      const { total, rows } = await parts.usedOn(row.sku, PART_LATEST_ROWS);
      return {
        part: this.view(actor, row, block),
        lock: (await parts.isNamed(row.sku)) ? PART_MESSAGES.locked : null,
        deactivateBlock: block,
        categories: categoryList(await parts.categoriesInUse()),
        usedOn: {
          total,
          rows: rows.map(({ lastIssuedAt, ...used }) => ({
            ...used,
            date: wibCalendarDay(lastIssuedAt),
          })),
        },
      };
    });
  }

  /** C-05 Save part: a new part has no stock and no cost (BR-06). */
  create(actor: Actor, request: PartRequest, key: Key): Promise<IdempotentResponse> {
    return runIdempotent(this.unitOfWork, { ...key, userId: actor.user.id }, async (gateways) => {
      const { parts } = gateways;
      assertAllowed(PAGE_POLICIES, actor, null, 'create');
      if (await parts.skuTaken(request.sku)) throw new PartSkuTakenError();
      const id = await parts.insert({
        ...request,
        category: categoryFrom(request.category, categoryList(await parts.categoriesInUse())),
      });
      return this.saved(gateways, actor, 201, 'create', id, null);
    });
  }

  /** C-17 Save changes. The part is locked first, so no line can name it in between (§5.39). */
  update(actor: Actor, id: number, request: PartUpdateRequest, key: Key) {
    return this.write(actor, id, 'edit', request.version, key, async (gateways, before) => {
      const { parts } = gateways;
      const { version: _version, reason, ...typed } = request;
      const moved = typed.sku !== before.sku || typed.unit !== before.unit;
      if (moved && (await parts.isNamed(before.sku))) throw new PartHeldError(PART_MESSAGES.locked);
      if (await parts.skuTaken(typed.sku, id)) throw new PartSkuTakenError();
      const known = categoryList(await parts.categoriesInUse(id));
      const fields: PartFields = { ...typed, category: categoryFrom(typed.category, known) };
      await parts.update(id, fields, before.version);
      return this.saved(gateways, actor, 200, 'update', id, before, reason);
    });
  }

  /** C-32: refused while there is stock or an open document names the part (REQ-INV-003). */
  deactivate(actor: Actor, id: number, { version }: PartStatusRequest, key: Key) {
    return this.write(actor, id, 'deactivate', version, key, async (gateways, before) => {
      const block = deactivateBlockOf(before, await gateways.parts.blockers(before.sku));
      if (block) throw new PartHeldError(block);
      await gateways.parts.setActive(id, false, before.version);
      return this.saved(gateways, actor, 200, 'deactivate', id, before);
    });
  }

  activate(actor: Actor, id: number, { version }: PartStatusRequest, key: Key) {
    return this.write(actor, id, 'activate', version, key, async (gateways, before) => {
      await gateways.parts.setActive(id, true, before.version);
      return this.saved(gateways, actor, 200, 'activate', id, before);
    });
  }

  /** The part FOR UPDATE, then the state policy (403), then the version (409). */
  private write(
    actor: Actor,
    id: number,
    action: PartAction,
    version: number,
    key: Key,
    work: (gateways: PartGateways, before: PartRow) => Promise<StoredResponse>,
  ): Promise<IdempotentResponse> {
    return runIdempotent(this.unitOfWork, { ...key, userId: actor.user.id }, async (gateways) => {
      const before = await this.found(gateways.parts, id, { forUpdate: true });
      assertAllowed(PART_POLICIES, actor, before, action);
      if (before.version !== version) throw new ConcurrentUpdateError();
      return work(gateways, before);
    });
  }

  private async saved(
    gateways: PartGateways,
    actor: Actor,
    status: number,
    action: string,
    id: number,
    before: PartRow | null,
    reason?: string,
  ): Promise<StoredResponse> {
    const { parts, audit } = gateways;
    const after = await this.found(parts, id);
    await audit.write({
      entity: 'part',
      entityId: id,
      action,
      ...(before ? { before: partRecordOf(before) } : {}),
      after: partRecordOf(after),
      ...(reason === undefined ? {} : { reason }),
      userId: actor.user.id,
      userRole: actor.user.role,
    });
    // TASK-305 (specs/design.md 5.42, DEC-181): a raised reorder point or an activation alerts when the
    // part is then at or below its reorder point; a new part, a deactivation and other edits do not.
    const raised =
      action === 'update' &&
      before !== null &&
      parseDecimal(after.reorderPoint).gt(parseDecimal(before.reorderPoint));
    const activated = action === 'activate' && before !== null && after.isActive;
    if (raised || activated) {
      await gateways.lowStockAlerts.part(
        {
          id: after.id,
          sku: after.sku,
          name: after.name,
          unit: after.unit,
          quantity: after.quantity,
          reorderPoint: after.reorderPoint,
          isActive: after.isActive,
        },
        after.version,
      );
    }
    const block = deactivateBlockOf(after, await parts.blockers(after.sku));
    return { status, body: { part: this.view(actor, after, block) } };
  }

  private async found(
    parts: PartGateway,
    id: number,
    options?: { forUpdate: boolean },
  ): Promise<PartRow> {
    const row = await parts.findById(id, options);
    if (!row) throw new PartNotFoundError();
    return row;
  }

  /** `allowedActions` leaves Deactivate out while something blocks it (REQ-IAM-014). */
  private view(actor: Actor, row: PartRow, block: string | null): Part {
    const actions = allowedActions(PART_POLICIES, actor, row);
    return {
      ...listItem(row),
      allowedActions: block ? actions.filter((action) => action !== 'deactivate') : actions,
    };
  }

  private assertReader(actor: Actor): void {
    if (!actor.capabilities.has('inventory.manage')) {
      throw new ActionRefusedError('parts', NOT_ALLOWED);
    }
  }
}
