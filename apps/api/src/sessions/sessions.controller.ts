import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AccountsService } from '../accounts/accounts.service.js';
import { requireAccountId } from '../accounts/http-auth.js';
import { awardFor } from '../award/award.js';
import { RacesService } from '../races/races.service.js';
import { SignaturesService } from '../signatures/signatures.service.js';
import { ShareLinksService } from '../share-links/share-links.service.js';
import { SessionsService, type SessionError } from './sessions.service.js';

const STATUS: Record<SessionError, number> = {
  INVALID_INPUT: 400,
  NOT_FOUND: 404,
  ALREADY_LIVE: 409,
  ENDED: 409,
  LIVE: 409,
  DUPLICATE: 409,
  NOT_APP_RUN: 409,
  NOT_SAME_DAY: 400,
  NO_POSITIONS: 400,
  OFF_ROUTE: 400,
};

/** The Runner's app (or web) sends the route when the session starts, then its progress every few seconds. */
@Controller('sessions')
export class SessionsController {
  constructor(
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(ShareLinksService) private readonly links: ShareLinksService,
    @Inject(RacesService) private readonly races: RacesService,
    @Inject(SignaturesService) private readonly signatures: SignaturesService,
  ) {}

  @Get()
  async list(@Req() req: Request) {
    return { sessions: await this.sessions.listForRunner(await requireAccountId(this.accounts, req)) };
  }

  /** Own run only (another Runner's looks like a missing one): summary and progress samples. */
  @Get(':id/result')
  async result(@Req() req: Request, @Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    const runnerId = await requireAccountId(this.accounts, req);
    const result = await this.sessions.getResult(runnerId, id);
    if (!result.ok) return this.fail(res, result);
    const { ok: _ok, ...rest } = result;
    const found = rest.session.raceId ? await this.races.getRecord(rest.session.raceId) : undefined;
    const race = found && found.runnerId === runnerId ? found : undefined;
    const record = await this.sessions.getRecord(id);
    const award = record && (await awardFor(record, race, (raceId) => this.signatures.forAward(raceId)));
    return {
      ...rest,
      // What the Runner said the race is (labels "Giải chạy · 21K · BIB 1234" / "Tập").
      ...(race
        ? {
            race: {
              id: race.id,
              name: race.name,
              createdAt: race.createdAt,
              ...(race.kind ? { kind: race.kind } : {}),
              ...(race.eventDistance ? { eventDistance: race.eventDistance } : {}),
              ...(race.eventMeters !== undefined ? { eventMeters: race.eventMeters } : {}),
              ...(race.bib ? { bib: race.bib } : {}),
            },
          }
        : {}),
      // An imported run is drawn over its race's planned route.
      ...(race && rest.import ? { raceRoute: race.route } : {}),
      ...(award ? { award } : {}),
    };
  }

  /**
   * The app measured badly: the watch file's numbers replace the run's (same day, same route). The run keeps its id,
   * so its race, cheers, signatures and links stay. Body `{ activity }`, as for an import.
   */
  @Post(':id/replace-with-file')
  @HttpCode(200)
  async replaceWithFile(@Req() req: Request, @Param('id') id: string, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return this.reply(res, await this.sessions.replaceWithFile(await requireAccountId(this.accounts, req), id, body, Date.now()));
  }

  /**
   * A finished run read from a watch file on the phone or in the browser: `{ activity, raceId?, name?, replaceSessionId? }`.
   * 409 DUPLICATE (with the run already there) when the history has a run starting at the same moment.
   */
  @Post('import')
  async importRun(@Req() req: Request, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const runnerId = await requireAccountId(this.accounts, req);
    const now = Date.now();
    const race = await this.races.raceForImport(runnerId, body, now);
    if (!race.ok) {
      res.status(race.error === 'NOT_FOUND' ? 404 : race.error === 'STARTED' ? 409 : 400);
      return { error: race.error, message: race.message };
    }
    const result = await this.sessions.importRun(runnerId, body, now, race.race);
    if (!result.ok) {
      res.status(STATUS[result.error]);
      return { error: result.error, message: result.message, ...('duplicate' in result ? { duplicate: result.duplicate } : {}) };
    }
    // A replaced run takes its share links with it, like a deleted one.
    const replaced = (body as Record<string, unknown> | null)?.['replaceSessionId'];
    if (typeof replaced === 'string') await this.links.deleteLinksFor(runnerId, { sessionId: replaced });
    return { session: result.session };
  }

  /** "Chạy ngay": a free run with no route. `{ id, startedAt, name? }`, chosen by the phone; sending again is safe. */
  @Post('free')
  @HttpCode(200)
  async startFree(@Req() req: Request, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return this.reply(res, await this.sessions.startFree(await requireAccountId(this.accounts, req), body, Date.now()));
  }

  @Post()
  async start(@Req() req: Request, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return this.reply(res, await this.sessions.start(await requireAccountId(this.accounts, req), body, Date.now()));
  }

  @Post(':id/updates')
  @HttpCode(200)
  async update(@Req() req: Request, @Param('id') id: string, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return this.reply(res, await this.sessions.update(await requireAccountId(this.accounts, req), id, body, Date.now()));
  }

  @Post(':id/end')
  @HttpCode(200)
  async end(@Req() req: Request, @Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    return this.reply(res, await this.sessions.end(await requireAccountId(this.accounts, req), id, Date.now()));
  }

  /** Deletes an ended run with its samples and the links made for it. */
  @Delete(':id')
  @HttpCode(200)
  async remove(@Req() req: Request, @Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    const runnerId = await requireAccountId(this.accounts, req);
    const result = await this.sessions.deleteSession(runnerId, id);
    if (!result.ok) return this.fail(res, result);
    await this.links.deleteLinksFor(runnerId, { sessionId: id });
    return { ok: true };
  }

  @Post(':id/checkpoints/:checkpointId/confirm')
  @HttpCode(200)
  async confirm(@Req() req: Request, @Param('id') id: string, @Param('checkpointId') checkpointId: string, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const result = await this.sessions.confirmCheckpoint(await requireAccountId(this.accounts, req), id, checkpointId, body, Date.now());
    return result.ok ? { checkpoint: result.checkpoint } : this.fail(res, result);
  }

  @Delete(':id/checkpoints/:checkpointId/confirm')
  @HttpCode(200)
  async unconfirm(@Req() req: Request, @Param('id') id: string, @Param('checkpointId') checkpointId: string, @Res({ passthrough: true }) res: Response) {
    const result = await this.sessions.clearCheckpointConfirmation(await requireAccountId(this.accounts, req), id, checkpointId, Date.now());
    return result.ok ? { checkpoint: result.checkpoint } : this.fail(res, result);
  }

  private fail(res: Response, result: { error: SessionError; message: string }) {
    res.status(STATUS[result.error]);
    return { error: result.error, message: result.message };
  }

  private reply(res: Response, result: Awaited<ReturnType<SessionsService['end']>>) {
    if (result.ok) return { session: result.session };
    res.status(STATUS[result.error]);
    return { error: result.error, message: result.message };
  }
}
