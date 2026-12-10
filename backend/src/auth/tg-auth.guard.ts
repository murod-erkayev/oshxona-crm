import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { isAllowed, TgUser, validateInitData } from './telegram-auth';

/**
 * Har bir so'rovda header: `Authorization: tma <initData>`
 * initData imzosi tekshiriladi va user ALLOWED_TG_IDS ichida bo'lishi kerak.
 */
@Injectable()
export class TgAuthGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();

    if (process.env.DEV_AUTH_BYPASS === 'true') {
      req.tgUser = { id: Number(process.env.ALLOWED_TG_IDS?.split(',')[0] || 1), first_name: 'Dev' };
      return true;
    }

    const header: string = req.headers['authorization'] ?? '';
    const [scheme, initData] = [header.slice(0, 4), header.slice(4)];
    if (scheme !== 'tma ' || !initData) throw new UnauthorizedException('Telegram orqali oching');

    const user = validateInitData(initData, process.env.BOT_TOKEN ?? '');
    if (!user) throw new UnauthorizedException("initData noto'g'ri yoki eskirgan");
    if (!isAllowed(user.id)) throw new ForbiddenException(`Ruxsat yo'q. Sizning ID: ${user.id}`);

    req.tgUser = user;
    return true;
  }
}

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): TgUser => {
  return ctx.switchToHttp().getRequest().tgUser;
});
