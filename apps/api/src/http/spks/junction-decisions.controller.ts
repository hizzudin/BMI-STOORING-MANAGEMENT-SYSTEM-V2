import {
  SplitDecisionRequestSchema,
  SplitDecisionResponseSchema,
  type SplitDecisionRequest,
  type SplitDecisionResponse,
} from '@bmi/shared';
import {
  Controller,
  HttpCode,
  Inject,
  Param,
  ParseIntPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { SplitDecisionService } from '../../engine/workflow/split-decision-service.js';
import {
  actorOf,
  CurrentSession,
  RequireCapability,
  SessionGuard,
  type SignedIn,
} from '../auth/auth-http.js';
import { ApiContract, ValidBody } from '../contract.js';
import { hashRequest, IdempotencyKey } from '../idempotency-key.decorator.js';

/**
 * TASK-318, REQ-ENG-021, DEC-198: the held-split decision command. L1 is checked by the guard and
 * re-checked with the configured role inside the engine service; 403 precedes the 409 conflict.
 */
@Controller('spks/:id/junction-decisions')
@UseGuards(SessionGuard)
export class JunctionDecisionsController {
  constructor(@Inject(SplitDecisionService) private readonly decisions: SplitDecisionService) {}

  @Post(':decisionId/decide')
  @HttpCode(200)
  @RequireCapability('spk.create')
  @ApiContract({
    operationId: 'decideJunctionSplit',
    summary:
      'Decide one held XOR/OR split; exactly one branch for XOR, one or more for OR (REQ-ENG-021, DEC-198)',
    body: { name: 'SplitDecisionRequest', schema: SplitDecisionRequestSchema },
    response: { name: 'SplitDecisionResponse', schema: SplitDecisionResponseSchema },
  })
  async decide(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @Param('decisionId', ParseIntPipe) decisionId: number,
    @ValidBody() body: SplitDecisionRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<SplitDecisionResponse> {
    const outcome = await this.decisions.decide(actorOf(session), id, decisionId, body, {
      key,
      requestHash: hashRequest('POST', request.path, body),
    });
    return outcome.body as SplitDecisionResponse;
  }
}
