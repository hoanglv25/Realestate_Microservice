import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { DataSource } from 'typeorm';
import { parseLoadTenants, seedUsers, SeedUsersError } from '../identity/seed/seed-users';

/**
 * `pnpm seed:users`: nạp 3 chủ trọ và 5 người thuê cho môi trường dev (T2.4). Id cố định, xem
 * `src/identity/seed/seed-users.data.ts` và `guides/RE_Docker_Local_Guide.md §5`. Mật khẩu đọc từ biến môi
 * trường lúc chạy, KHÔNG ghi vào file .env:
 *
 *   SEED_USER_PASSWORD='mat-khau-dai-12+' pnpm seed:users
 *   (PowerShell: $env:SEED_USER_PASSWORD='...'; pnpm seed:users)
 *
 * Thêm người thuê cho đo tải k6 (T6.1, C41): `SEED_LOAD_TENANTS=50` → `k6-tenant-001…050@seed.realestate.local`
 * (0…200, mặc định 0), cùng mật khẩu.
 *
 * DATABASE_URL lấy từ môi trường hoặc file .env. Chạy lại an toàn (xem seedUsers). Event
 * identity.registered được gửi đi khi service identity chạy.
 *
 * Đây là script độc lập, KHÔNG khởi động NestJS nên không cần RabbitMQ/Redis.
 */
async function main(): Promise<void> {
  if (existsSync('.env')) process.loadEnvFile('.env'); // không ghi đè biến đã có sẵn

  const { SEED_USER_PASSWORD, DATABASE_URL } = process.env;
  const missing = [
    ['SEED_USER_PASSWORD', SEED_USER_PASSWORD],
    ['DATABASE_URL', DATABASE_URL],
  ]
    .filter(([, value]) => !value)
    .map(([name]) => name);
  if (missing.length > 0) {
    throw new SeedUsersError(`Thiếu biến môi trường: ${missing.join(', ')}`);
  }

  const loadTenants = parseLoadTenants(process.env.SEED_LOAD_TENANTS);

  const dataSource = new DataSource({ type: 'postgres', url: DATABASE_URL });
  await dataSource.initialize();
  try {
    const result = await seedUsers(dataSource, {
      password: SEED_USER_PASSWORD as string,
      loadTenants,
    });
    console.log(
      `Seed người dùng xong: tạo mới ${result.created}, đã có sẵn ${result.existing} (tổng ${8 + loadTenants}: 3 chủ trọ, 5 người thuê, ${loadTenants} người thuê tải)`,
    );
  } finally {
    await dataSource.destroy();
  }
}

main().catch((err: unknown) => {
  if (err instanceof SeedUsersError) {
    console.error(`Không nạp được người dùng seed: ${err.message}`);
  } else {
    console.error('Seed người dùng thất bại:', err instanceof Error ? err.message : err);
  }
  process.exit(1);
});
