import { UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import type { AccountsService } from './accounts.service.js';

export function bearerToken(req: Request): string | undefined {
  const match = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? '');
  return match?.[1];
}

/** The signed-in Runner's account id, or a 401. Every Runner endpoint starts with this. */
export async function requireAccountId(accounts: AccountsService, req: Request): Promise<string> {
  const token = bearerToken(req);
  const auth = token ? await accounts.authenticate(token, Date.now()) : undefined;
  if (!auth?.ok) throw new UnauthorizedException('Bạn cần đăng nhập.');
  return auth.accountId;
}
