---
task: BUG-009 service tự chạy migration khi khởi động (DB_MIGRATIONS_RUN)
created: 2026-12-03
status: done
phase: ngoài kế hoạch — QA `qa/QA_REPORT.md` BUG-009; A chọn cách B 2026-12-03 (C52 `van-de-can-quyet-dinh.md`)
---

## Mô tả
Hiện mọi service để `migrationsRun: false`, migration phải chạy tay từ laptop cho 5 service. QA thấy DB dev thiếu bảng chat (migration notification 1738, 1739 chưa chạy) → chat 500 dù health xanh. A chọn cách B (2026-12-03): service tự chạy migration lúc khởi động, bật/tắt bằng biến `DB_MIGRATIONS_RUN`. Nhánh `fix/BUG-009-migrations-run` từ `develop` (`5e83e80`).

## Thiết kế liên quan
`design/SHARED/RE.SERVICE_TEMPLATE/` (§5 biến môi trường) → v2.5 + CHANGELOG. `implementation/PHASE-8.md` D8 (deploy Render + Neon: bỏ bước chạy migration tay). ADR-0013 (migration TypeORM), ADR-0014 (sửa template trước).

## Definition of Done
- [x] C52 ghi vào `van-de-can-quyet-dinh.md` (đã chốt B)
- [x] `RE.SERVICE_TEMPLATE` v2.5: thêm `DB_MIGRATIONS_RUN` ở API_Spec §5, CHANGELOG
- [x] Test viết trước (TDD) pass ở template và 6 service (dán output)
- [x] Kiểm thật: DB nháp trống, service khởi động với `DB_MIGRATIONS_RUN=true` → bảng migration có đủ; `false` → không chạy (dán output)
- [x] Stack compose `--profile dev --profile apps` 6 service `healthy` với `true`
- [x] `pnpm lint`, `pnpm format:check`, `pnpm build`, `pnpm contracts:check` không lỗi
- [x] Walkthrough template cập nhật; `RE_Docker_Local_Guide.md`, `PHASE-8.md` D8 sửa cho khớp

## Các bước thực hiện (tổng quan)
- [x] 1. Đọc context, đối chiếu thiết kế
- [x] 2. Kế hoạch chi tiết (A duyệt 2026-12-03 "ok")
- [x] 3. Sửa thiết kế template (v2.5) + C52
- [x] 4. TDD ở `_template-nest`, chép sang 6 service; compose, `.env.example`
- [x] 5. Chạy test, kiểm thật trên DB nháp và stack
- [x] 6. Walkthrough, `code-review` 5 chiều, commit (chưa push)

## Tái sử dụng
Không tạo thành phần dùng chung mới. MỞ RỘNG `src/database/database.module.ts` và `src/config/env.validation.ts` (phần kỹ thuật chung) → sửa `services/_template-nest` trước rồi chép sang service (ADR-0014). Tách `useFactory` hiện có thành hàm xuất `buildTypeOrmOptions(config)` cùng file để test được — không phải thành phần mới, là chính factory đang có.

## Kế hoạch chi tiết

**Hành vi**
- Biến mới `DB_MIGRATIONS_RUN` (Joi boolean, mặc định `false` → giữ hành vi cũ cho test, laptop chạy `nest start`).
- `true` → TypeORM `migrationsRun: true`: lúc khởi động chạy mọi migration chưa chạy trong `dist/database/migrations` (một transaction cho cả lô, `migrationsTransactionMode: 'all'` mặc định), xong mới mở cổng HTTP. Migration lỗi → transaction rollback, service không lên (retry 5 lần rồi thoát), log `error` có tên migration.
- Compose (`infra/compose/docker-compose.yml`) đặt `DB_MIGRATIONS_RUN: 'true'` cho identity, listing, rental, payment, notification. Gateway không có `DATABASE_URL` nên không đổi.
- Lệnh tay `pnpm --filter @realestate/<svc> migration:run` giữ nguyên (laptop, revert).

**File sửa** (template trước, rồi chép y nguyên sang `api-gateway`, `identity`, `listing`, `rental`, `payment`, `notification`)
1. `src/config/env.validation.ts` — `DB_MIGRATIONS_RUN: boolean` trong `EnvVars` + Joi `boolean().default(false)`.
2. `src/config/env.validation.spec.ts` — test: mặc định `false`; `'true'` → `true`; `'abc'` → lỗi.
3. `src/database/database.module.ts` — tách `buildTypeOrmOptions(config)`, `migrationsRun: config.get('DB_MIGRATIONS_RUN')`.
4. `src/database/database.module.spec.ts` (mới) — test: `false` → `migrationsRun: false`; `true` → `true`; các tùy chọn khác giữ nguyên (`synchronize: false`, đường dẫn migrations).
5. `.env.example` của template và 5 service có DB: thêm dòng `DB_MIGRATIONS_RUN=false` kèm chú thích.
6. `infra/compose/docker-compose.yml` — 5 service thêm `DB_MIGRATIONS_RUN: 'true'`; sửa comment dòng 221–222.

**Tài liệu**
7. `design/SHARED/RE.SERVICE_TEMPLATE/API_Spec.md §5` + header v2.5; `CHANGELOG.md` mục v2.5.
8. `implementation/van-de-can-quyet-dinh.md` C52 (đã chốt B); `PHASE-8.md` D8: Render đặt `DB_MIGRATIONS_RUN=true`, bỏ chạy tay từ laptop.
9. `guides/RE_Docker_Local_Guide.md` §3.1, §5, bảng lỗi dòng 172; `guides/RE_Template_Code_Walkthrough.md` mục database.
10. `services/_template-nest/README.md` nếu có mục migration.

**Playbook TDD (warn):** RED → GREEN cho từng test ở mục 2 và 4, chạy `pnpm --filter @realestate/<svc> test -- env.validation database.module`.

**Kiểm chứng thật**
- Postgres nháp riêng (container tạm, cổng riêng), chạy image `identity` với `DB_MIGRATIONS_RUN=true` → `select count(*) from migrations` = 6; chạy lại → không chạy thêm; `false` trên DB trống → 0 dòng.
- Stack dev: `up -d --build` với compose mới, 6 service `healthy`, log có `migrations` (DB dev đã đủ → "No migrations are pending").

**Số truy vấn:** không đụng endpoint.

**Hạn chế ghi lại:** nhiều bản sao cùng khởi động có thể cùng chạy migration (TypeORM không khóa giữa tiến trình). Compose và Render đều một bản sao mỗi service → chấp nhận; ghi vào CHANGELOG và walkthrough.

## Blockers / Ghi chú
- Thư mục chính có 2 thay đổi chưa commit của việc khác (`.env.example` gốc `RATE_LIMIT_IP=1000`, `van-de-can-quyet-dinh.md` C51). Không stage chúng; C52 commit bằng patch riêng chỉ chứa dòng của mình.

## Kết quả kiểm chứng (2026-12-03)

- TDD: RED (`TS2339 Property 'DB_MIGRATIONS_RUN' does not exist on type 'EnvVars'`) → GREEN template `env.validation` + `database.module`: 20/20.
- Toàn bộ test (`qa/logs-bug009-tests.txt`): template unit 162/162, e2e 130/130; api-gateway 299 + 146; identity 483 + 116; listing 522 + 116; rental 713 + 116; payment 346 + 116; notification 276 + 116 — tất cả PASS.
- Kiểm thật (image identity build mới, Postgres nháp trống, mạng `realestate-net`): `DB_MIGRATIONS_RUN=true` → `healthy`, `migrations` = 6, 9 bảng; khởi động lại → vẫn 6, `restarts=0`; `false` trên DB trống → 0 bảng. Container nháp đã xóa.
- Stack `--profile dev --profile apps` dựng lại: 6 service `healthy`, 5 service `DB_MIGRATIONS_RUN=true`, số migration giữ nguyên (6/9/3/5/4), đăng nhập 200.
- `pnpm build` xanh; `contracts:check` 4 spec OK; prettier + eslint sạch trên mọi file đã sửa. `pnpm lint`/`format:check` toàn repo báo lỗi chỉ ở file chưa track/ignored (`qa/`, `Claude outputs/`, `scripts/*-test-ui`, `.claude/logs`), không thuộc thay đổi này.

## Code review 5 chiều

| Chiều | Kết quả |
|---|---|
| Security | Không secret mới; migration chạy bằng user DB của chính service (như chạy tay), không cần superuser. OK |
| Performance | Khởi động thêm 1 truy vấn đọc `migrations` khi không có gì mới. OK |
| Correctness | Mặc định `false` giữ hành vi cũ; Joi nhận `'true'`/`'false'`, từ chối giá trị khác; transaction cả lô. Lỗi migration → `retryAttempts` 5 lần rồi service thoát, compose khởi động lại liên tục — có ghi ở guide. OK |
| Style | Prettier, comment tiếng Việt theo template. OK |
| Reuse | Không thành phần dùng chung mới; sửa template trước, `database.module.ts`/`.spec.ts` chép y nguyên sang 6 service (ADR-0014). OK |

Không CRITICAL/MAJOR.
