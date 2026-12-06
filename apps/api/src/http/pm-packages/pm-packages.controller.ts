import {
  PmPackageListResponseSchema,
  PmPackageRequestSchema,
  PmPackageResponseSchema,
  PmPackageStatusRequestSchema,
  PmPackageUpdateRequestSchema,
  type PmPackageListResponse,
  type PmPackageRequest,
  type PmPackageResponse,
  type PmPackageStatusRequest,
  type PmPackageUpdateRequest,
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
import { PmPackageService } from '../../core/registry/pm-package-service.js';
import {
  PmPackageCodeTakenError,
  PmPackageInvalidError,
  PmPackageNotFoundError,
} from '../../ports/pm-packages.js';
import {
  actorOf,
  CurrentSession,
  RequireCapability,
  SessionGuard,
  type SignedIn,
} from '../auth/auth-http.js';
import { ApiContract, ValidBody } from '../contract.js';
import { hashRequest, IdempotencyKey } from '../idempotency-key.decorator.js';

const One = { name: 'PmPackageResponse', schema: PmPackageResponseSchema };

/**
 * TASK-209 (specs/design.md 5.33, REQ-REG-007, DEC-164, DEC-165): Settings › PM packages
 * (registry.manage). Every write needs an Idempotency-Key (NFR-01); a stale version is 409.
 */
@Controller('pm-packages')
@UseGuards(SessionGuard)
@RequireCapability('registry.manage')
export class PmPackagesController {
  constructor(@Inject(PmPackageService) private readonly packages: PmPackageService) {}

  @Get()
  @ApiContract({
    operationId: 'listPmPackages',
    summary: 'PM packages per vehicle class with their classes, presets and allowed actions',
    response: { name: 'PmPackageListResponse', schema: PmPackageListResponseSchema },
  })
  list(@CurrentSession() session: SignedIn): Promise<PmPackageListResponse> {
    return this.packages.list(actorOf(session));
  }

  @Post()
  @ApiContract({
    operationId: 'createPmPackage',
    summary: 'New PM package (C-31); needs an Idempotency-Key',
    body: { name: 'PmPackageRequest', schema: PmPackageRequestSchema },
    response: One,
  })
  async create(
    @CurrentSession() session: SignedIn,
    @ValidBody() body: PmPackageRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<PmPackageResponse> {
    const outcome = await this.packages.create(actorOf(session), body, {
      key,
      requestHash: hashRequest('POST', request.path, body),
    });
    return outcome.body as PmPackageResponse;
  }

  @Patch(':id')
  @ApiContract({
    operationId: 'updatePmPackage',
    summary: 'Save a PM package: fields and the whole task list (C-17); needs an Idempotency-Key',
    body: { name: 'PmPackageUpdateRequest', schema: PmPackageUpdateRequestSchema },
    response: One,
  })
  async update(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody() body: PmPackageUpdateRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<PmPackageResponse> {
    const outcome = await this.packages.update(actorOf(session), id, body, {
      key,
      requestHash: hashRequest('PATCH', request.path, body),
    });
    return outcome.body as PmPackageResponse;
  }

  @Post(':id/deactivate')
  @HttpCode(200)
  @ApiContract({
    operationId: 'deactivatePmPackage',
    summary: 'Deactivate a PM package (C-32); needs an Idempotency-Key',
    body: { name: 'PmPackageStatusRequest', schema: PmPackageStatusRequestSchema },
    response: One,
  })
  async deactivate(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody() body: PmPackageStatusRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<PmPackageResponse> {
    const outcome = await this.packages.deactivate(actorOf(session), id, body, {
      key,
      requestHash: hashRequest('POST', request.path, body),
    });
    return outcome.body as PmPackageResponse;
  }

  @Post(':id/activate')
  @HttpCode(200)
  @ApiContract({
    operationId: 'activatePmPackage',
    summary: 'Activate a PM package again; needs an Idempotency-Key',
    body: { name: 'PmPackageStatusRequest', schema: PmPackageStatusRequestSchema },
    response: One,
  })
  async activate(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody() body: PmPackageStatusRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<PmPackageResponse> {
    const outcome = await this.packages.activate(actorOf(session), id, body, {
      key,
      requestHash: hashRequest('POST', request.path, body),
    });
    return outcome.body as PmPackageResponse;
  }
}

/** 400, 404 and 409 of the PM package routes, each with one sentence. */
@Catch(PmPackageNotFoundError, PmPackageCodeTakenError, PmPackageInvalidError)
export class PmPackageErrorFilter implements ExceptionFilter<Error> {
  catch(error: Error, host: ArgumentsHost): void {
    const status =
      error instanceof PmPackageNotFoundError
        ? HttpStatus.NOT_FOUND
        : error instanceof PmPackageCodeTakenError
          ? HttpStatus.CONFLICT
          : HttpStatus.BAD_REQUEST;
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(status)
      .json({ statusCode: status, message: error.message });
  }
}
