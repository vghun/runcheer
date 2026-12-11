import {
  Body, Controller, Delete, Get, HttpCode, Inject, Patch, Post, Put, Req, Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AccountsService } from './accounts.service.js';
import { bearerToken as bearer, requireAccountId } from './http-auth.js';
import type { AccountError, Result } from './types.js';

const STATUS: Record<AccountError, number> = {
  INVALID_INPUT: 400,
  WEAK_PASSWORD: 400,
  INVALID_AVATAR: 400,
  INVALID_RESET_TOKEN: 400,
  INVALID_CREDENTIALS: 401,
  NOT_SIGNED_IN: 401,
  NOT_INVITED: 403,
  LOCKED: 429,
};

type Json = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** Thin HTTP layer: all rules live in AccountsService. Runner sessions travel as `Authorization: Bearer <token>`. */
@Controller()
export class AccountsController {
  constructor(@Inject(AccountsService) private readonly accounts: AccountsService) {}

  @Post('auth/register')
  async register(@Body() body: Json, @Res({ passthrough: true }) res: Response) {
    return this.reply(res, await this.accounts.register({ email: str(body?.email), password: str(body?.password), displayName: str(body?.displayName) }, Date.now()));
  }

  @Post('auth/login')
  @HttpCode(200)
  async login(@Body() body: Json, @Res({ passthrough: true }) res: Response) {
    return this.reply(res, await this.accounts.login(str(body?.email), str(body?.password), Date.now()));
  }

  @Post('auth/logout')
  @HttpCode(204)
  async logout(@Req() req: Request) {
    const token = bearer(req);
    if (token) await this.accounts.logout(token);
  }

  /** Same answer whether or not the email has an account. */
  @Post('auth/forgot-password')
  @HttpCode(202)
  async forgot(@Body() body: Json) {
    await this.accounts.requestPasswordReset(str(body?.email), Date.now());
    return { message: 'Nếu email có tài khoản, liên kết đặt lại mật khẩu đã được gửi.' };
  }

  @Post('auth/reset-password')
  @HttpCode(200)
  async reset(@Body() body: Json, @Res({ passthrough: true }) res: Response) {
    return this.reply(res, await this.accounts.resetPassword(str(body?.token), str(body?.password), Date.now()));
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
