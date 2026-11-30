// Chạy trước mỗi file test hạ tầng (pnpm test:infra), TRƯỚC khi AppModule được import.
// Cần hạ tầng đang chạy: ở thư mục gốc repo `pnpm infra:up`.
//
// Đọc mật khẩu từ .env GỐC repo (không hard-code). Test dùng identity_db nhưng trong schema riêng
// INFRA_TEST_SCHEMA (search_path), tạo mới đầu test và xóa ở cuối, không đụng bảng của identity.
import { INFRA_TEST_SCHEMA, readRootEnv } from './helpers/infra';
import { OTHER_CALLER, OTHER_INTERNAL_TOKEN, TEST_INTERNAL_TOKEN } from './helpers/internal-auth';

// Chỉ ĐỌC .env gốc, không nạp vào process.env (tránh biến lạ lọt vào service đang test)
const root = readRootEnv();
const need = (name: string): string => {
  const v = root[name];
  if (!v) throw new Error(`Thiếu ${name} trong .env gốc`);
  return encodeURIComponent(v);
};

const databaseUrl =
  `postgres://${need('IDENTITY_DB_USER')}:${need('IDENTITY_DB_PASSWORD')}` +
  `@localhost:${need('POSTGRES_PORT')}/${need('IDENTITY_DB_NAME')}` +
  `?options=${encodeURIComponent(`-c search_path=${INFRA_TEST_SCHEMA}`)}`;
// RabbitMQ: vhost RIÊNG cho test (C38, RABBITMQ_TEST_VHOST, mặc định realestate_test — rabbitmq-init tạo cùng topology),
// để relay trong test không đổ sự kiện giả vào queue của dev (tech-debt #30).
const rabbitUrl =
  `amqp://${need('RABBITMQ_USER')}:${need('RABBITMQ_PASSWORD')}` +
  `@localhost:${need('RABBITMQ_PORT')}/${encodeURIComponent(root.RABBITMQ_TEST_VHOST ?? 'realestate_test')}`;

Object.assign(process.env, {
  // API nội bộ (ADR-0017): test gọi /internal/* với vai payment (TEST_INTERNAL_TOKEN); OTHER_CALLER để thử 403.
  // Gọi ra service khác (client) cũng gửi TEST_INTERNAL_TOKEN; service giả trong test không kiểm.
  INTERNAL_AUTH_TOKEN: TEST_INTERNAL_TOKEN,
  INTERNAL_CALLER_TOKENS: `payment:${TEST_INTERNAL_TOKEN},${OTHER_CALLER}:${OTHER_INTERNAL_TOKEN}`,
  NODE_ENV: 'test',
  SERVICE_NAME: 'template-nest-test',
  LOG_LEVEL: 'info',
  LOG_PRETTY: 'false',
  SWAGGER_ENABLED: 'false',
  DATABASE_URL: databaseUrl,
  RABBITMQ_URL: rabbitUrl,
  // SMTP: không có máy chủ thật (C27). Test dùng startIdentityInfra bắt thư bằng transport giả
  // (helpers/mail-capture.ts); test tự dựng app mà có gửi thư thì lỗi kết nối chỉ thành log warn (gửi nền).
  SMTP_HOST: 'localhost',
  SMTP_PORT: '1025',
  MAIL_FROM: 'no-reply@realestate.local',
  // Khóa cố định CHỈ cho test (32 byte base64), không dùng ở môi trường thật
  BANK_ACCOUNT_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
});
// S3 do storage.infra-spec.ts tự bật khi .env gốc có cấu hình R2 (để test messaging không có thêm check 's3')
for (const name of [
  'REDIS_URL',
  'RABBITMQ_QUEUE',
  'S3_ENDPOINT',
  'S3_PUBLIC_ENDPOINT',
  'S3_ACCESS_KEY',
  'S3_SECRET_KEY',
  'S3_BUCKETS',
  'JWT_PUBLIC_KEY',
  'JWT_PUBLIC_KEY_PATH',
  'JWT_SECRET',
  'JWT_ISSUER',
]) {
  delete process.env[name];
}
