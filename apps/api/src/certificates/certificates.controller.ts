import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AccountsService } from '../accounts/accounts.service.js';
import { requireAccountId } from '../accounts/http-auth.js';
import { WEB_BASE_URL } from '../share-links/share-links.controller.js';
import { CertificatesService, type CertificatesResult } from './certificates.service.js';

const certificateUrl = (base: string, token: string) => `${base.replace(/\/+$/, '')}/c/${token}`;

const STATUS = { INVALID_INPUT: 400, NOT_FOUND: 404, LIMIT: 409 } as const;

function fail(res: Response, r: Extract<CertificatesResult<object>, { ok: false }>) {
  res.status(STATUS[r.error]);
  return { error: r.error, message: r.message };
}

/** Runner side: issue, list, revoke, renew and delete certificates. The link text is returned only on create/renew. */
@Controller()
export class CertificatesController {
  constructor(
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(CertificatesService) private readonly certificates: CertificatesService,
    @Inject(WEB_BASE_URL) private readonly webBaseUrl: string,
  ) {}

  @Post('sessions/:id/certificates')
  async create(@Req() req: Request, @Param('id') id: string, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const r = await this.certificates.create(await requireAccountId(this.accounts, req), id, body, Date.now());
    if (!r.ok) return fail(res, r);
    return { certificate: r.certificate, url: certificateUrl(this.webBaseUrl, r.token) };
  }

  @Get('certificates')
  async list(@Req() req: Request) {
    return { certificates: await this.certificates.list(await requireAccountId(this.accounts, req)) };
  }

  @Post('certificates/:id/revoke')
  @HttpCode(200)
  async revoke(@Req() req: Request, @Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    const r = await this.certificates.revoke(await requireAccountId(this.accounts, req), id, Date.now());
    return r.ok ? { certificate: r.certificate } : fail(res, r);
  }

  @Post('certificates/:id/regenerate')
  @HttpCode(200)
  async regenerate(@Req() req: Request, @Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    const r = await this.certificates.regenerate(await requireAccountId(this.accounts, req), id);
    return r.ok ? { certificate: r.certificate, url: certificateUrl(this.webBaseUrl, r.token) } : fail(res, r);
  }

  @Delete('certificates/:id')
  @HttpCode(200)
  async remove(@Req() req: Request, @Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    const r = await this.certificates.remove(await requireAccountId(this.accounts, req), id);
    return r.ok ? { ok: true } : fail(res, r);
  }

  /** Public, no sign-in: what the certificate page needs. */
  @Get('certificate/:token')
  async open(@Param('token') token: string, @Res({ passthrough: true }) res: Response) {
    const r = await this.certificates.publicView(token);
    return r.ok ? { certificate: r.certificate } : fail(res, r);
  }
}
