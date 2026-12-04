import { createHash } from 'node:crypto';

/** JSON "chuẩn hóa": khóa object được sắp xếp, nên cùng nội dung luôn ra cùng chuỗi dù thứ tự khóa khác. */
function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, canonicalize(v)]),
    );
  }
  return value;
}

/** Vân tay (sha256) của body request, dùng để phát hiện "cùng Idempotency-Key nhưng body khác". */
export function fingerprintBody(body: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(canonicalize(body ?? null)))
    .digest('hex');
}

/**
 * Vân tay (sha256) của **đường dẫn thật + body** (`RE.SERVICE_TEMPLATE` v2.4, C29). Khóa Redis của
 * `IdempotencyInterceptor` theo MẪU route (`/deposits/:id/...`), nên đường dẫn thật phải nằm trong vân tay:
 * dùng lại một `Idempotency-Key` cho tài nguyên khác → vân tay khác → `422 IDEMPOTENCY_KEY_REUSED`.
 */
export function fingerprintRequest(path: string, body: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(canonicalize({ path, body: body ?? null })))
    .digest('hex');
}
