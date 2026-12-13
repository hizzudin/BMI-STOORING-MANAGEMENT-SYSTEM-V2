import { Catch, HttpStatus, type ArgumentsHost } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import type { Response } from 'express';
import { StockLedgerError, type StockRefusal } from '../core/inventory/stock-movement.js';
import { PartNotOfferedError } from '../ports/parts.js';

/** What a person can meet; every other refusal of the ledger is a fault of the code (500). */
const FOR_A_PERSON: readonly StockRefusal[] = ['NotEnoughStock', 'InactivePart'];

/** TASK-303 (specs/design.md 5.40): the 409 of every document that moves stock. */
@Catch(PartNotOfferedError, StockLedgerError)
export class StockErrorFilter extends BaseExceptionFilter<Error> {
  override catch(error: Error, host: ArgumentsHost): void {
    if (error instanceof StockLedgerError && !FOR_A_PERSON.includes(error.code)) {
      super.catch(error, host);
      return;
    }
    const statusCode = HttpStatus.CONFLICT;
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(statusCode)
      .json({ statusCode, message: error.message });
  }
}
