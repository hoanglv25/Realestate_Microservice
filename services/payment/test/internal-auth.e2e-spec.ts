import { Controller, Get } from '@nestjs/common';
import { InternalApi } from '../src/common/auth/internal-api.decorator';
import { Public } from '../src/common/auth/public.decorator';
import { createTestApp, TestApp } from './helpers/create-test-app';
import {
  internalAuth,
  OTHER_CALLER,
  OTHER_INTERNAL_TOKEN,
  TEST_CALLER,
  TEST_INTERNAL_TOKEN,
} from './helpers/internal-auth';

/**
 * Xác thực API nội bộ qua HTTP thật (RE.SERVICE_TEMPLATE/API_Spec.md §3a, ADR-0017).
 * `setup-env.ts` đặt `INTERNAL_CALLER_TOKENS` gồm TEST_CALLER và OTHER_CALLER.
 */
@InternalApi(TEST_CALLER)
@Controller('internal/test-auth')
class TestInternalController {
  @Get()
  read(): { ok: boolean } {
    return { ok: true };
  }

  @Get('both')
  @InternalApi(TEST_CALLER, OTHER_CALLER)
  both(): { ok: boolean } {
    return { ok: true };
  }
}

/** Sai cấu hình cố ý: route dưới /internal chỉ có @Public(). */
@Public()
@Controller('internal/test-missing')
class TestMissingDecoratorController {
  @Get()
  read(): { leaked: boolean } {
    return { leaked: true };
  }
}

const meta = { correlationId: expect.any(String), timestamp: expect.any(String) };

describe('API nội bộ: X-Internal-Token (ADR-0017)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp([TestInternalController, TestMissingDecoratorController]);
  });
  afterAll(async () => {
    await t.app.close();
  });

  it('không có header -> 401 INTERNAL_AUTH_INVALID đúng khung lỗi', async () => {
    const res = await t.http().get('/internal/test-auth');
    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      error: { code: 'INTERNAL_AUTH_INVALID', message: 'Thiếu hoặc sai token xác thực nội bộ' },
      meta,
    });
  });

  it('token sai -> 401 INTERNAL_AUTH_INVALID', async () => {
    const res = await t
      .http()
      .get('/internal/test-auth')
      .set(internalAuth('z'.repeat(43)));
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INTERNAL_AUTH_INVALID');
  });

  it('token của bên gọi khác -> 403 INTERNAL_CALLER_FORBIDDEN kèm caller', async () => {
    const res = await t.http().get('/internal/test-auth').set(internalAuth(OTHER_INTERNAL_TOKEN));
    expect(res.status).toBe(403);
    expect(res.body).toEqual({
      error: {
        code: 'INTERNAL_CALLER_FORBIDDEN',
        message: 'Service gọi không được phép dùng API nội bộ này',
        details: { caller: OTHER_CALLER },
      },
      meta,
    });
  });

  it('đúng token, đúng bên gọi -> 200 { data, meta }', async () => {
    const res = await t.http().get('/internal/test-auth').set(internalAuth());
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { ok: true }, meta });
  });

  it('route cho hai bên gọi: bên thứ hai vào được', async () => {
    const res = await t
      .http()
      .get('/internal/test-auth/both')
      .set(internalAuth(OTHER_INTERNAL_TOKEN));
    expect(res.status).toBe(200);
  });

  it('route /internal thiếu @InternalApi -> 403 kể cả có token đúng, log error', async () => {
    const res = await t.http().get('/internal/test-missing').set(internalAuth());
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('INTERNAL_CALLER_FORBIDDEN');
    expect(res.body.data).toBeUndefined();
    const line = t.logs.find((l) => l.includes('thiếu @InternalApi')) ?? '';
    expect(JSON.parse(line)).toMatchObject({ level: 'error' });
  });

  it('route công khai và /health không cần token', async () => {
    expect((await t.http().get('/health')).status).toBe(200);
  });

  it('token không xuất hiện trong log của request', () => {
    const all = t.logs.join('\n');
    expect(all).not.toContain(TEST_INTERNAL_TOKEN);
    expect(all).not.toContain(OTHER_INTERNAL_TOKEN);
  });
});
