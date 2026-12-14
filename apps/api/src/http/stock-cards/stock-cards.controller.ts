import { StockCardExportQuerySchema, type StockCardExportQuery } from '@bmi/shared';
import {
  Catch,
  Controller,
  Get,
  HttpStatus,
  Inject,
  StreamableFile,
  UseGuards,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Response } from 'express';
import { StockCardService } from '../../core/inventory/stock-card-service.js';
import { StockCategoryNotFoundError, StockExportTooLargeError } from '../../ports/stock-cards.js';
import {
  actorOf,
  CurrentSession,
  RequireCapability,
  SessionGuard,
  type SignedIn,
} from '../auth/auth-http.js';
import { ApiFileContract, ValidQuery } from '../contract.js';

/** TASK-304 (specs/design.md 5.41, REQ-INV-008, DEC-74, DEC-180): the export of the stock card. */
@Controller('stock-cards')
@UseGuards(SessionGuard)
@RequireCapability('inventory.manage')
export class StockCardsController {
  constructor(@Inject(StockCardService) private readonly cards: StockCardService) {}

  @Get('export')
  @ApiFileContract({
    operationId: 'exportStockCards',
    summary: 'The stock card of a part, a category or all parts as xlsx or CSV; logged',
    query: { name: 'StockCardExportQuery', schema: StockCardExportQuerySchema },
    file: ['text/csv', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  })
  async export(
    @CurrentSession() session: SignedIn,
    @ValidQuery() query: StockCardExportQuery,
  ): Promise<StreamableFile> {
    const file = await this.cards.export(actorOf(session), query);
    return new StreamableFile(file.body, {
      type: file.contentType,
      disposition: `attachment; filename="${file.fileName}"`,
    });
  }
}

@Catch(StockCategoryNotFoundError, StockExportTooLargeError)
export class StockCardErrorFilter implements ExceptionFilter<Error> {
  catch(error: Error, host: ArgumentsHost): void {
    const status =
      error instanceof StockCategoryNotFoundError ? HttpStatus.NOT_FOUND : HttpStatus.BAD_REQUEST;
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(status)
      .json({ statusCode: status, message: error.message });
  }
}
