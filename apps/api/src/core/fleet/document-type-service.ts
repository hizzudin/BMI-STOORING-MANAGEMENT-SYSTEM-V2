import type {
  DocumentType,
  DocumentTypeListResponse,
  DocumentTypeRequest,
  DocumentTypeUpdateRequest,
} from '@bmi/shared';
import type {
  DocumentTypeFields,
  DocumentTypeGateways,
  DocumentTypeRow,
} from '../../ports/document-types.js';
import {
  PresetNotOfferedError,
  PresetUnknownError,
  type PresetRow,
} from '../../ports/spk-presets.js';
import type { UnitOfWork } from '../../ports/unit-of-work.js';
import { ActionRefusedError, NOT_ALLOWED, type Actor } from '../iam/actions.js';

export const DOCUMENT_TYPE_MESSAGES = {
  codeTaken: 'Another document type already uses this code.',
  notFound: 'This document type does not exist or is no longer active.',
  unknownClass: 'Choose the required classes from the list.',
} as const;

/** 404: no active type with this id. */
export class DocumentTypeNotFoundError extends Error {
  constructor() {
    super(DOCUMENT_TYPE_MESSAGES.notFound);
    this.name = 'DocumentTypeNotFoundError';
  }
}

/** 409: the code is taken. */
export class DocumentTypeConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DocumentTypeConflictError';
  }
}

/** 400: the request names a class that does not exist. */
export class DocumentTypeInvalidError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DocumentTypeInvalidError';
  }
}

const view = (row: DocumentTypeRow): DocumentType => ({
  id: row.id,
  code: row.code,
  name: row.name,
  usualValidityMonths: row.usualValidityMonths,
  warningDays: row.warningDays,
  receiptRequired: row.receiptRequired,
  classIds: [...row.classIds],
  presetId: row.presetId,
});

const fieldsOf = (
  request: DocumentTypeUpdateRequest,
  presetId: number | null,
): DocumentTypeFields => ({
  name: request.name,
  usualValidityMonths: request.usualValidityMonths,
  warningDays: request.warningDays,
  receiptRequired: request.receiptRequired,
  presetId,
});

/** REQ-DOC-001, REQ-DOC-002, DEC-20, DEC-121: the document types master of the System Admin. */
export class DocumentTypeService {
  constructor(private readonly unitOfWork: UnitOfWork<DocumentTypeGateways>) {}

  list(actor: Actor): Promise<DocumentTypeListResponse> {
    this.requireManager(actor);
    return this.unitOfWork.run(async ({ documentTypes, presets }) => {
      const types = await documentTypes.listActive();
      const named = types.flatMap((type) => (type.presetId === null ? [] : [type.presetId]));
      return {
        documentTypes: types.map(view),
        classes: await documentTypes.classes(),
        allowedActions: ['create', 'edit', 'deactivate'],
        presets: (await presets.choices(named)).map((preset) => ({
          id: preset.id,
          name: preset.name,
          version: preset.version,
          active: preset.isActive,
        })),
      };
    });
  }

  /** C-31: a new type with a typed code (unique without regard to case). */
  create(actor: Actor, request: DocumentTypeRequest): Promise<DocumentType> {
    this.requireManager(actor);
    return this.unitOfWork.run(async (gateways) => {
      if (await gateways.documentTypes.codeTaken(request.code)) {
        throw new DocumentTypeConflictError(DOCUMENT_TYPE_MESSAGES.codeTaken);
      }
      await this.checkClasses(gateways, request.classIds);
      const held = await this.holdPreset(gateways, request.presetId);
      const presetId = await this.presetFor(gateways, held, null);
      const id = await gateways.documentTypes.insert(request.code, fieldsOf(request, presetId));
      await gateways.documentTypes.setClasses(id, request.classIds);
      const after = await this.load(gateways, id);
      await this.audit(gateways, actor, id, 'create', null, after);
      return view(after);
    });
  }

  /** C-17: one save of the fields and the required classes, one audit record. */
  update(actor: Actor, id: number, request: DocumentTypeUpdateRequest): Promise<DocumentType> {
    this.requireManager(actor);
    return this.unitOfWork.run(async (gateways) => {
      // DEC-163 B2: the preset rows before the type row, the global lock order.
      const held = await this.holdPreset(gateways, request.presetId);
      const before = await this.load(gateways, id, true);
      await this.checkClasses(gateways, request.classIds);
      const presetId = await this.presetFor(gateways, held, before.presetId);
      await gateways.documentTypes.update(id, fieldsOf(request, presetId));
      await gateways.documentTypes.setClasses(id, request.classIds);
      const after = await this.load(gateways, id);
      await this.audit(gateways, actor, id, 'update', before, after);
      return view(after);
    });
  }

  /** C-32: no longer offered for new documents; documents already entered keep it. */
  deactivate(actor: Actor, id: number): Promise<void> {
    this.requireManager(actor);
    return this.unitOfWork.run(async (gateways) => {
      const before = await this.load(gateways, id, true);
      await gateways.documentTypes.deactivate(id);
      await this.audit(gateways, actor, id, 'deactivate', before, { ...before, isActive: false });
    });
  }

  /** The picked preset held FOR SHARE with its family's newest version; 400 when unknown. */
  private async holdPreset(
    gateways: DocumentTypeGateways,
    presetId: number | null,
  ): Promise<{ row: PresetRow; newest: PresetRow } | null> {
    if (presetId === null) return null;
    const held = await gateways.presets.holdForReference(presetId);
    if (!held) throw new PresetUnknownError();
    return held;
  }

  /**
   * DEC-162 (7), DEC-163: a master names the newest version. A pick in the stored preset's family
   * keeps the stored id with no active check (a stale page that did not touch the field); any
   * other must be active (REQ-REG-005) and stores its family's newest version.
   */
  private async presetFor(
    gateways: DocumentTypeGateways,
    held: { row: PresetRow; newest: PresetRow } | null,
    stored: number | null,
  ): Promise<number | null> {
    if (!held) return null;
    if (stored !== null && (await gateways.presets.newestOf(stored))?.id === held.newest.id) {
      return stored;
    }
    if (!held.newest.isActive) throw new PresetNotOfferedError();
    return held.newest.id;
  }

  private async checkClasses(gateways: DocumentTypeGateways, classIds: readonly number[]) {
    const known = new Set((await gateways.documentTypes.classes()).map((c) => c.id));
    if (classIds.some((id) => !known.has(id))) {
      throw new DocumentTypeInvalidError(DOCUMENT_TYPE_MESSAGES.unknownClass);
    }
  }

  private async load(
    gateways: DocumentTypeGateways,
    id: number,
    forUpdate = false,
  ): Promise<DocumentTypeRow> {
    const row = await gateways.documentTypes.findById(id, { forUpdate });
    if (!row?.isActive) throw new DocumentTypeNotFoundError();
    return row;
  }

  private audit(
    gateways: DocumentTypeGateways,
    actor: Actor,
    id: number,
    action: string,
    before: DocumentTypeRow | null,
    after: DocumentTypeRow,
  ): Promise<number> {
    return gateways.audit.write({
      entity: 'document_type',
      entityId: id,
      action,
      ...(before ? { before } : {}),
      after,
      userId: actor.user.id,
      userRole: actor.user.role,
    });
  }

  private requireManager(actor: Actor): void {
    if (!actor.capabilities.has('masterdata.manage')) {
      throw new ActionRefusedError('document_types', NOT_ALLOWED);
    }
  }
}
