import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PinoLogger } from 'nestjs-pino';
import { timingSafeEqual } from 'node:crypto';
import { AppException } from '../errors/app.exception';
import { ErrorCode } from '../errors/error-codes';
import { INTERNAL_CALLERS_KEY } from './internal-api.decorator';
import { digestToken, INTERNAL_AUTH_CONFIG, InternalAuthConfig } from './internal-auth.config';

/** Request sau khi qua guard: biết service nào đang gọi. */
export interface InternalRequest {
  originalUrl?: string;
  url?: string;
  headers: Record<string, string | string[] | undefined>;
  internalCaller?: string;
}

/** `/internal` và mọi đường dẫn dưới nó, không phân biệt hoa thường (như InternalBlockMiddleware của gateway). */
const INTERNAL_PATH = /^\/internal(?:[/?#]|$)/i;

const invalid = () =>
  new AppException(ErrorCode.INTERNAL_AUTH_INVALID, 'Thiếu hoặc sai token xác thực nội bộ', 401);
const forbidden = (caller?: string) =>
  new AppException(
    ErrorCode.INTERNAL_CALLER_FORBIDDEN,
    'Service gọi không được phép dùng API nội bộ này',
    403,
    caller === undefined ? undefined : { caller },
  );
const notConfigured = () =>
  new AppException(
    ErrorCode.INTERNAL_AUTH_NOT_CONFIGURED,
    'Service chưa cấu hình xác thực API nội bộ',
    503,
  );

/**
 * Guard toàn cục, chạy TRƯỚC JwtAuthGuard: xác thực service gọi `/internal/*` (ADR-0017,
 * `RE.SERVICE_TEMPLATE/API_Spec.md §3a`).
 *
 * 1. Route không có `@InternalApi` và không nằm dưới `/internal` → cho qua.
 * 2. Nằm dưới `/internal` mà thiếu `@InternalApi` → 403 + log error (sai cấu hình, không bao giờ để hở).
 * 3. Không có `INTERNAL_CALLER_TOKENS` → 503.
 * 4. Thiếu header hoặc không khớp token nào → 401 (một mã, không nói lý do).
 * 5. Khớp nhưng tên không có trong `@InternalApi` → 403 `{ caller }`.
 * 6. Đạt → `request.internalCaller`.
 *
 * So token: sha256 hai bên (cùng độ dài) rồi `timingSafeEqual`, duyệt HẾT danh sách, không dừng sớm.
 */
@Injectable()
export class InternalServiceGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(INTERNAL_AUTH_CONFIG) private readonly config: InternalAuthConfig | null,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(InternalServiceGuard.name);
  }

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const allowed = this.reflector.getAllAndOverride<string[] | undefined>(INTERNAL_CALLERS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const request = context.switchToHttp().getRequest<InternalRequest>();
    const url = request.originalUrl ?? request.url ?? '';

    if (!allowed) {
      if (!INTERNAL_PATH.test(url)) return true;
      // Log đường dẫn (không query, không header) để người viết route biết sửa chỗ nào
      this.logger.error(
        { path: url.split(/[?#]/)[0] },
        'Route nội bộ thiếu @InternalApi: từ chối mọi request (sửa controller)',
      );
      throw forbidden();
    }

    if (!this.config) throw notConfigured();
    const caller = this.identify(request.headers['x-internal-token']);
    if (caller === undefined) throw invalid();
    if (!allowed.includes(caller)) throw forbidden(caller);

    request.internalCaller = caller;
    this.logger.debug({ caller }, 'Xác thực API nội bộ thành công');
    return true;
  }

  /** Tên bên gọi có token khớp, hoặc undefined. */
  private identify(header: string | string[] | undefined): string | undefined {
    const value = Array.isArray(header) ? header[0] : header;
    if (typeof value !== 'string' || value.length === 0) return undefined;
    const digest = digestToken(value);
    let found: string | undefined;
    for (const caller of this.config?.callers ?? []) {
      if (timingSafeEqual(caller.digest, digest) && found === undefined) found = caller.name;
    }
    return found;
  }
}
