import {
  CONDITION_FIELD_TYPES,
  ModuleRowSchema,
  type ConditionFieldDeclaration,
  type PermissionCode,
} from '@bmi/shared';
import type { BoundHooksFactory, DocumentRowsHook, ModuleCatalog } from '../../ports/registry.js';
import type { ModuleContract, RegisteredModule } from '../module-contract.js';

/**
 * TASK-203 (specs/design.md 5.26): the modules in code, as the composition root hands them over.
 * Pure: the engine and `core/spk` ask it through the `ModuleCatalog` port (DEC-149).
 */
export class ModuleCatalogService implements ModuleCatalog {
  private readonly byCode = new Map<string, RegisteredModule>();
  private readonly fieldsByCode = new Map<string, readonly ConditionFieldDeclaration[]>();
  private readonly codes: readonly PermissionCode[];

  constructor(modules: readonly RegisteredModule[]) {
    for (const module of modules) {
      const { code, row } = module.contract;
      if (this.byCode.has(code)) throw new Error(`Two modules share the code ${code}.`);
      const parsed = ModuleRowSchema.safeParse(row);
      if (!parsed.success || row.code !== code) {
        const why = parsed.success ? `its row code is ${row.code}` : parsed.error.message;
        throw new Error(`The registry row of module ${code} is invalid: ${why}`);
      }
      const fields = module.contract.declaresConditionFields?.() ?? [];
      const seen = new Set<string>();
      for (const field of fields) {
        if (!field.key.startsWith(`step.${code}.`) || field.key.length > 160) {
          throw new Error(`Module ${code} declared field ${field.key} outside its own prefix.`);
        }
        if (seen.has(field.key)) throw new Error(`Module ${code} declared ${field.key} twice.`);
        if (!field.label.trim())
          throw new Error(`Module ${code} field ${field.key} needs a label.`);
        if (!CONDITION_FIELD_TYPES.includes(field.type)) {
          throw new Error(`Module ${code} field ${field.key} has an unknown type.`);
        }
        if (field.type === 'enum' && (field.enumValues?.length ?? 0) === 0) {
          throw new Error(`Module ${code} enum field ${field.key} needs values.`);
        }
        seen.add(field.key);
      }
      this.fieldsByCode.set(code, fields);
      this.byCode.set(code, module);
    }
    this.codes = [...new Set(modules.map((m) => m.contract.executeCapability))].sort();
  }

  contractOf(code: string): ModuleContract<unknown> | null {
    return this.byCode.get(code)?.contract ?? null;
  }

  executeCapabilityOf(code: string): PermissionCode | null {
    return this.contractOf(code)?.executeCapability ?? null;
  }

  executeCapabilities(): readonly PermissionCode[] {
    return this.codes;
  }

  hooksOf(code: string): BoundHooksFactory | null {
    return this.byCode.get(code)?.bind ?? null;
  }

  /** DEC-172 [B1]: null without a code or without a `documentRows` hook in the contract. */
  documentRowsOf(code: string): DocumentRowsHook | null {
    const module = this.byCode.get(code);
    if (!module?.contract.documentRows) return null;
    return module.documentRows;
  }

  isImplemented(code: string): boolean {
    return this.byCode.has(code);
  }

  conditionFieldsOf(code: string): readonly ConditionFieldDeclaration[] {
    return this.fieldsByCode.get(code) ?? [];
  }
}
