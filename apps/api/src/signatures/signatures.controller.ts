import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Put, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AccountsService } from '../accounts/accounts.service.js';
import { requireAccountId } from '../accounts/http-auth.js';
import { SignaturesService, type SignatureError, type SignatureResult } from './signatures.service.js';

const STATUS: Record<SignatureError, number> = { INVALID_INPUT: 400, NOT_FOUND: 404, CLOSED: 409, LIMIT: 429, TOO_SOON: 429 };

/** The supporter's browser key travels in a header, never in the address (addresses end up in logs). */
const browserKey = (req: Request) => req.headers['x-cheer-key'];

function reply<T extends object>(res: Response, result: SignatureResult<T>) {
  if (result.ok) {
    const { ok: _ok, ...rest } = result;
    return rest;
  }
  res.status(STATUS[result.error]);
  return { error: result.error, message: result.message };
}

/** Supporters sign the award by hand in the cheer link: no sign-in, the link is the permission. */
@Controller('spectator/:token/signature')
export class SpectatorSignatureController {
  constructor(@Inject(SignaturesService) private readonly signatures: SignaturesService) {}

  @Get()
  async view(@Param('token') token: string, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    return reply(res, await this.signatures.viewForSpectator(token, browserKey(req), Date.now()));
  }

  @Put()
  async sign(@Param('token') token: string, @Req() req: Request, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.signatures.signFromSpectator(token, browserKey(req), body, Date.now()));
  }

  @Delete()
  @HttpCode(200)
  async remove(@Param('token') token: string, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const result = await this.signatures.deleteFromSpectator(token, browserKey(req), Date.now());
    return result.ok ? { ok: true } : reply(res, result);
  }
}

/** The Runner hides signatures and orders them on the award. */
@Controller()
export class RunnerSignaturesController {
  constructor(
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(SignaturesService) private readonly signatures: SignaturesService,
  ) {}

  @Get('races/:id/signatures')
  async forRace(@Req() req: Request, @Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.signatures.listForRace(await requireAccountId(this.accounts, req), id));
  }

  @Put('races/:id/signatures/order')
  async reorder(@Req() req: Request, @Param('id') id: string, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.signatures.reorder(await requireAccountId(this.accounts, req), id, body));
  }

  @Patch('signatures/:id')
  async hide(@Req() req: Request, @Param('id') id: string, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.signatures.setHidden(await requireAccountId(this.accounts, req), id, body, Date.now()));
  }
}
