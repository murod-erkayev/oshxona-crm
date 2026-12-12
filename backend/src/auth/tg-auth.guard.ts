import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { roleAllows, ROLES_KEY, StaffRole } from './roles';
import { StaffService } from './staff.service';
import { explainInitData, superAdminIds, TgUser, validateInitData } from './telegram-auth';

const log = new Logger('Auth');

/**
 * Har bir so'rovda header: `Authorization: tma <initData>`
 * initData imzosi tekshiriladi, user rolga ega bo'lishi va roli endpoint'ga (@Roles) mos kelishi kerak.
 */
@Injectable()
export class TgAuthGuard implements CanActivate {
  constructor(private reflector: Reflector, private staff: StaffService) {}

  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();

    if (process.env.DEV_AUTH_BYPASS === 'true') {
      req.tgUser = { id: superAdminIds()[0] ?? 1, first_name: 'Dev', role: 'superadmin' };
      return true;
    }

    const header: string = req.headers['authorization'] ?? '';
    const [scheme, initData] = [header.slice(0, 4), header.slice(4)];
    if (scheme !== 'tma ' || !initData) {
      log.warn(`401: initData kelmadi (${req.method} ${req.url}, UA: ${String(req.headers['user-agent'] ?? '').slice(0, 60)})`);
      throw new UnauthorizedException('Telegram orqali oching');
    }

    const user = validateInitData(initData, process.env.BOT_TOKEN ?? '');
    if (!user) {
      log.warn(`401: ${explainInitData(initData, process.env.BOT_TOKEN ?? '')} (${req.method} ${req.url})`);
      throw new UnauthorizedException("initData noto'g'ri yoki eskirgan");
    }
    const role = this.staff.roleOf(user.id);
    if (!role) {
      log.warn(`403: ruxsat yo'q, ID ${user.id}`);
      throw new ForbiddenException(`Ruxsat yo'q. Sizning ID: ${user.id}`);
    }

    const allowed = this.reflector.getAllAndOverride<StaffRole[]>(ROLES_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (!roleAllows(role, allowed)) throw new ForbiddenException("Bu amal uchun sizga ruxsat yo'q");

    this.staff.touch(user);
    req.tgUser = { ...user, role };
    return true;
  }
}

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): TgUser => {
  return ctx.switchToHttp().getRequest().tgUser;
});
