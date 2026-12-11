import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AccountsService } from '../accounts/accounts.service.js';
import { requireAccountId } from '../accounts/http-auth.js';
import { RacesService, type RaceError } from './races.service.js';

const STATUS: Record<RaceError, number> = { INVALID_INPUT: 400, NOT_FOUND: 404, STARTED: 409, LIVE: 409, ALREADY_LIVE: 409 };

/** FR-063: the Runner plans a race (web or app); the phone downloads it and starts it on race day. */
@Controller('races')
export class RacesController {
  constructor(
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(RacesService) private readonly races: RacesService,
  ) {}

  @Get()
  async list(@Req() req: Request) {
    return { races: await this.races.list(await requireAccountId(this.accounts, req)) };
  }

  @Post()
  async create(@Req() req: Request, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return this.reply(res, await this.races.create(await requireAccountId(this.accounts, req), body, Date.now()));
  }

  @Get(':id')
  async get(@Req() req: Request, @Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    return this.reply(res, await this.races.get(await requireAccountId(this.accounts, req), id));
  }

  @Patch(':id')
  async update(@Req() req: Request, @Param('id') id: string, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return this.reply(res, await this.races.update(await requireAccountId(this.accounts, req), id, body, Date.now()));
  }

  @Delete(':id')
  @HttpCode(200)
  async remove(@Req() req: Request, @Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    const result = await this.races.delete(await requireAccountId(this.accounts, req), id, Date.now());
    if (result.ok) return { ok: true };
    res.status(STATUS[result.error]);
    return { error: result.error, message: result.message };
  }

  @Post(':id/start')
  @HttpCode(200)
  async start(@Req() req: Request, @Param('id') id: string, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return this.reply(res, await this.races.start(await requireAccountId(this.accounts, req), id, body, Date.now()));
  }

  private reply(res: Response, result: Awaited<ReturnType<RacesService['get']>>) {
    if (result.ok) return { race: result.race };
    res.status(STATUS[result.error]);
    return { error: result.error, message: result.message };
  }
}
