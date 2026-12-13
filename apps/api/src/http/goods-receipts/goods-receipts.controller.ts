import {
  GoodsReceiptDraftRequestSchema,
  GoodsReceiptListQuerySchema,
  GoodsReceiptListResponseSchema,
  GoodsReceiptPostRequestSchema,
  GoodsReceiptResponseSchema,
  GoodsReceiptSavedResponseSchema,
  GoodsReceiptUpdateRequestSchema,
  GoodsReceiptVersionRequestSchema,
  GrCorrectionRequestSchema,
  type GoodsReceiptDraftRequest,
  type GoodsReceiptListQuery,
  type GoodsReceiptListResponse,
  type GoodsReceiptPostRequest,
  type GoodsReceiptResponse,
  type GoodsReceiptSavedResponse,
  type GoodsReceiptUpdateRequest,
  type GoodsReceiptVersionRequest,
  type GrCorrectionRequest,
} from '@bmi/shared';
import {
  Catch,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Req,
  UseGuards,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { CorrectionService } from '../../core/inventory/correction-service.js';
import { ReceiptService } from '../../core/inventory/receipt-service.js';
import { ReceiptNotFoundError, ReceiptRefusedError } from '../../ports/goods-receipts.js';
import {
  actorOf,
  CurrentSession,
  RequireCapability,
  SessionGuard,
  type SignedIn,
} from '../auth/auth-http.js';
import { ApiContract, ValidBody, ValidQuery } from '../contract.js';
import { hashRequest, IdempotencyKey } from '../idempotency-key.decorator.js';

const Saved = { name: 'GoodsReceiptSavedResponse', schema: GoodsReceiptSavedResponseSchema };

/**
 * TASK-303 (specs/design.md 5.40, REQ-INV-004, REQ-INV-005, DEC-179): Goods Receipt and GR correction
 * (inventory.manage). Every write needs an Idempotency-Key (NFR-01); a stale version is 409.
 */
@Controller('goods-receipts')
@UseGuards(SessionGuard)
@RequireCapability('inventory.manage')
export class GoodsReceiptsController {
  constructor(
    @Inject(ReceiptService) private readonly receipts: ReceiptService,
    @Inject(CorrectionService) private readonly corrections: CorrectionService,
  ) {}

  @Get()
  @ApiContract({
    operationId: 'listGoodsReceipts',
    summary: 'Goods Receipts, newest first, in pages',
    query: { name: 'GoodsReceiptListQuery', schema: GoodsReceiptListQuerySchema },
    response: { name: 'GoodsReceiptListResponse', schema: GoodsReceiptListResponseSchema },
  })
  list(
    @CurrentSession() session: SignedIn,
    @ValidQuery() query: GoodsReceiptListQuery,
  ): Promise<GoodsReceiptListResponse> {
    return this.receipts.list(actorOf(session), query);
  }

  @Get(':id')
  @ApiContract({
    operationId: 'getGoodsReceipt',
    summary: 'A Goods Receipt with its lines as corrected and its corrections',
    response: { name: 'GoodsReceiptResponse', schema: GoodsReceiptResponseSchema },
  })
  async detail(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<GoodsReceiptResponse> {
    return { receipt: await this.receipts.detail(actorOf(session), id) };
  }

  @Post()
  @ApiContract({
    operationId: 'createGoodsReceipt',
    summary: 'Save a new Goods Receipt as a draft; needs an Idempotency-Key',
    body: { name: 'GoodsReceiptDraftRequest', schema: GoodsReceiptDraftRequestSchema },
    response: Saved,
  })
  async create(
    @CurrentSession() session: SignedIn,
    @ValidBody() body: GoodsReceiptDraftRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<GoodsReceiptSavedResponse> {
    const outcome = await this.receipts.create(actorOf(session), body, {
      key,
      requestHash: hashRequest('POST', request.path, body),
    });
    return outcome.body as GoodsReceiptSavedResponse;
  }

  @Patch(':id')
  @ApiContract({
    operationId: 'updateGoodsReceipt',
    summary: 'Save a whole draft; needs an Idempotency-Key',
    body: { name: 'GoodsReceiptUpdateRequest', schema: GoodsReceiptUpdateRequestSchema },
    response: Saved,
  })
  async update(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody() body: GoodsReceiptUpdateRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<GoodsReceiptSavedResponse> {
    const outcome = await this.receipts.update(actorOf(session), id, body, {
      key,
      requestHash: hashRequest('PATCH', request.path, body),
    });
    return outcome.body as GoodsReceiptSavedResponse;
  }

  @Post(':id/post')
  @HttpCode(200)
  @ApiContract({
    operationId: 'postGoodsReceipt',
    summary: 'Save and post a Goods Receipt: stock and average cost at once (AC-INV-001)',
    body: { name: 'GoodsReceiptPostRequest', schema: GoodsReceiptPostRequestSchema },
    response: Saved,
  })
  async post(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody() body: GoodsReceiptPostRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<GoodsReceiptSavedResponse> {
    const outcome = await this.receipts.post(actorOf(session), id, body, {
      key,
      requestHash: hashRequest('POST', request.path, body),
    });
    return outcome.body as GoodsReceiptSavedResponse;
  }

  @Post(':id/delete')
  @HttpCode(200)
  @ApiContract({
    operationId: 'deleteGoodsReceipt',
    summary: 'Delete a draft; its number is not used again; needs an Idempotency-Key',
    body: { name: 'GoodsReceiptVersionRequest', schema: GoodsReceiptVersionRequestSchema },
    response: Saved,
  })
  async remove(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody() body: GoodsReceiptVersionRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<GoodsReceiptSavedResponse> {
    const outcome = await this.receipts.remove(actorOf(session), id, body, {
      key,
      requestHash: hashRequest('POST', request.path, body),
    });
    return outcome.body as GoodsReceiptSavedResponse;
  }

  @Post(':id/corrections')
  @ApiContract({
    operationId: 'correctGoodsReceipt',
    summary: 'Correct the quantity or the unit price of a posted line (REQ-INV-005)',
    body: { name: 'GrCorrectionRequest', schema: GrCorrectionRequestSchema },
    response: Saved,
  })
  async correct(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody() body: GrCorrectionRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<GoodsReceiptSavedResponse> {
    const outcome = await this.corrections.correct(actorOf(session), id, body, {
      key,
      requestHash: hashRequest('POST', request.path, body),
    });
    return outcome.body as GoodsReceiptSavedResponse;
  }
}

/** 404 and 409 of the Goods Receipt routes, each with one sentence. */
@Catch(ReceiptNotFoundError, ReceiptRefusedError)
export class ReceiptErrorFilter implements ExceptionFilter<Error> {
  catch(error: Error, host: ArgumentsHost): void {
    const status =
      error instanceof ReceiptNotFoundError ? HttpStatus.NOT_FOUND : HttpStatus.CONFLICT;
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(status)
      .json({ statusCode: status, message: error.message });
  }
}
