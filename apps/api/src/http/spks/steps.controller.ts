import {
  StepAssigneesSchema,
  StepAssignRequestSchema,
  StepReleaseRequestSchema,
  type StepAssignees,
  type StepAssignRequest,
  type StepReleaseRequest,
  StepDecisionResponseSchema,
  StepReturnRequestSchema,
  StepVerificationResponseSchema,
  StepVerifyRequestSchema,
  type StepDecisionResponse,
  type StepReturnRequest,
  type StepVerificationResponse,
  type StepVerifyRequest,
  StepPauseRequestSchema,
  StepResumeRequestSchema,
  StepStartEarlierRequestSchema,
  StepStartRequestSchema,
  StepSubmitRequestSchema,
  StepSubmitResponseSchema,
  StepTimeCorrectionRequestSchema,
  StepTimeEventsResponseSchema,
  StepWorkspaceResponseSchema,
  type StepPauseRequest,
  type StepResumeRequest,
  type StepStartEarlierRequest,
  type StepStartRequest,
  type StepSubmitRequest,
  type StepSubmitResponse,
  type StepTimeCorrectionRequest,
  type StepTimeEventsResponse,
  type StepWorkspaceResponse,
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
  Post,
  Req,
  UseGuards,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  StepConflictError,
  StepInvalidError,
  StepNotFoundError,
  StepService,
} from '../../engine/step-service.js';
import { StepAssignService } from '../../engine/step-assign-service.js';
import { StepTimeService } from '../../engine/step-time-service.js';
import { StepVerifyService } from '../../engine/step-verify-service.js';
import {
  actorOf,
  CurrentSession,
  RequireCapability,
  SessionGuard,
  type SignedIn,
} from '../auth/auth-http.js';
import { ApiContract, ValidBody } from '../contract.js';
import { hashRequest, IdempotencyKey } from '../idempotency-key.decorator.js';
import { ModuleExecuteGuard } from './module-execute.guard.js';

const Workspace = { name: 'StepWorkspaceResponse', schema: StepWorkspaceResponseSchema };
const Decision = { name: 'StepDecisionResponse', schema: StepDecisionResponseSchema };

/**
 * DEC-145, DEC-152: the engine's step routes. The execute actions ask the guard for an execute
 * capability of a registered module (DEC-149); the capability of the step's own module, the
 * executor and the assignee are the step policy (DEC-153).
 */
@Controller('spks/:id/steps')
@UseGuards(SessionGuard)
export class StepsController {
  constructor(
    @Inject(StepService) private readonly steps: StepService,
    @Inject(StepTimeService) private readonly times: StepTimeService,
    @Inject(StepVerifyService) private readonly decisions: StepVerifyService,
    @Inject(StepAssignService) private readonly assignments: StepAssignService,
  ) {}

  @Get(':stepId/assignees')
  @RequireCapability('step.assign')
  @ApiContract({
    operationId: 'getStepAssignees',
    summary:
      'AssignStep: the active users of the step executor roles and the System Admin who may execute it, without the current assignee (REQ-ENG-011, DEC-156)',
    response: { name: 'StepAssignees', schema: StepAssigneesSchema },
  })
  async assignees(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @Param('stepId', ParseIntPipe) stepId: number,
  ): Promise<StepAssignees> {
    return this.assignments.assignees(actorOf(session), id, stepId);
  }

  @Post(':stepId/assign')
  @HttpCode(200)
  @RequireCapability('step.assign')
  @ApiContract({
    operationId: 'assignStep',
    summary:
      'Assign a Locked, Open or In_Progress step, or reassign it with a reason; the users are notified (REQ-ENG-011, AC-ENG-006, DEC-156); needs an Idempotency-Key',
    body: { name: 'StepAssignRequest', schema: StepAssignRequestSchema },
    response: Decision,
  })
  async assign(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @Param('stepId', ParseIntPipe) stepId: number,
    @ValidBody() body: StepAssignRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<StepDecisionResponse> {
    const outcome = await this.assignments.assign(actorOf(session), id, stepId, body, {
      key,
      requestHash: hashRequest('POST', request.path, body),
    });
    return outcome.body as StepDecisionResponse;
  }

  @Post(':stepId/release')
  @HttpCode(200)
  @UseGuards(ModuleExecuteGuard)
  @ApiContract({
    operationId: 'releaseStep',
    summary:
      'Release a held Open or paused step with a reason; it becomes unassigned and the Planners are notified (REQ-ENG-011, DEC-156); needs an Idempotency-Key',
    body: { name: 'StepReleaseRequest', schema: StepReleaseRequestSchema },
    response: Workspace,
  })
  async release(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @Param('stepId', ParseIntPipe) stepId: number,
    @ValidBody() body: StepReleaseRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<StepWorkspaceResponse> {
    const outcome = await this.assignments.release(actorOf(session), id, stepId, body, {
      key,
      requestHash: hashRequest('POST', request.path, body),
    });
    return outcome.body as StepWorkspaceResponse;
  }

  @Get(':stepId/verification')
  @RequireCapability('spk.view')
  @ApiContract({
    operationId: 'getStepVerification',
    summary:
      'StepVerify: the submitted step, its times and its attached files by slot, with allowedActions (REQ-ENG-010)',
    response: { name: 'StepVerificationResponse', schema: StepVerificationResponseSchema },
  })
  async verification(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @Param('stepId', ParseIntPipe) stepId: number,
  ): Promise<StepVerificationResponse> {
    return { verification: await this.decisions.verification(actorOf(session), id, stepId) };
  }

  @Post(':stepId/verify')
  @HttpCode(200)
  @RequireCapability('step.verify')
  @ApiContract({
    operationId: 'verifyStep',
    summary:
      'Verify a submitted step, never your own submit outside Setup mode (REQ-ENG-005, REQ-ENG-007, BR-03); needs an Idempotency-Key',
    body: { name: 'StepVerifyRequest', schema: StepVerifyRequestSchema },
    response: Decision,
  })
  async verify(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @Param('stepId', ParseIntPipe) stepId: number,
    @ValidBody() body: StepVerifyRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<StepDecisionResponse> {
    const outcome = await this.decisions.verify(actorOf(session), id, stepId, body, {
      key,
      requestHash: hashRequest('POST', request.path, body),
    });
    return outcome.body as StepDecisionResponse;
  }

  @Post(':stepId/return')
  @HttpCode(200)
  @RequireCapability('step.verify')
  @ApiContract({
    operationId: 'returnStep',
    summary:
      'Return a submitted step to its executor with a note; it opens in a new attempt (REQ-ENG-005, REQ-ENG-015, T12); needs an Idempotency-Key',
    body: { name: 'StepReturnRequest', schema: StepReturnRequestSchema },
    response: Decision,
  })
  async returnStep(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @Param('stepId', ParseIntPipe) stepId: number,
    @ValidBody() body: StepReturnRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<StepDecisionResponse> {
    const outcome = await this.decisions.returnStep(actorOf(session), id, stepId, body, {
      key,
      requestHash: hashRequest('POST', request.path, body),
    });
    return outcome.body as StepDecisionResponse;
  }

  @Get(':stepId')
  @RequireCapability('spk.view')
  @ApiContract({
    operationId: 'getStepWorkspace',
    summary: 'The step page: the step, its time state and its allowedActions (DEC-152)',
    response: Workspace,
  })
  async workspace(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @Param('stepId', ParseIntPipe) stepId: number,
  ): Promise<StepWorkspaceResponse> {
    return { workspace: await this.times.workspace(actorOf(session), id, stepId) };
  }

  @Post(':stepId/submit')
  @HttpCode(200)
  @UseGuards(ModuleExecuteGuard)
  @ApiContract({
    operationId: 'submitStep',
    summary:
      'Submit a step: it becomes Submitted, the next step opens, the SPK moves T7 and T11 (REQ-ENG-002, DEC-145); needs an Idempotency-Key',
    body: { name: 'StepSubmitRequest', schema: StepSubmitRequestSchema },
    response: { name: 'StepSubmitResponse', schema: StepSubmitResponseSchema },
  })
  async submit(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @Param('stepId', ParseIntPipe) stepId: number,
    @ValidBody() body: StepSubmitRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<StepSubmitResponse> {
    const outcome = await this.steps.submit(actorOf(session), id, stepId, body, {
      key,
      requestHash: hashRequest('POST', request.path, body),
    });
    return outcome.body as StepSubmitResponse;
  }

  @Post(':stepId/start')
  @HttpCode(200)
  @UseGuards(ModuleExecuteGuard)
  @ApiContract({
    operationId: 'startStep',
    summary:
      'Start a step: the work time starts and an unassigned step is claimed (REQ-ENG-012); needs an Idempotency-Key',
    body: { name: 'StepStartRequest', schema: StepStartRequestSchema },
    response: Workspace,
  })
  async start(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @Param('stepId', ParseIntPipe) stepId: number,
    @ValidBody() body: StepStartRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<StepWorkspaceResponse> {
    const outcome = await this.times.start(actorOf(session), id, stepId, body, {
      key,
      requestHash: hashRequest('POST', request.path, body),
    });
    return outcome.body as StepWorkspaceResponse;
  }

  @Post(':stepId/start-earlier')
  @HttpCode(200)
  @UseGuards(ModuleExecuteGuard)
  @ApiContract({
    operationId: 'startStepEarlier',
    summary:
      'Start a step from an earlier time, at most 2 hours back, marked entered (REQ-ENG-014); needs an Idempotency-Key',
    body: { name: 'StepStartEarlierRequest', schema: StepStartEarlierRequestSchema },
    response: Workspace,
  })
  async startEarlier(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @Param('stepId', ParseIntPipe) stepId: number,
    @ValidBody() body: StepStartEarlierRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<StepWorkspaceResponse> {
    const outcome = await this.times.startEarlier(actorOf(session), id, stepId, body, {
      key,
      requestHash: hashRequest('POST', request.path, body),
    });
    return outcome.body as StepWorkspaceResponse;
  }

  @Post(':stepId/pause')
  @HttpCode(200)
  @UseGuards(ModuleExecuteGuard)
  @ApiContract({
    operationId: 'pauseStep',
    summary:
      'Pause a started step with a reason; the work time stops (REQ-ENG-013); needs an Idempotency-Key',
    body: { name: 'StepPauseRequest', schema: StepPauseRequestSchema },
    response: Workspace,
  })
  async pause(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @Param('stepId', ParseIntPipe) stepId: number,
    @ValidBody() body: StepPauseRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<StepWorkspaceResponse> {
    const outcome = await this.times.pause(actorOf(session), id, stepId, body, {
      key,
      requestHash: hashRequest('POST', request.path, body),
    });
    return outcome.body as StepWorkspaceResponse;
  }

  @Post(':stepId/resume')
  @HttpCode(200)
  @UseGuards(ModuleExecuteGuard)
  @ApiContract({
    operationId: 'resumeStep',
    summary: 'Resume a paused step at once (REQ-ENG-013, C-22); needs an Idempotency-Key',
    body: { name: 'StepResumeRequest', schema: StepResumeRequestSchema },
    response: Workspace,
  })
  async resume(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @Param('stepId', ParseIntPipe) stepId: number,
    @ValidBody() body: StepResumeRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<StepWorkspaceResponse> {
    const outcome = await this.times.resume(actorOf(session), id, stepId, body, {
      key,
      requestHash: hashRequest('POST', request.path, body),
    });
    return outcome.body as StepWorkspaceResponse;
  }

  @Post(':stepId/time-corrections')
  @HttpCode(200)
  @RequireCapability('step.correct_time')
  @ApiContract({
    operationId: 'correctStepTime',
    summary:
      'Correct a recorded Start, Pause, Resume or Submit time with a reason (REQ-ENG-014, DEC-152); needs an Idempotency-Key',
    body: { name: 'StepTimeCorrectionRequest', schema: StepTimeCorrectionRequestSchema },
    response: { name: 'StepTimeEventsResponse', schema: StepTimeEventsResponseSchema },
  })
  async correct(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @Param('stepId', ParseIntPipe) stepId: number,
    @ValidBody() body: StepTimeCorrectionRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
  ): Promise<StepTimeEventsResponse> {
    const outcome = await this.times.correct(actorOf(session), id, stepId, body, {
      key,
      requestHash: hashRequest('POST', request.path, body),
    });
    return outcome.body as StepTimeEventsResponse;
  }
}

/** 400, 404 and 409 of the step routes, each with one sentence. */
@Catch(StepNotFoundError, StepConflictError, StepInvalidError)
export class StepErrorFilter implements ExceptionFilter<Error> {
  catch(error: Error, host: ArgumentsHost): void {
    const status =
      error instanceof StepNotFoundError
        ? HttpStatus.NOT_FOUND
        : error instanceof StepConflictError
          ? HttpStatus.CONFLICT
          : HttpStatus.BAD_REQUEST;
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(status)
      .json({ statusCode: status, message: error.message });
  }
}
