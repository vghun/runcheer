import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AccountsService } from '../accounts/accounts.service.js';
import { requireAccountId } from '../accounts/http-auth.js';
import { MessagesService, type MessageError, type MessageResult } from './messages.service.js';

const STATUS: Record<MessageError, number> = { INVALID_INPUT: 400, NOT_FOUND: 404, CLOSED: 409, LIMIT: 429, TOO_SOON: 429 };

/** The spectator's browser key travels in a header, never in the address (addresses end up in logs). */
const browserKey = (req: Request) => req.headers['x-cheer-key'];

function reply<T extends object>(res: Response, result: MessageResult<T>) {
  if (result.ok) {
    const { ok: _ok, ...rest } = result;
    return rest;
  }
  res.status(STATUS[result.error]);
  return { error: result.error, message: result.message };
}

/** FR-064 / FR-066 for spectators: no sign-in, the share link is the permission. */
@Controller('spectator/:token/messages')
export class SpectatorMessagesController {
  constructor(@Inject(MessagesService) private readonly messages: MessagesService) {}

  @Get()
  async view(@Param('token') token: string, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    return reply(res, await this.messages.viewForSpectator(token, browserKey(req), Date.now()));
  }

  @Post()
  async post(@Param('token') token: string, @Req() req: Request, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.messages.postFromSpectator(token, browserKey(req), body, Date.now()));
  }

  @Patch(':id')
  async edit(@Param('token') token: string, @Param('id') id: string, @Req() req: Request, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.messages.editFromSpectator(token, browserKey(req), id, body, Date.now()));
  }

  @Delete(':id')
  @HttpCode(200)
  async remove(@Param('token') token: string, @Param('id') id: string, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const result = await this.messages.deleteFromSpectator(token, browserKey(req), id, Date.now());
    return result.ok ? { ok: true } : reply(res, result);
  }
}

/** The Runner's side: review and hide before the race, fetch instant messages during the run. */
@Controller()
export class RunnerMessagesController {
  constructor(
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(MessagesService) private readonly messages: MessagesService,
  ) {}

  @Get('races/:id/messages')
  async forRace(@Req() req: Request, @Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.messages.listForRace(await requireAccountId(this.accounts, req), id));
  }

  @Get('sessions/:id/messages')
  async forSession(@Req() req: Request, @Param('id') id: string, @Query('after') after: unknown, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.messages.instantForSession(await requireAccountId(this.accounts, req), id, after));
  }

  @Patch('messages/:id')
  async hide(@Req() req: Request, @Param('id') id: string, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.messages.setHidden(await requireAccountId(this.accounts, req), id, body, Date.now()));
  }
}
