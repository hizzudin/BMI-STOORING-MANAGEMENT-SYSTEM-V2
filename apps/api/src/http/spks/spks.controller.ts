import {
  CompletionRequestResponseSchema,
  CompletionRequestSchema,
  SpkCancelRequestSchema,
  SpkDetailResponseSchema,
  SpkFormOptionsResponseSchema,
  SpkListQuerySchema,
  SpkListResponseSchema,
  SpkRequestSchema,
  SpkResponseSchema,
  SpkSubmitRequestSchema,
  SpkUpdateRequestSchema,
  type CompletionRequest,
  type CompletionRequestResponse,
  type SpkCancelRequest,
  type SpkDetailResponse,
  type SpkFormOptionsResponse,
  type SpkListQuery,
  type SpkListResponse,
  type SpkRequest,
  type SpkResponse,
  type SpkSubmitRequest,
  type SpkUpdateRequest,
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
import { SpkListService } from '../../core/spk/spk-list-service.js';
import { CompletionService } from '../../core/spk/completion-service.js';
import { CompletionConflictError } from '../../core/spk/completion-policies.js';
import { SpkInvalidError, SpkNotFoundError, SpkService } from '../../core/spk/spk-service.js';
import {
  actorOf,
  CurrentSession,
  RequireCapability,
  SessionGuard,
  type SignedIn,
} from '../auth/auth-http.js';
import { ApiContract, ValidBody, ValidQuery } from '../contract.js';
import { hashRequest, IdempotencyKey } from '../idempotency-key.decorator.js';
import { WorkflowPlanInvalidError } from '../../core/spk/workflow-plan.js';

const One = { name: 'SpkResponse', schema: SpkResponseSchema };

/** REQ-SPK-001, REQ-SPK-002, REQ-SPK-010, REQ-SPK-011, REQ-SPK-013, REQ-SPK-015, T1, T2, T5, DEC-126, DEC-127. */
@Controller('spks')
@UseGuards(SessionGuard)
export class SpksController {
  constructor(
    @Inject(SpkService) private readonly spks: SpkService,
    @Inject(SpkListService) private readonly lists: SpkListService,
    @Inject(CompletionService) private readonly completions: CompletionService,
  ) {}

  @Get()
  @RequireCapability('spk.view')
  @ApiContract({
    operationId: 'listSpks',
    summary: 'SPKList: one page of a tab, with every tab count (DEC-127)',
    query: { name: 'SpkListQuery', schema: SpkListQuerySchema },
    response: { name: 'SpkListResponse', schema: SpkListResponseSchema },
  })
  list(
    @CurrentSession() session: SignedIn,
    @ValidQuery() query: SpkListQuery,
  ): Promise<SpkListResponse> {
    return this.lists.list(actorOf(session), query);
  }

  @Get(':id/detail')
  @RequireCapability('spk.view')
  @ApiContract({
    operationId: 'getSpkDetail',
    summary: 'SPKDetail: steps, approval rows and costs (read only)',
    response: { name: 'SpkDetailResponse', schema: SpkDetailResponseSchema },
  })
  async detail(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SpkDetailResponse> {
    return { detail: await this.lists.detail(actorOf(session), id) };
  }

  @Get('options')
  @RequireCapability('spk.create')
  @ApiContract({
    operationId: 'spkFormOptions',
    summary: 'The vehicles Create SPK offers (never an Inactive one)',
    response: { name: 'SpkFormOptionsResponse', schema: SpkFormOptionsResponseSchema },
  })
  options(@CurrentSession() session: SignedIn): Promise<SpkFormOptionsResponse> {
    return this.spks.options(actorOf(session));
  }

  @Post()
  @RequireCapability('spk.create')
  @ApiContract({
    operationId: 'createSpk',
    summary: 'Save a new SPK as Draft with its steps (T1, REQ-SPK-017); needs an Idempotency-Key',
    body: { name: 'SpkRequest', schema: SpkRequestSchema },
    response: One,
  })
  async create(
    @CurrentSession() session: SignedIn,
    @ValidBody() body: SpkRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<SpkResponse> {
    const outcome = await this.spks.create(actorOf(session), body, {
      key,
      requestHash: hashRequest('POST', request.path, body),
    });
    return outcome.body as SpkResponse;
  }

  @Get(':id')
  @RequireCapability('spk.view', 'spk.create')
  @ApiContract({ operationId: 'getSpk', summary: 'One SPK', response: One })
  async get(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SpkResponse> {
    return { spk: await this.spks.get(actorOf(session), id) };
  }

  @Patch(':id')
  @RequireCapability('spk.create')
  @ApiContract({
    operationId: 'updateSpk',
    summary:
      'Save draft: the fields and the whole step list (C-15, DEC-159); needs an Idempotency-Key',
    body: { name: 'SpkUpdateRequest', schema: SpkUpdateRequestSchema },
    response: One,
  })
  async update(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody() body: SpkUpdateRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<SpkResponse> {
    const outcome = await this.spks.update(actorOf(session), id, body, {
      key,
      requestHash: hashRequest('PATCH', request.path, body),
    });
    return outcome.body as SpkResponse;
  }

  @Post(':id/submit')
  @HttpCode(200)
  @RequireCapability('spk.create')
  @ApiContract({
    operationId: 'submitSpk',
    summary:
      'Save and submit for approval in one transaction (T2, T5, REQ-REG-004); needs an Idempotency-Key',
    body: { name: 'SpkSubmitRequest', schema: SpkSubmitRequestSchema },
    response: One,
  })
  async submit(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody() body: SpkSubmitRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<SpkResponse> {
    const outcome = await this.spks.submit(actorOf(session), id, body, {
      key,
      requestHash: hashRequest('POST', request.path, body),
    });
    return outcome.body as SpkResponse;
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequireCapability('spk.create')
  @ApiContract({
    operationId: 'cancelSpk',
    summary:
      'The creator cancels its Draft or Rejected SPK with a reason (T6, DEC-129); needs an Idempotency-Key',
    body: { name: 'SpkCancelRequest', schema: SpkCancelRequestSchema },
    response: One,
  })
  async cancel(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody() body: SpkCancelRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<SpkResponse> {
    const outcome = await this.spks.cancel(actorOf(session), id, body, {
      key,
      requestHash: hashRequest('POST', request.path, body),
    });
    return outcome.body as SpkResponse;
  }

  @Post(':id/approver-cancel')
  @HttpCode(200)
  @RequireCapability('spk.cancel')
  @ApiContract({
    operationId: 'approverCancelSpk',
    summary:
      'An Approver cancels an open SPK with a reason (T15, TX-14, DEC-140); needs an Idempotency-Key',
    body: { name: 'SpkCancelRequest', schema: SpkCancelRequestSchema },
    response: One,
  })
  async approverCancel(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody() body: SpkCancelRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<SpkResponse> {
    const outcome = await this.spks.approverCancel(actorOf(session), id, body, {
      key,
      requestHash: hashRequest('POST', request.path, body),
    });
    return outcome.body as SpkResponse;
  }

  @Post(':id/request-completion')
  @HttpCode(200)
  @RequireCapability('step.request_completion')
  @ApiContract({
    operationId: 'requestCompletion',
    summary:
      'SPKDetailVerify: request completion when every step is Verified or Skipped (T13, REQ-ENG-006, DEC-166); needs an Idempotency-Key',
    body: { name: 'CompletionRequest', schema: CompletionRequestSchema },
    response: { name: 'CompletionRequestResponse', schema: CompletionRequestResponseSchema },
  })
  async requestCompletion(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody() body: CompletionRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<CompletionRequestResponse> {
    const outcome = await this.completions.request(actorOf(session), id, body, {
      key,
      requestHash: hashRequest('POST', request.path, body),
    });
    return outcome.body as CompletionRequestResponse;
  }
}

/** 409: the SPK or a step does not allow the completion request now (DEC-166, AC-ENG-002). */
@Catch(CompletionConflictError)
export class CompletionErrorFilter implements ExceptionFilter<CompletionConflictError> {
  catch(error: CompletionConflictError, host: ArgumentsHost): void {
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(HttpStatus.CONFLICT)
      .json({ statusCode: HttpStatus.CONFLICT, message: error.message });
  }
}

/** 400 and 404 of the SPK routes, each with one sentence. */
@Catch(SpkNotFoundError, SpkInvalidError)
export class SpkErrorFilter implements ExceptionFilter<Error> {
  catch(error: Error, host: ArgumentsHost): void {
    const status =
      error instanceof SpkNotFoundError ? HttpStatus.NOT_FOUND : HttpStatus.BAD_REQUEST;
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(status)
      .json({ statusCode: status, message: error.message });
  }
}

/** 400 of a plan save: the first violation is the message; the client gets every violation. */
@Catch(WorkflowPlanInvalidError)
export class WorkflowPlanErrorFilter implements ExceptionFilter<WorkflowPlanInvalidError> {
  catch(error: WorkflowPlanInvalidError, host: ArgumentsHost): void {
    host.switchToHttp().getResponse<Response>().status(HttpStatus.BAD_REQUEST).json({
      statusCode: HttpStatus.BAD_REQUEST,
      message: error.message,
      violations: error.violations,
    });
  }
}
