import { Controller, Get } from '@nestjs/common';
import { InternalApi } from '../src/common/auth/internal-api.decorator';
import type { TestApp } from './helpers/create-test-app';
import { internalAuth, TEST_CALLER } from './helpers/internal-auth';

@InternalApi(TEST_CALLER)
@Controller('internal/test-auth')
class TestInternalController {
  @Get()
  read(): { ok: boolean } {
    return { ok: true };
  }
}

/**
 * ConfigModule chốt env lúc import AppModule, nên bỏ INTERNAL_CALLER_TOKENS TRƯỚC khi import createTestApp
 * (import động, như http-client-defaults.e2e-spec.ts). ADR-0017: không cấu hình thì không mở toang.
 */
describe('API nội bộ khi service chưa cấu hình INTERNAL_CALLER_TOKENS', () => {
  let t: TestApp;
  let saved: string | undefined;

  beforeAll(async () => {
    saved = process.env.INTERNAL_CALLER_TOKENS;
    delete process.env.INTERNAL_CALLER_TOKENS;
    const { createTestApp } = await import('./helpers/create-test-app');
    t = await createTestApp([TestInternalController]);
  });
  afterAll(async () => {
    await t.app.close();
    process.env.INTERNAL_CALLER_TOKENS = saved;
  });

  it('503 INTERNAL_AUTH_NOT_CONFIGURED kể cả có token', async () => {
    const res = await t.http().get('/internal/test-auth').set(internalAuth());
    expect(res.status).toBe(503);
    expect(res.body.error).toEqual({
      code: 'INTERNAL_AUTH_NOT_CONFIGURED',
      message: 'Service chưa cấu hình xác thực API nội bộ',
    });
  });

  it('route công khai vẫn chạy', async () => {
    expect((await t.http().get('/health')).status).toBe(200);
  });
});
