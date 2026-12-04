import { ConfigService } from '@nestjs/config';
import { join } from 'node:path';
import { EnvVars } from '../config/env.validation';
import { buildTypeOrmOptions } from './database.module';

function config(env: Partial<EnvVars>): ConfigService<EnvVars, true> {
  return { get: (key: keyof EnvVars) => env[key] } as unknown as ConfigService<EnvVars, true>;
}

describe('buildTypeOrmOptions (v2.5)', () => {
  const url = 'postgres://u:p@localhost:5433/db';

  it('DB_MIGRATIONS_RUN=false → không tự chạy migration', () => {
    expect(
      buildTypeOrmOptions(config({ DATABASE_URL: url, DB_MIGRATIONS_RUN: false })),
    ).toMatchObject({
      url,
      migrationsRun: false,
    });
  });

  it('DB_MIGRATIONS_RUN=true → tự chạy migration lúc khởi động', () => {
    expect(
      buildTypeOrmOptions(config({ DATABASE_URL: url, DB_MIGRATIONS_RUN: true })).migrationsRun,
    ).toBe(true);
  });

  it('giữ synchronize=false và đường dẫn migrations', () => {
    const o = buildTypeOrmOptions(config({ DATABASE_URL: url, DB_MIGRATIONS_RUN: true }));
    expect(o.synchronize).toBe(false);
    expect(o.migrations).toEqual([join(__dirname, 'migrations', '*.{ts,js}')]);
  });
});
