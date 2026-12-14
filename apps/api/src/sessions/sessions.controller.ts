import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AccountsService } from '../accounts/accounts.service.js';
import { requireAccountId } from '../accounts/http-auth.js';
import { RacesService } from '../races/races.service.js';
import { ShareLinksService } from '../share-links/share-links.service.js';
import { SessionsService, type SessionError } from './sessions.service.js';

const STATUS: Record<SessionError, number> = { INVALID_INPUT: 400, NOT_FOUND: 404, ALREADY_LIVE: 409, ENDED: 409, LIVE: 409, DUPLICATE: 409 };

/** The Runner's app (or web) sends the route when the session starts, then its progress every few seconds. */
@Controller('sessions')
export class SessionsController {
  constructor(
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(ShareLinksService) private readonly links: ShareLinksService,
    @Inject(RacesService) private readonly races: RacesService,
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
    // An imported run is drawn over its race's planned route, when it has one (the Runner's own race).
    if (rest.import && rest.session.raceId) {
      const race = await this.races.getRecord(rest.session.raceId);
      if (race && race.runnerId === runnerId) return { ...rest, raceRoute: race.route };
    }
    return rest;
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
