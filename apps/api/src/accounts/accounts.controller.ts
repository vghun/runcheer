import {
  Body, Controller, Delete, Get, HttpCode, Inject, Patch, Post, Put, Req, Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AccountsService, signInClient } from './accounts.service.js';
import { bearerToken as bearer, requireAccountId } from './http-auth.js';
import type { AccountError, Result } from './types.js';

const STATUS: Record<AccountError, number> = {
  INVALID_INPUT: 400,
  NOT_GMAIL: 400,
  WEAK_PASSWORD: 400,
  PASSWORD_MISMATCH: 400,
  INVALID_AVATAR: 400,
  INVALID_CODE: 400,
  INVALID_CREDENTIALS: 401,
  NOT_SIGNED_IN: 401,
  NOT_VERIFIED: 403,
  LOCKED: 429,
  RATE_LIMITED: 429,
  MAIL_FAILED: 503,
};

type Json = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** Thin HTTP layer: all rules live in AccountsService. Runner sessions travel as `Authorization: Bearer <token>`. */
@Controller()
export class AccountsController {
  constructor(@Inject(AccountsService) private readonly accounts: AccountsService) {}

  /** Step 1: `{email, password, passwordConfirm}`. Answers "code sent" (202) whether or not the email is taken. */
  @Post('auth/register')
  @HttpCode(202)
  async register(@Body() body: Json, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const input = { email: str(body?.email), password: str(body?.password), passwordConfirm: str(body?.passwordConfirm), displayName: str(body?.displayName) };
    return this.reply(res, await this.accounts.register(input, Date.now(), req.ip));
  }

  /** Step 2: `{email, code}`. Activates the account and signs in. */
  @Post('auth/verify')
  @HttpCode(200)
  async verify(@Body() body: Json, @Res({ passthrough: true }) res: Response) {
    return this.reply(res, await this.accounts.verifyRegistration(str(body?.email), str(body?.code), Date.now(), signInClient(body?.client)));
  }

  /** `{email, purpose: REGISTER|RESET}`: a new code, which voids the previous one. */
  @Post('auth/resend')
  @HttpCode(202)
  async resend(@Body() body: Json, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const purpose = body?.purpose === 'RESET' ? 'RESET' : 'REGISTER';
    return this.reply(res, await this.accounts.resendCode(str(body?.email), purpose, Date.now(), req.ip));
  }

  @Post('auth/login')
  @HttpCode(200)
  async login(@Body() body: Json, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.reply(res, await this.accounts.login(str(body?.email), str(body?.password), Date.now(), req.ip, signInClient(body?.client)));
  }

  @Post('auth/logout')
  @HttpCode(204)
  async logout(@Req() req: Request) {
    const token = bearer(req);
    if (token) await this.accounts.logout(token);
  }

  /** `{email}`: a code if the email has an account. Same answer either way. */
  @Post('auth/forgot-password')
  @HttpCode(202)
  async forgot(@Body() body: Json, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.reply(res, await this.accounts.requestPasswordReset(str(body?.email), Date.now(), req.ip));
  }

  /** `{email, code, password, passwordConfirm}`. Ends every sign-in of the account. */
  @Post('auth/reset-password')
  @HttpCode(200)
  async reset(@Body() body: Json, @Res({ passthrough: true }) res: Response) {
    const input = { email: str(body?.email), code: str(body?.code), password: str(body?.password), passwordConfirm: str(body?.passwordConfirm) };
    return this.reply(res, await this.accounts.resetPassword(input, Date.now()));
  }

  @Get('me')
  async me(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.reply(res, await this.accounts.getProfile(await this.accountId(req)));
  }

  @Patch('me')
  async rename(@Req() req: Request, @Body() body: Json, @Res({ passthrough: true }) res: Response) {
    return this.reply(res, await this.accounts.updateDisplayName(await this.accountId(req), str(body?.displayName)));
  }

  /** Raw image bytes (`Content-Type: application/octet-stream`). The type is checked from the bytes, not the header. */
  @Put('me/avatar')
  async setAvatar(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const bytes = Buffer.isBuffer(req.body) ? new Uint8Array(req.body) : new Uint8Array();
    return this.reply(res, await this.accounts.setAvatar(await this.accountId(req), bytes, Date.now()));
  }

  @Get('me/avatar')
  async getAvatar(@Req() req: Request, @Res() res: Response) {
    const avatar = await this.accounts.getAvatar(await this.accountId(req));
    if (!avatar) return void res.status(404).json({ message: 'Chưa có ảnh đại diện.' });
    res.setHeader('Content-Type', avatar.contentType);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(Buffer.from(avatar.bytes));
  }

  @Delete('me/avatar')
  async removeAvatar(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.reply(res, await this.accounts.removeAvatar(await this.accountId(req)));
  }

  /** Cover photo of the home screen: raw image bytes, like the avatar. */
  @Put('me/cover')
  async setCover(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const bytes = Buffer.isBuffer(req.body) ? new Uint8Array(req.body) : new Uint8Array();
    return this.reply(res, await this.accounts.setCover(await this.accountId(req), bytes, Date.now()));
  }

  @Get('me/cover')
  async getCover(@Req() req: Request, @Res() res: Response) {
    const cover = await this.accounts.getCover(await this.accountId(req));
    if (!cover) return void res.status(404).json({ message: 'Chưa có ảnh bìa.' });
    res.setHeader('Content-Type', cover.contentType);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(Buffer.from(cover.bytes));
  }

  @Delete('me/cover')
  async removeCover(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.reply(res, await this.accounts.removeCover(await this.accountId(req)));
  }

  /** Body: `{ "password": "..." }`. Erases the account and the Runner's data. */
  @Delete('me')
  @HttpCode(204)
  async remove(@Req() req: Request, @Body() body: Json, @Res({ passthrough: true }) res: Response) {
    const result = await this.accounts.deleteAccount(await this.accountId(req), str(body?.password), Date.now());
    // 204 with no body on success; on failure the status is set by `reply` and the message is returned.
    if (!result.ok) return this.reply(res, result);
    return undefined;
  }

  private accountId(req: Request): Promise<string> {
    return requireAccountId(this.accounts, req);
  }

  private reply<T extends object>(res: Response, result: Result<T>): Json {
    if (result.ok) {
      const { ok: _ok, ...rest } = result;
      return rest;
    }
    res.status(STATUS[result.error]);
    return { error: result.error, message: result.message };
  }
}
