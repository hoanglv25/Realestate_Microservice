import { createHash } from 'node:crypto';

/** Header mang token của service gọi API nội bộ (ADR-0017). */
export const INTERNAL_TOKEN_HEADER = 'X-Internal-Token';

/** Token: base64url, tối thiểu 32 ký tự (`randomBytes(32).toString('base64url')` cho 43). */
export const INTERNAL_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,}$/;

/** Tên bên gọi: tên service, chữ thường (ví dụ `rental`). */
export const INTERNAL_CALLER_NAME_PATTERN = /^[a-z][a-z0-9-]*$/;

export interface InternalCaller {
  name: string;
  /** sha256 của token; token gốc không được giữ trong bộ nhớ của cấu hình. */
  digest: Buffer;
}

export interface InternalAuthConfig {
  callers: readonly InternalCaller[];
}

/** Token DI của cấu hình; `null` khi service không có `INTERNAL_CALLER_TOKENS` (route nội bộ trả 503). */
export const INTERNAL_AUTH_CONFIG = Symbol('INTERNAL_AUTH_CONFIG');

export const digestToken = (token: string): Buffer =>
  createHash('sha256').update(token, 'utf8').digest();

/**
 * Đọc `INTERNAL_CALLER_TOKENS` dạng `<tên>:<token>,<tên>:<token>` (RE.SERVICE_TEMPLATE/API_Spec.md §5).
 * Trống → `null`. Sai dạng, trùng tên, trùng token → ném `Error` nêu số mục và tên, KHÔNG chứa token.
 * Dùng chung cho Joi (`env.validation.ts`) và provider `INTERNAL_AUTH_CONFIG`.
 */
export function parseInternalCallerTokens(raw: string | undefined): InternalAuthConfig | null {
  const value = raw?.trim();
  if (!value) return null;

  const names = new Set<string>();
  const digests = new Set<string>();
  const callers: InternalCaller[] = [];
  value.split(',').forEach((entry, index) => {
    const item = entry.trim();
    const sep = item.indexOf(':');
    const name = sep === -1 ? '' : item.slice(0, sep).trim();
    const token = sep === -1 ? '' : item.slice(sep + 1).trim();
    const where = `INTERNAL_CALLER_TOKENS mục ${index + 1}`;

    if (!INTERNAL_CALLER_NAME_PATTERN.test(name)) {
      throw new Error(
        `${where}: cần dạng <tên>:<token>, tên chữ thường, số, gạch ngang (ví dụ rental)`,
      );
    }
    if (!INTERNAL_TOKEN_PATTERN.test(token)) {
      throw new Error(`${where} (${name}): token phải có ít nhất 32 ký tự A-Z a-z 0-9 _ -`);
    }
    if (names.has(name)) throw new Error(`${where}: trùng tên bên gọi ${name}`);
    const digest = digestToken(token);
    const hex = digest.toString('hex');
    if (digests.has(hex)) {
      throw new Error(`${where} (${name}): trùng token với bên gọi khác, mỗi bên một token`);
    }
    names.add(name);
    digests.add(hex);
    callers.push({ name, digest });
  });
  return { callers };
}
