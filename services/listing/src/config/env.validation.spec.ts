import { validateEnv } from './env.validation';

describe('validateEnv', () => {
  it('thiếu SERVICE_NAME -> ném lỗi nói rõ biến nào thiếu', () => {
    expect(() => validateEnv({})).toThrow(/SERVICE_NAME: THIẾU \(bắt buộc\)/);
  });

  it('liệt kê TẤT CẢ biến sai một lượt, không dừng ở biến đầu tiên', () => {
    let message = '';
    try {
      validateEnv({ PORT: 'abc', LOG_LEVEL: 'ồn ào', REDIS_URL: 'http://sai', JWT_SECRET: 'ngan' });
    } catch (e) {
      message = (e as Error).message;
    }
    for (const name of ['SERVICE_NAME', 'PORT', 'LOG_LEVEL', 'REDIS_URL', 'JWT_SECRET']) {
      expect(message).toContain(name);
    }
  });

  it('áp mặc định đúng cho biến không bắt buộc', () => {
    expect(validateEnv({ SERVICE_NAME: 'identity' })).toMatchObject({
      NODE_ENV: 'development',
      PORT: 3000,
      LOG_LEVEL: 'info',
      LOG_PRETTY: false,
      HTTP_TIMEOUT_MS: 3000,
      HTTP_MAX_RETRIES: 2,
      SWAGGER_ENABLED: true,
      IDEMPOTENCY_TTL_SECONDS: 86400,
    });
  });

  it('biến tùy chọn để trống được coi như không đặt (module tương ứng tắt)', () => {
    const env = validateEnv({ SERVICE_NAME: 'x', DATABASE_URL: '', REDIS_URL: '   ' });
    expect(env.DATABASE_URL).toBeUndefined();
    expect(env.REDIS_URL).toBeUndefined();
  });

  describe('API nội bộ (ADR-0017)', () => {
    const TOKEN = 'k'.repeat(43);

    it('INTERNAL_AUTH_TOKEN, INTERNAL_CALLER_TOKENS tùy chọn; để trống coi như không đặt', () => {
      const env = validateEnv({
        SERVICE_NAME: 'x',
        INTERNAL_AUTH_TOKEN: '',
        INTERNAL_CALLER_TOKENS: ' ',
      });
      expect(env.INTERNAL_AUTH_TOKEN).toBeUndefined();
      expect(env.INTERNAL_CALLER_TOKENS).toBeUndefined();
    });

    it('nhận giá trị đúng dạng', () => {
      const env = validateEnv({
        SERVICE_NAME: 'x',
        INTERNAL_AUTH_TOKEN: TOKEN,
        INTERNAL_CALLER_TOKENS: `rental:${TOKEN}`,
      });
      expect(env.INTERNAL_AUTH_TOKEN).toBe(TOKEN);
      expect(env.INTERNAL_CALLER_TOKENS).toBe(`rental:${TOKEN}`);
    });

    it.each([
      ['INTERNAL_AUTH_TOKEN', 'ngan'],
      ['INTERNAL_AUTH_TOKEN', 'k'.repeat(40) + ' !'],
      ['INTERNAL_CALLER_TOKENS', 'rental'],
      ['INTERNAL_CALLER_TOKENS', `Rental:${'k'.repeat(43)}`],
      ['INTERNAL_CALLER_TOKENS', `a:${'k'.repeat(43)},b:${'k'.repeat(43)}`],
    ])('%s sai dạng -> lỗi nêu tên biến, không in token', (name, value) => {
      let message = '';
      try {
        validateEnv({ SERVICE_NAME: 'x', [name]: value });
      } catch (e) {
        message = (e as Error).message;
      }
      expect(message).toContain(name);
      expect(message).not.toContain('k'.repeat(32));
    });
  });

  it('chấp nhận URL hợp lệ và từ chối sai scheme', () => {
    const ok = validateEnv({
      SERVICE_NAME: 'x',
      DATABASE_URL: 'postgres://u:p@localhost:5433/db',
      REDIS_URL: 'redis://:pw@localhost:6379',
      RABBITMQ_URL: 'amqp://u:p@localhost:5672/%2F',
    });
    expect(ok.DATABASE_URL).toContain('postgres://');
    expect(() => validateEnv({ SERVICE_NAME: 'x', DATABASE_URL: 'mysql://u@h/db' })).toThrow(
      /DATABASE_URL/,
    );
  });

  it('RABBITMQ_URL bắt buộc đi kèm DATABASE_URL (outbox/inbox nằm trong DB)', () => {
    expect(() => validateEnv({ SERVICE_NAME: 'x', RABBITMQ_URL: 'amqp://u:p@h:5672/%2F' })).toThrow(
      /DATABASE_URL: THIẾU \(bắt buộc khi có RABBITMQ_URL\)/,
    );
    const env = validateEnv({
      SERVICE_NAME: 'x',
      RABBITMQ_URL: 'amqp://u:p@h:5672/%2F',
      DATABASE_URL: 'postgres://u:p@h:5433/db',
    });
    expect(env).toMatchObject({
      RABBITMQ_EXCHANGE: 'domain.events',
      RABBITMQ_PREFETCH: 10,
      RABBITMQ_MAX_RETRIES: 3,
      OUTBOX_POLL_INTERVAL_MS: 1000,
      OUTBOX_BATCH_SIZE: 50,
      OUTBOX_RELAY_ENABLED: true,
    });
    expect(env.RABBITMQ_QUEUE).toBeUndefined();
  });

  it('OUTBOX_RELAY_ENABLED mặc định true, đặt false để chỉ ghi outbox (C18)', () => {
    expect(validateEnv({ SERVICE_NAME: 'x' }).OUTBOX_RELAY_ENABLED).toBe(true);
    expect(validateEnv({ SERVICE_NAME: 'x', OUTBOX_RELAY_ENABLED: 'false' })).toMatchObject({
      OUTBOX_RELAY_ENABLED: false,
    });
    expect(() => validateEnv({ SERVICE_NAME: 'x', OUTBOX_RELAY_ENABLED: 'có' })).toThrow(
      /OUTBOX_RELAY_ENABLED/,
    );
  });

  it('S3_ENDPOINT bắt buộc kèm khóa; S3_BUCKETS tách thành mảng và kiểm tra tên', () => {
    expect(() => validateEnv({ SERVICE_NAME: 'x', S3_ENDPOINT: 'http://localhost:9000' })).toThrow(
      /S3_ACCESS_KEY: THIẾU \(bắt buộc khi có S3_ENDPOINT\)/,
    );
    const base = {
      SERVICE_NAME: 'x',
      S3_ENDPOINT: 'http://localhost:9000',
      S3_ACCESS_KEY: 'k',
      S3_SECRET_KEY: 's',
    };
    expect(validateEnv({ ...base, S3_BUCKETS: ' listing-images, bank-qr ' })).toMatchObject({
      S3_BUCKETS: ['listing-images', 'bank-qr'],
      S3_REGION: 'us-east-1',
      S3_FORCE_PATH_STYLE: true,
      S3_PRESIGN_TTL_SECONDS: 900,
    });
    expect(validateEnv(base).S3_BUCKETS).toEqual([]);
    expect(() => validateEnv({ ...base, S3_BUCKETS: 'Anh_Phong' })).toThrow(/'Anh_Phong'/);
  });

  it('DB_MIGRATIONS_RUN: mặc định false, nhận true, từ chối giá trị không phải boolean (v2.5)', () => {
    expect(validateEnv({ SERVICE_NAME: 'x' }).DB_MIGRATIONS_RUN).toBe(false);
    expect(validateEnv({ SERVICE_NAME: 'x', DB_MIGRATIONS_RUN: 'true' }).DB_MIGRATIONS_RUN).toBe(
      true,
    );
    expect(() => validateEnv({ SERVICE_NAME: 'x', DB_MIGRATIONS_RUN: 'co' })).toThrow(
      /DB_MIGRATIONS_RUN/,
    );
  });

  it('JWT_SECRET phải đủ dài (>= 16 ký tự)', () => {
    expect(() => validateEnv({ SERVICE_NAME: 'x', JWT_SECRET: 'ngan' })).toThrow(/JWT_SECRET/);
    expect(
      validateEnv({ SERVICE_NAME: 'x', JWT_SECRET: 'du-dai-muoi-sau-ky-tu' }).JWT_SECRET,
    ).toBeDefined();
  });

  describe('job nhả giữ chỗ mồ côi (RE.LISTING §5, v2.3, C28; test 50)', () => {
    it('mặc định: chu kỳ 60000 ms, đệm 300 giây', () => {
      expect(validateEnv({ SERVICE_NAME: 'listing' })).toMatchObject({
        LISTING_HOLD_RELEASE_INTERVAL_MS: 60000,
        LISTING_HOLD_RELEASE_GRACE_SECONDS: 300,
      });
    });

    it('chu kỳ 0 hợp lệ (tắt lịch); đệm đúng 60 giây hợp lệ', () => {
      expect(
        validateEnv({
          SERVICE_NAME: 'listing',
          LISTING_HOLD_RELEASE_INTERVAL_MS: '0',
          LISTING_HOLD_RELEASE_GRACE_SECONDS: '60',
        }),
      ).toMatchObject({
        LISTING_HOLD_RELEASE_INTERVAL_MS: 0,
        LISTING_HOLD_RELEASE_GRACE_SECONDS: 60,
      });
    });

    it.each([
      ['LISTING_HOLD_RELEASE_INTERVAL_MS', '-1'],
      ['LISTING_HOLD_RELEASE_INTERVAL_MS', '3600001'],
      ['LISTING_HOLD_RELEASE_GRACE_SECONDS', '59'],
      ['LISTING_HOLD_RELEASE_GRACE_SECONDS', '0'],
      ['LISTING_HOLD_RELEASE_GRACE_SECONDS', '86401'],
      ['LISTING_HOLD_RELEASE_GRACE_SECONDS', 'năm phút'],
    ])('%s=%s -> lỗi', (name, value) => {
      expect(() => validateEnv({ SERVICE_NAME: 'listing', [name]: value })).toThrow(
        new RegExp(name),
      );
    });
  });

  describe('biến ảnh tin đăng (RE.LISTING §5)', () => {
    it('mặc định: 5 MB, 10 ảnh, jpeg/png/webp', () => {
      expect(validateEnv({ SERVICE_NAME: 'listing' })).toMatchObject({
        LISTING_IMAGE_MAX_BYTES: 5242880,
        LISTING_IMAGE_MAX_COUNT: 10,
        LISTING_IMAGE_TYPES: ['image/jpeg', 'image/png', 'image/webp'],
      });
    });

    it('LISTING_IMAGE_TYPES tách theo dấu phẩy, bỏ khoảng trắng', () => {
      const env = validateEnv({
        SERVICE_NAME: 'listing',
        LISTING_IMAGE_TYPES: ' image/png , image/webp ',
      });
      expect(env.LISTING_IMAGE_TYPES).toEqual(['image/png', 'image/webp']);
    });

    it('loại file không phải image/* -> lỗi nói rõ biến và giá trị sai', () => {
      expect(() =>
        validateEnv({ SERVICE_NAME: 'listing', LISTING_IMAGE_TYPES: 'text/html' }),
      ).toThrow(/LISTING_IMAGE_TYPES.*'text\/html'/);
    });

    it.each([
      ['LISTING_IMAGE_MAX_BYTES', '0'],
      ['LISTING_IMAGE_MAX_COUNT', '0'],
      ['LISTING_IMAGE_MAX_COUNT', 'mười'],
    ])('%s=%s -> lỗi', (name, value) => {
      expect(() => validateEnv({ SERVICE_NAME: 'listing', [name]: value })).toThrow(
        new RegExp(name),
      );
    });
  });
});
