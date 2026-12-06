import {
  SpkPresetListResponseSchema,
  SpkPresetRenameRequestSchema,
  SpkPresetRequestSchema,
  SpkPresetResponseSchema,
  type SpkPresetListResponse,
  type SpkPresetRenameRequest,
  type SpkPresetRequest,
  type SpkPresetResponse,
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
import { SpkPresetService } from '../../core/presets/spk-preset-service.js';
import {
  PresetNameTakenError,
  PresetNotFoundError,
  PresetNotOfferedError,
  PresetUnknownError,
} from '../../ports/spk-presets.js';
import {
  actorOf,
  CurrentSession,
  RequireCapability,
  SessionGuard,
  type SignedIn,
} from '../auth/auth-http.js';
import { ApiContract, ValidBody } from '../contract.js';
import { hashRequest, IdempotencyKey } from '../idempotency-key.decorator.js';

const One = { name: 'SpkPresetResponse', schema: SpkPresetResponseSchema };

/**
 * TASK-208 (specs/design.md 5.32, REQ-REG-003, REQ-ENG-004, DEC-162, DEC-163): SPK presets. The
 * list is read by `registry.manage` and by `spk.create` (Start from preset); every change needs
 * `registry.manage` and an Idempotency-Key.
 */
@Controller('spk-presets')
@UseGuards(SessionGuard)
export class SpkPresetsController {
  constructor(@Inject(SpkPresetService) private readonly presets: SpkPresetService) {}

  @Get()
  @RequireCapability('registry.manage', 'spk.create')
  @ApiContract({
    operationId: 'listSpkPresets',
    summary:
      'Every SPK preset at its newest version with its steps, users and allowed actions (REQ-REG-003)',
    response: { name: 'SpkPresetListResponse', schema: SpkPresetListResponseSchema },
  })
  list(@CurrentSession() session: SignedIn): Promise<SpkPresetListResponse> {
    return this.presets.list(actorOf(session));
  }

  @Post()
  @RequireCapability('registry.manage')
  @ApiContract({
    operationId: 'saveSpkPreset',
    summary:
      'Save as preset: a new preset, or the next version of the preset with this name regardless of case (DEC-162); needs an Idempotency-Key',
    body: { name: 'SpkPresetRequest', schema: SpkPresetRequestSchema },
    response: One,
  })
  async save(
    @CurrentSession() session: SignedIn,
    @ValidBody() body: SpkPresetRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<SpkPresetResponse> {
    const outcome = await this.presets.save(actorOf(session), body, {
      key,
      requestHash: hashRequest('POST', request.path, body),
    });
    return outcome.body as SpkPresetResponse;
  }

  @Patch(':id')
  @RequireCapability('registry.manage')
  @ApiContract({
    operationId: 'renameSpkPreset',
    summary:
      'Rename every version of a preset, unique regardless of case, from the name on screen (DEC-162, DEC-163); needs an Idempotency-Key',
    body: { name: 'SpkPresetRenameRequest', schema: SpkPresetRenameRequestSchema },
    response: One,
  })
  async rename(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody() body: SpkPresetRenameRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<SpkPresetResponse> {
    const outcome = await this.presets.rename(actorOf(session), id, body, {
      key,
      requestHash: hashRequest('PATCH', request.path, body),
    });
    return outcome.body as SpkPresetResponse;
  }

  @Post(':id/deactivate')
  @HttpCode(200)
  @RequireCapability('registry.manage')
  @ApiContract({
    operationId: 'deactivateSpkPreset',
    summary:
      'Deactivate every version of a preset; SPKs and masters keep their reference (DEC-162); needs an Idempotency-Key',
    response: One,
  })
  async deactivate(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<SpkPresetResponse> {
    const outcome = await this.presets.deactivate(actorOf(session), id, {
      key,
      requestHash: hashRequest('POST', request.path, {}),
    });
    return outcome.body as SpkPresetResponse;
  }
}

/**
 * The preset errors, wherever they are thrown (the preset, SPK and document type routes): 400 an
 * unknown preset, 404 no such preset, 409 a name taken or a preset no longer offered.
 */
@Catch(PresetNotFoundError, PresetUnknownError, PresetNotOfferedError, PresetNameTakenError)
export class SpkPresetErrorFilter implements ExceptionFilter<Error> {
  catch(error: Error, host: ArgumentsHost): void {
    const status =
      error instanceof PresetNotFoundError
        ? HttpStatus.NOT_FOUND
        : error instanceof PresetUnknownError
          ? HttpStatus.BAD_REQUEST
          : HttpStatus.CONFLICT;
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(status)
      .json({ statusCode: status, message: error.message });
  }
}
