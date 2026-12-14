import {
  PartDetailResponseSchema,
  PartListResponseSchema,
  PartRequestSchema,
  PartResponseSchema,
  PartStatusRequestSchema,
  PartUpdateRequestSchema,
  StockCardQuerySchema,
  StockCardsResponseSchema,
  type PartDetailResponse,
  type PartListResponse,
  type PartRequest,
  type PartResponse,
  type PartStatusRequest,
  type PartUpdateRequest,
  type StockCardQuery,
  type StockCardsResponse,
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
import { PartService } from '../../core/inventory/part-service.js';
import { StockCardService } from '../../core/inventory/stock-card-service.js';
import { PartHeldError, PartNotFoundError, PartSkuTakenError } from '../../ports/parts.js';
import {
  actorOf,
  CurrentSession,
  RequireCapability,
  SessionGuard,
  type SignedIn,
} from '../auth/auth-http.js';
import { ApiContract, ValidBody, ValidQuery } from '../contract.js';
import { hashRequest, IdempotencyKey } from '../idempotency-key.decorator.js';

const One = { name: 'PartResponse', schema: PartResponseSchema };
const Status = { name: 'PartStatusRequest', schema: PartStatusRequestSchema };

/**
 * TASK-302 (specs/design.md 5.39, REQ-INV-001 to REQ-INV-003, DEC-178): Inventory, the parts master
 * (inventory.manage). Every write needs an Idempotency-Key (NFR-01); a stale version is 409.
 */
@Controller('parts')
@UseGuards(SessionGuard)
@RequireCapability('inventory.manage')
export class PartsController {
  constructor(
    @Inject(PartService) private readonly parts: PartService,
    @Inject(StockCardService) private readonly cards: StockCardService,
  ) {}

  @Get()
  @ApiContract({
    operationId: 'listParts',
    summary: 'Every part with the summary, the categories and the allowed actions',
    response: { name: 'PartListResponse', schema: PartListResponseSchema },
  })
  list(@CurrentSession() session: SignedIn): Promise<PartListResponse> {
    return this.parts.list(actorOf(session));
  }

  @Get(':id')
  @ApiContract({
    operationId: 'getPart',
    summary: 'A part, what locks it, what blocks its deactivation, and the SPKs that used it',
    response: { name: 'PartDetailResponse', schema: PartDetailResponseSchema },
  })
  detail(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<PartDetailResponse> {
    return this.parts.detail(actorOf(session), id);
  }

  @Get(':id/stock-cards')
  @ApiContract({
    operationId: 'listPartStockCards',
    summary: 'One page of the stock card of a part, newest first (REQ-INV-007)',
    query: { name: 'StockCardQuery', schema: StockCardQuerySchema },
    response: { name: 'StockCardsResponse', schema: StockCardsResponseSchema },
  })
  stockCards(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @ValidQuery() query: StockCardQuery,
  ): Promise<StockCardsResponse> {
    return this.cards.list(actorOf(session), id, query);
  }

  @Post()
  @ApiContract({
    operationId: 'createPart',
    summary: 'Add a part, without stock or cost (C-05); needs an Idempotency-Key',
    body: { name: 'PartRequest', schema: PartRequestSchema },
    response: One,
  })
  async create(
    @CurrentSession() session: SignedIn,
    @ValidBody() body: PartRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<PartResponse> {
    const outcome = await this.parts.create(actorOf(session), body, {
      key,
      requestHash: hashRequest('POST', request.path, body),
    });
    return outcome.body as PartResponse;
  }

  @Patch(':id')
  @ApiContract({
    operationId: 'updatePart',
    summary: 'Edit a part with a reason (C-17); needs an Idempotency-Key',
    body: { name: 'PartUpdateRequest', schema: PartUpdateRequestSchema },
    response: One,
  })
  async update(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody() body: PartUpdateRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<PartResponse> {
    const outcome = await this.parts.update(actorOf(session), id, body, {
      key,
      requestHash: hashRequest('PATCH', request.path, body),
    });
    return outcome.body as PartResponse;
  }

  @Post(':id/deactivate')
  @HttpCode(200)
  @ApiContract({
    operationId: 'deactivatePart',
    summary: 'Deactivate a part (C-32); needs an Idempotency-Key',
    body: Status,
    response: One,
  })
  async deactivate(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody() body: PartStatusRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<PartResponse> {
    const outcome = await this.parts.deactivate(actorOf(session), id, body, {
      key,
      requestHash: hashRequest('POST', request.path, body),
    });
    return outcome.body as PartResponse;
  }

  @Post(':id/activate')
  @HttpCode(200)
  @ApiContract({
    operationId: 'activatePart',
    summary: 'Activate a part again; needs an Idempotency-Key',
    body: Status,
    response: One,
  })
  async activate(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody() body: PartStatusRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<PartResponse> {
    const outcome = await this.parts.activate(actorOf(session), id, body, {
      key,
      requestHash: hashRequest('POST', request.path, body),
    });
    return outcome.body as PartResponse;
  }
}

/** 404 and 409 of the part routes, each with one sentence. */
@Catch(PartNotFoundError, PartHeldError, PartSkuTakenError)
export class PartErrorFilter implements ExceptionFilter<Error> {
  catch(error: Error, host: ArgumentsHost): void {
    const status = error instanceof PartNotFoundError ? HttpStatus.NOT_FOUND : HttpStatus.CONFLICT;
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(status)
      .json({ statusCode: status, message: error.message });
  }
}
