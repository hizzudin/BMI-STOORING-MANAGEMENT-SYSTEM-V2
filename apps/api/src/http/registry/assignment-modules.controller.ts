import {
  AssignmentModuleListResponseSchema,
  AssignmentModuleSchema,
  ModuleOrderRequestSchema,
  ModuleRenameRequestSchema,
  ModuleStatusChangeRequestSchema,
  type AssignmentModule,
  type AssignmentModuleListResponse,
  type ModuleOrderRequest,
  type ModuleRenameRequest,
  type ModuleStatusChangeRequest,
} from '@bmi/shared';
import {
  Catch,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Req,
  UseGuards,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  ModuleNotFoundError,
  ModuleOrderInvalidError,
  ModuleUnavailableError,
  RegistryService,
} from '../../engine/registry/registry-service.js';
import { ModuleNameTakenError } from '../../ports/registry.js';
import {
  actorOf,
  CurrentSession,
  RequireCapability,
  SessionGuard,
  type SignedIn,
} from '../auth/auth-http.js';
import { ApiContract, ValidBody } from '../contract.js';
import { hashRequest, IdempotencyKey } from '../idempotency-key.decorator.js';

const One = { name: 'AssignmentModule', schema: AssignmentModuleSchema };
const Many = { name: 'AssignmentModuleListResponse', schema: AssignmentModuleListResponseSchema };
const Reason = { name: 'ModuleStatusChangeRequest', schema: ModuleStatusChangeRequestSchema };

/**
 * TASK-203 and TASK-215 (REQ-REG-002, REQ-REG-005, REQ-REG-008, DEC-148, DEC-150, DEC-151): the
 * module registry for `registry.manage`: the list, a module's name, the palette order, and
 * deactivate and activate. Each change needs an Idempotency-Key.
 */
@Controller('assignment-modules')
@UseGuards(SessionGuard)
export class AssignmentModulesController {
  constructor(@Inject(RegistryService) private readonly registry: RegistryService) {}

  @Get()
  @RequireCapability('registry.manage')
  @ApiContract({
    operationId: 'listAssignmentModules',
    summary:
      'Every module row in palette order with its status, open SPKs and allowed actions (REQ-REG-002, REQ-REG-008)',
    response: Many,
  })
  list(@CurrentSession() session: SignedIn): Promise<AssignmentModuleListResponse> {
    return this.registry.list(actorOf(session));
  }

  @Put('order')
  @HttpCode(200)
  @RequireCapability('registry.manage')
  @ApiContract({
    operationId: 'reorderAssignmentModules',
    summary:
      'Save the whole Create SPK palette order, every module once with its version (DEC-150); needs an Idempotency-Key',
    body: { name: 'ModuleOrderRequest', schema: ModuleOrderRequestSchema },
    response: Many,
  })
  async reorder(
    @CurrentSession() session: SignedIn,
    @ValidBody() body: ModuleOrderRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<AssignmentModuleListResponse> {
    const outcome = await this.registry.reorder(actorOf(session), body, {
      key,
      requestHash: hashRequest('PUT', request.path, body),
    });
    return outcome.body as AssignmentModuleListResponse;
  }

  @Patch(':code')
  @RequireCapability('registry.manage')
  @ApiContract({
    operationId: 'renameAssignmentModule',
    summary:
      "Change a module's name, unique regardless of case (DEC-150); needs an Idempotency-Key",
    body: { name: 'ModuleRenameRequest', schema: ModuleRenameRequestSchema },
    response: One,
  })
  async rename(
    @CurrentSession() session: SignedIn,
    @Param('code') code: string,
    @ValidBody() body: ModuleRenameRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<AssignmentModule> {
    const outcome = await this.registry.rename(actorOf(session), code, body, {
      key,
      requestHash: hashRequest('PATCH', request.path, body),
    });
    return outcome.body as AssignmentModule;
  }

  @Post(':code/deactivate')
  @HttpCode(200)
  @RequireCapability('registry.manage')
  @ApiContract({
    operationId: 'deactivateAssignmentModule',
    summary:
      'Deactivate a module with a reason: no new step may use it, old SPKs stay readable (REQ-REG-005); needs an Idempotency-Key',
    body: Reason,
    response: One,
  })
  deactivate(
    @CurrentSession() session: SignedIn,
    @Param('code') code: string,
    @ValidBody() body: ModuleStatusChangeRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<AssignmentModule> {
    return this.change('deactivate', session, code, body, key, request);
  }

  @Post(':code/activate')
  @HttpCode(200)
  @RequireCapability('registry.manage')
  @ApiContract({
    operationId: 'activateAssignmentModule',
    summary: 'Activate a module again with a reason (REQ-REG-005); needs an Idempotency-Key',
    body: Reason,
    response: One,
  })
  activate(
    @CurrentSession() session: SignedIn,
    @Param('code') code: string,
    @ValidBody() body: ModuleStatusChangeRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<AssignmentModule> {
    return this.change('activate', session, code, body, key, request);
  }

  private async change(
    action: 'deactivate' | 'activate',
    session: SignedIn,
    code: string,
    body: ModuleStatusChangeRequest,
    key: string,
    request: Request,
  ): Promise<AssignmentModule> {
    const outcome = await this.registry[action](actorOf(session), code, body, {
      key,
      requestHash: hashRequest('POST', request.path, body),
    });
    return outcome.body as AssignmentModule;
  }
}

/** 400, 404 and 409 of the registry routes, each with one sentence. */
@Catch(ModuleNotFoundError, ModuleOrderInvalidError, ModuleNameTakenError, ModuleUnavailableError)
export class RegistryErrorFilter implements ExceptionFilter<Error> {
  catch(error: Error, host: ArgumentsHost): void {
    const status =
      error instanceof ModuleNotFoundError
        ? HttpStatus.NOT_FOUND
        : error instanceof ModuleOrderInvalidError
          ? HttpStatus.BAD_REQUEST
          : HttpStatus.CONFLICT;
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(status)
      .json({ statusCode: status, message: error.message });
  }
}
