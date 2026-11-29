/**
 * Token API nội bộ dùng trong test (ADR-0017). Không phải bí mật thật; chỉ đúng định dạng
 * (≥ 32 ký tự `[A-Za-z0-9_-]`). `setup-env.ts` đặt `INTERNAL_AUTH_TOKEN` = token của `TEST_CALLER`
 * và `INTERNAL_CALLER_TOKENS` gồm cả hai bên gọi.
 */
export const TEST_CALLER = 'example-caller';
export const TEST_INTERNAL_TOKEN = 'test-internal-token-example-caller-000000001';
export const OTHER_CALLER = 'other-caller';
export const OTHER_INTERNAL_TOKEN = 'test-internal-token-other-caller-0000000002';
export const TEST_CALLER_TOKENS = `${TEST_CALLER}:${TEST_INTERNAL_TOKEN},${OTHER_CALLER}:${OTHER_INTERNAL_TOKEN}`;

/** Header gửi kèm request tới `/internal/*` trong test. */
export const internalAuth = (token = TEST_INTERNAL_TOKEN): Record<string, string> => ({
  'X-Internal-Token': token,
});
