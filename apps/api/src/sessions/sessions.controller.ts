import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AccountsService } from '../accounts/accounts.service.js';
import { requireAccountId } from '../accounts/http-auth.js';
import { ShareLinksService } from '../share-links/share-links.service.js';
import { SessionsService, type SessionError } from './sessions.service.js';

const STATUS: Record<SessionError, number> = { INVALID_INPUT: 400, NOT_FOUND: 404, ALREADY_LIVE: 409, ENDED: 409, LIVE: 409 };

/** The Runner's app (or web) sends the route when the session starts, then its progress every few seconds. */
@Controller('sessions')
export class SessionsController {
  constructor(
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(ShareLinksService) private readonly links: ShareLinksService,
  ) {}

  @Get()
  async list(@Req() req: Request) {
    return { sessions: await this.sessions.listForRunner(await requireAccountId(this.accounts, req)) };
  }

  /** Own run only (another Runner's looks like a missing one): summary and progress samples. */
  @Get(':id/result')
  async result(@Req() req: Request, @Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    const result = await this.sessions.getResult(await requireAccountId(this.accounts, req), id);
    if (!result.ok) return this.fail(res, result);
    const { ok: _ok, ...rest } = result;
    return rest;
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
