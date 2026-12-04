import Joi from 'joi';
import {
  INTERNAL_TOKEN_PATTERN,
  parseInternalCallerTokens,
} from '../common/auth/internal-auth.config';

/** Kiểu biến môi trường sau khi validate (đã áp mặc định). */
export interface EnvVars {
  NODE_ENV: 'development' | 'test' | 'production';
  PORT: number;
  SERVICE_NAME: string;
  SERVICE_VERSION?: string;
  LOG_LEVEL: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  LOG_PRETTY: boolean;
  HTTP_TIMEOUT_MS: number;
  HTTP_MAX_RETRIES: number;
  SWAGGER_ENABLED: boolean;
  IDEMPOTENCY_TTL_SECONDS: number;
  // Tùy chọn: có biến thì bật module tương ứng
  DATABASE_URL?: string;
  /** true: tự chạy migration còn thiếu lúc khởi động (RE.SERVICE_TEMPLATE v2.5, C52). */
  DB_MIGRATIONS_RUN: boolean;
  REDIS_URL?: string;
  RABBITMQ_URL?: string;
  // Messaging (chỉ dùng khi có RABBITMQ_URL)
  RABBITMQ_EXCHANGE: string;
  RABBITMQ_QUEUE?: string;
  RABBITMQ_PREFETCH: number;
  RABBITMQ_MAX_RETRIES: number;
  OUTBOX_POLL_INTERVAL_MS: number;
  OUTBOX_BATCH_SIZE: number;
  /** false: event vẫn được ghi vào outbox nhưng relay không tự gửi (dùng khi test). */
  OUTBOX_RELAY_ENABLED: boolean;
  // Object storage S3 (chỉ dùng khi có S3_ENDPOINT)
  S3_ENDPOINT?: string;
  S3_PUBLIC_ENDPOINT?: string;
  S3_REGION: string;
  S3_ACCESS_KEY?: string;
  S3_SECRET_KEY?: string;
  S3_FORCE_PATH_STYLE: boolean;
  S3_BUCKETS: string[];
  S3_PRESIGN_TTL_SECONDS: number;
  JWT_PUBLIC_KEY?: string;
  JWT_PUBLIC_KEY_PATH?: string;
  JWT_SECRET?: string;
  JWT_ISSUER?: string;
  /** Token gửi trong X-Internal-Token khi gọi service khác (ADR-0017). */
  INTERNAL_AUTH_TOKEN?: string;
  /** Bên được gọi API nội bộ của service này: `<tên>:<token>,...` (ADR-0017). */
  INTERNAL_CALLER_TOKENS?: string;
  /** URL nội bộ identity-service (kiểm tra chủ trọ đã khai báo SĐT khi đăng tin). */
  INTERNAL_IDENTITY_URL?: string;
  // listing-service: ảnh tin đăng (RE.LISTING/API_Spec.md §5)
  /** Kích thước ảnh tối đa (byte), kiểm bằng HeadObject. */
  LISTING_IMAGE_MAX_BYTES: number;
  /** Số ảnh tối đa mỗi tin. */
  LISTING_IMAGE_MAX_COUNT: number;
  /** Loại file ảnh được phép (Content-Type được ký vào presigned PUT). */
  LISTING_IMAGE_TYPES: string[];
  // listing-service: nhả giữ chỗ mồ côi (RE.LISTING/API_Spec.md §2.3, §5, v2.3, C28)
  /** Chu kỳ `HoldReleaseJob` (ms); `0` tắt lịch (test gọi `runOnce`). */
  LISTING_HOLD_RELEASE_INTERVAL_MS: number;
  /** Khoảng đệm sau `held_until` trước khi nhả tin `HELD` mồ côi (giây), tối thiểu 60. */
  LISTING_HOLD_RELEASE_GRACE_SECONDS: number;
}

const optionalString = Joi.string().trim().empty('');

export const envSchema = Joi.object<EnvVars>({
  // --- Tối thiểu ---
  NODE_ENV: Joi.string().valid('development', 'test', 'production').default('development'),
  PORT: Joi.number().port().default(3000),
  SERVICE_NAME: Joi.string().trim().min(1).required(),
  SERVICE_VERSION: optionalString,
  LOG_LEVEL: Joi.string()
    .valid('fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent')
    .default('info'),
  LOG_PRETTY: Joi.boolean().default(false),

  // --- HTTP client / Swagger / Idempotency ---
  HTTP_TIMEOUT_MS: Joi.number().integer().min(100).default(3000),
  HTTP_MAX_RETRIES: Joi.number().integer().min(0).max(5).default(2),
  SWAGGER_ENABLED: Joi.boolean().default(true),
  IDEMPOTENCY_TTL_SECONDS: Joi.number().integer().min(1).default(86400),

  // --- Tùy chọn ---
  DATABASE_URL: optionalString.uri({ scheme: ['postgres', 'postgresql'] }),
  DB_MIGRATIONS_RUN: Joi.boolean().default(false),
  REDIS_URL: optionalString.uri({ scheme: ['redis', 'rediss'] }),
  RABBITMQ_URL: optionalString.uri({ scheme: ['amqp', 'amqps'] }),
  JWT_PUBLIC_KEY: optionalString,
  JWT_PUBLIC_KEY_PATH: optionalString,
  JWT_SECRET: optionalString.min(16),
  JWT_ISSUER: optionalString,
  INTERNAL_IDENTITY_URL: optionalString.uri({ scheme: ['http', 'https'] }),

  // --- API nội bộ (ADR-0017). Service có route /internal hoặc gọi ra bắt buộc ở config/<miền>.env.ts ---
  INTERNAL_AUTH_TOKEN: optionalString
    .pattern(INTERNAL_TOKEN_PATTERN)
    .messages({ 'string.pattern.base': 'phải có ít nhất 32 ký tự A-Z a-z 0-9 _ -' }),
  INTERNAL_CALLER_TOKENS: optionalString.custom((value: string, helpers) => {
    try {
      parseInternalCallerTokens(value);
      return value;
    } catch (e) {
      // Thông báo của parser không chứa token
      return helpers.message({ custom: (e as Error).message });
    }
  }),

  // --- Messaging (RabbitMQ + outbox/inbox), chỉ có tác dụng khi có RABBITMQ_URL ---
  RABBITMQ_EXCHANGE: Joi.string().trim().min(1).default('domain.events'),
  // Queue service này đọc (khai báo trong infra/rabbitmq/definitions.json). Trống = chỉ publish.
  RABBITMQ_QUEUE: optionalString,
  RABBITMQ_PREFETCH: Joi.number().integer().min(1).max(500).default(10),
  RABBITMQ_MAX_RETRIES: Joi.number().integer().min(0).max(10).default(3),
  OUTBOX_POLL_INTERVAL_MS: Joi.number().integer().min(100).default(1000),
  OUTBOX_BATCH_SIZE: Joi.number().integer().min(1).max(500).default(50),
  OUTBOX_RELAY_ENABLED: Joi.boolean().default(true),

  // --- Object storage S3 (Cloudflare R2, xem decisions/0016), chỉ có tác dụng khi có S3_ENDPOINT ---
  S3_ENDPOINT: optionalString.uri({ scheme: ['http', 'https'] }),
  // Host ký vào presigned URL khi khác host service gọi (R2: để trống, dùng S3_ENDPOINT)
  S3_PUBLIC_ENDPOINT: optionalString.uri({ scheme: ['http', 'https'] }),
  S3_REGION: Joi.string().trim().min(1).default('us-east-1'),
  S3_ACCESS_KEY: optionalString,
  S3_SECRET_KEY: optionalString,
  S3_FORCE_PATH_STYLE: Joi.boolean().default(true),
  // Bucket CÓ SẴN service dùng, cách nhau dấu phẩy (ví dụ: listing-images); bucket đầu cho health check
  S3_BUCKETS: Joi.string()
    .trim()
    .empty('')
    .default([])
    .custom((value: string, helpers) => {
      const names = value
        .split(',')
        .map((b) => b.trim())
        .filter(Boolean);
      const bad = names.find((b) => !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(b));
      return bad
        ? helpers.message({ custom: `tên bucket '${bad}' không hợp lệ (chữ thường, số, . -)` })
        : names;
    }),
  S3_PRESIGN_TTL_SECONDS: Joi.number().integer().min(60).max(604800).default(900),

  // --- listing-service: nhả giữ chỗ mồ côi (RE.LISTING §2.3, v2.3, C28) ---
  LISTING_HOLD_RELEASE_INTERVAL_MS: Joi.number().integer().min(0).max(3600000).default(60000),
  // Tối thiểu 60 giây: đệm 0 sẽ giành chỗ của đơn có thật mà rental (HoldExpiryJob) chưa kịp xử lý
  LISTING_HOLD_RELEASE_GRACE_SECONDS: Joi.number().integer().min(60).max(86400).default(300),

  // --- listing-service: ảnh tin đăng ---
  LISTING_IMAGE_MAX_BYTES: Joi.number().integer().min(1).default(5242880),
  LISTING_IMAGE_MAX_COUNT: Joi.number().integer().min(1).default(10),
  LISTING_IMAGE_TYPES: Joi.string()
    .trim()
    .empty('')
    .default(['image/jpeg', 'image/png', 'image/webp'])
    .custom((value: string, helpers) => {
      const types = value
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      const bad = types.find((t) => !/^image\/[a-z0-9.+-]+$/.test(t));
      return bad
        ? helpers.message({ custom: `loại file '${bad}' không hợp lệ (chỉ image/*)` })
        : types;
    }),
})
  // Outbox và inbox nằm trong DB của service, nên bật RabbitMQ thì bắt buộc có DB.
  .with('RABBITMQ_URL', 'DATABASE_URL')
  .with('S3_ENDPOINT', ['S3_ACCESS_KEY', 'S3_SECRET_KEY']);

/** Gom lỗi Joi thành thông báo tiếng Việt, liệt kê rõ từng biến sai/thiếu. */
export function formatEnvErrors(error: Joi.ValidationError): string {
  const lines = error.details.map((d) => {
    const name = d.path.join('.');
    if (d.type === 'any.required') return `  - ${name}: THIẾU (bắt buộc)`;
    if (d.type === 'object.with') {
      const peer = String(d.context?.peer ?? '');
      return `  - ${peer}: THIẾU (bắt buộc khi có ${String(d.context?.main ?? '')})`;
    }
    return `  - ${name}: ${d.message.replace(/"[^"]+" /, '')}`;
  });
  return `Cấu hình môi trường không hợp lệ:\n${lines.join('\n')}`;
}

/** Dùng cho ConfigModule: ném lỗi khi sai, trả về giá trị đã áp mặc định khi đúng. */
export function validateEnv(raw: Record<string, unknown>): EnvVars {
  const { error, value } = envSchema.validate(raw, { abortEarly: false, allowUnknown: true });
  if (error) {
    throw new Error(formatEnvErrors(error));
  }
  return value as EnvVars;
}
