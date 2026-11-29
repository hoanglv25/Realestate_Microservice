import { Controller, ExecutionContext, Get } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PinoLogger } from 'nestjs-pino';
import { AppException } from '../errors/app.exception';
import { InternalApi } from './internal-api.decorator';
import { parseInternalCallerTokens } from './internal-auth.config';
import { InternalRequest, InternalServiceGuard } from './internal-service.guard';
import { Public } from './public.decorator';

const RENTAL = 'r'.repeat(40);
const PAYMENT = 'p'.repeat(40);
const config = parseInternalCallerTokens(`rental:${RENTAL},payment:${PAYMENT}`);

@InternalApi('rental')
@Controller('internal/listings')
class RentalOnly {
  @Get()
  read(): void {}

  @Get('both')
  @InternalApi('rental', 'payment')
  both(): void {}
}

@Public()
@Controller('internal/forgot')
class MissingDecorator {
  @Get()
  read(): void {}
}

@Controller('listings')
class PublicApi {
  @Get()
  read(): void {}
}

function contextOf(
  cls: new () => object,
  method: string,
  req: Partial<InternalRequest>,
): ExecutionContext {
  const handler = (cls.prototype as Record<string, () => void>)[method];
  return {
    getType: () => 'http',
    getHandler: () => handler,
    getClass: () => cls,
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
}

function makeGuard(cfg = config) {
  const logger = { setContext: jest.fn(), error: jest.fn(), debug: jest.fn() };
  const guard = new InternalServiceGuard(new Reflector(), cfg, logger as unknown as PinoLogger);
  return { guard, logger };
}

function rejection(run: () => unknown): { status: number; code: string; details: unknown } {
  try {
    run();
  } catch (e) {
    expect(e).toBeInstanceOf(AppException);
    const err = e as AppException;
    return { status: err.getStatus(), code: err.code, details: err.details };
  }
  throw new Error('guard không từ chối');
}

const req = (url: string, token?: string | string[]): Partial<InternalRequest> => ({
  originalUrl: url,
  url,
  headers: token === undefined ? {} : { 'x-internal-token': token },
});

describe('InternalServiceGuard (RE.SERVICE_TEMPLATE/API_Spec.md §3a)', () => {
  it('dòng 1: route công khai không có @InternalApi -> cho qua, không đọc token', () => {
    const { guard } = makeGuard();
    expect(guard.canActivate(contextOf(PublicApi, 'read', req('/api/v1/listings')))).toBe(true);
  });

  it('dòng 1: route công khai vẫn cho qua khi service chưa cấu hình token', () => {
    const { guard } = makeGuard(null);
    expect(guard.canActivate(contextOf(PublicApi, 'read', req('/api/v1/listings')))).toBe(true);
  });

  it.each(['/internal/forgot', '/INTERNAL/forgot?x=1', '/internal'])(
    'dòng 2: %s thiếu @InternalApi -> 403 INTERNAL_CALLER_FORBIDDEN, log error (fail closed)',
    (url) => {
      const { guard, logger } = makeGuard();
      const r = rejection(() =>
        guard.canActivate(contextOf(MissingDecorator, 'read', req(url, RENTAL))),
      );
      expect(r).toMatchObject({ status: 403, code: 'INTERNAL_CALLER_FORBIDDEN' });
      expect(r.details).toBeUndefined();
      expect(logger.error).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(logger.error.mock.calls)).not.toContain(RENTAL);
    },
  );

  it('dòng 3: chưa cấu hình INTERNAL_CALLER_TOKENS -> 503 INTERNAL_AUTH_NOT_CONFIGURED', () => {
    const { guard } = makeGuard(null);
    const r = rejection(() =>
      guard.canActivate(contextOf(RentalOnly, 'read', req('/internal/listings', RENTAL))),
    );
    expect(r).toMatchObject({ status: 503, code: 'INTERNAL_AUTH_NOT_CONFIGURED' });
  });

  it.each([
    ['thiếu header', undefined],
    ['rỗng', ''],
    ['sai token', 'x'.repeat(40)],
    ['ngắn hơn token thật (độ dài khác không làm ném lỗi khác)', 'r'],
    ['dài hơn token thật', RENTAL + 'r'],
  ])('dòng 4: %s -> 401 INTERNAL_AUTH_INVALID', (_label, token) => {
    const { guard } = makeGuard();
    const r = rejection(() =>
      guard.canActivate(contextOf(RentalOnly, 'read', req('/internal/listings', token))),
    );
    expect(r).toMatchObject({ status: 401, code: 'INTERNAL_AUTH_INVALID' });
    expect(r.details).toBeUndefined();
  });

  it('dòng 5: token của payment trên route chỉ cho rental -> 403, details.caller', () => {
    const { guard } = makeGuard();
    const r = rejection(() =>
      guard.canActivate(contextOf(RentalOnly, 'read', req('/internal/listings', PAYMENT))),
    );
    expect(r).toEqual({
      status: 403,
      code: 'INTERNAL_CALLER_FORBIDDEN',
      details: { caller: 'payment' },
    });
  });

  it('dòng 6: đúng token, đúng bên gọi -> cho qua, gắn request.internalCaller', () => {
    const { guard } = makeGuard();
    const r = req('/internal/listings', RENTAL);
    expect(guard.canActivate(contextOf(RentalOnly, 'read', r))).toBe(true);
    expect(r.internalCaller).toBe('rental');
  });

  it('dòng 6: @InternalApi ở method ghi đè class; khớp mục cuối của danh sách', () => {
    const { guard } = makeGuard();
    const r = req('/internal/listings/both', PAYMENT);
    expect(guard.canActivate(contextOf(RentalOnly, 'both', r))).toBe(true);
    expect(r.internalCaller).toBe('payment');
  });

  it('header lặp (mảng) -> chỉ xét giá trị đầu', () => {
    const { guard } = makeGuard();
    const r = req('/internal/listings', [RENTAL, PAYMENT]);
    expect(guard.canActivate(contextOf(RentalOnly, 'read', r))).toBe(true);
    expect(r.internalCaller).toBe('rental');
  });

  it('message cố định, không lộ token hay danh sách bên được phép', () => {
    const { guard } = makeGuard();
    let message = '';
    try {
      guard.canActivate(contextOf(RentalOnly, 'read', req('/internal/listings', PAYMENT)));
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toBe('Service gọi không được phép dùng API nội bộ này');
    expect(message).not.toContain('rental');
  });
});

describe('@InternalApi', () => {
  it('không có bên gọi nào -> lỗi lúc khai báo', () => {
    expect(() => InternalApi()).toThrow(/ít nhất một bên gọi/);
  });
});
