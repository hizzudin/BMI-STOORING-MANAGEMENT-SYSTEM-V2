import {
  SpkDocumentPdfRequestSchema,
  SpkDocumentPdfResponseSchema,
  SpkDocumentResponseSchema,
  type SpkDocumentPdfRequest,
  type SpkDocumentPdfResponse,
  type SpkDocumentResponse,
} from '@bmi/shared';
import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseIntPipe,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type { ClockPort } from '../../ports/clock.js';
import { SpkDocumentPdfService } from '../../core/spk/spk-document-pdf-service.js';
import { SpkDocumentService } from '../../core/spk/spk-document-service.js';
import {
  actorOf,
  CurrentSession,
  RequireCapability,
  SessionGuard,
  type SignedIn,
} from '../auth/auth-http.js';
import { ApiContract, ValidBody } from '../contract.js';
import { hashRequest, IdempotencyKey } from '../idempotency-key.decorator.js';
import { CLOCK } from '../../app.tokens.js';

/**
 * TASK-212 (REQ-SPKD-001, DEC-171, DEC-172, DEC-93): the one SPK document and its PDF. Every route
 * needs `spk.view`; the HTML is a string in the JSON body, the PDF is a private object behind a
 * fresh 15-minute signed link, and the POST's deterministic job id makes a retry a replay.
 */
@Controller('spks/:id/document')
@UseGuards(SessionGuard)
@RequireCapability('spk.view')
export class SpkDocumentsController {
  constructor(
    @Inject(SpkDocumentService) private readonly documents: SpkDocumentService,
    @Inject(SpkDocumentPdfService) private readonly pdfs: SpkDocumentPdfService,
    @Inject(CLOCK) private readonly clock: ClockPort,
  ) {}

  @Get()
  @ApiContract({
    operationId: 'getSpkDocument',
    summary:
      'SPKDocument: the server-rendered one-page HTML and its metadata (Not final until Completed)',
    response: { name: 'SpkDocumentResponse', schema: SpkDocumentResponseSchema },
  })
  async get(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SpkDocumentResponse> {
    const view = await this.documents.document(actorOf(session), id, this.clock.now());
    return {
      document: {
        spkNumber: view.model.head.number,
        title: view.model.head.title,
        version: view.version,
        notFinal: view.notFinal,
        checksum: view.checksum,
        templateVersion: view.templateVersion,
        html: view.html,
        allowedActions: view.allowedActions,
      },
    };
  }

  @Post('pdf')
  // M2: the OpenAPI default is the queued/rendering 202; a ready stored object answers 200 at runtime.
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiContract({
    operationId: 'requestSpkDocumentPdf',
    summary: 'C-27: request the PDF of the SPK document; needs an Idempotency-Key (NFR-01)',
    body: { name: 'SpkDocumentPdfRequest', schema: SpkDocumentPdfRequestSchema },
    response: { name: 'SpkDocumentPdfResponse', schema: SpkDocumentPdfResponseSchema },
  })
  async requestPdf(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody() body: SpkDocumentPdfRequest,
    @IdempotencyKey() key: string,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<SpkDocumentPdfResponse> {
    const answer = await this.pdfs.request(actorOf(session), id, body, {
      key,
      requestHash: hashRequest('POST', request.path, body),
    });
    // M2: 202 when the PDF is still queued/rendering, 200 when the stored object is immediately
    // ready with a fresh signed link (DEC-172 [S10]).
    response.status(answer.status === 'ready' ? HttpStatus.OK : HttpStatus.ACCEPTED);
    return answer;
  }

  @Get('pdf/:jobId')
  @ApiContract({
    operationId: 'getSpkDocumentPdf',
    summary:
      'C-27: the queued/rendering/ready/failed PDF status, with a fresh signed link when ready',
    response: { name: 'SpkDocumentPdfResponse', schema: SpkDocumentPdfResponseSchema },
  })
  pdfStatus(
    @CurrentSession() session: SignedIn,
    @Param('id', ParseIntPipe) id: number,
    @Param('jobId') jobId: string,
  ): Promise<SpkDocumentPdfResponse> {
    return this.pdfs.status(actorOf(session), id, jobId);
  }
}
