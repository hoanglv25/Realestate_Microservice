---
task: T2.9 listing — job nhả tin HELD mồ côi quá hạn
created: 2026-11-30
status: in_progress
phase: implementation/PHASE-2.md#T2.9 (task ngoài kế hoạch, A đồng ý — C28 2026-11-30)
branch: feature/T2.9-release-expired-holds (từ `develop` tại `7fb47ed`)
---

## Mô tả

Listing thêm `HoldReleaseJob`: mỗi 1 phút một câu `UPDATE` đưa tin `HELD` mồ côi (rental không có đơn) đã quá `held_until` hơn 5 phút về `AVAILABLE`. Không đổi hợp đồng nội bộ, rental, payment. Người làm: A cùng Claude.

## Thiết kế liên quan

`design/LISTING/RE.LISTING/` v2.3 (`API_Spec.md §2.3, §5, §6, §6.5, §7 mục 29–33`; `Component_Class_Design.md` bảng v2.3, test 48–54; `Processing_Flow.md §1, §5, §7`). Commit `09a3446`, `b85e595`. Tự soát thiết kế 2026-11-30: 0 CRITICAL, 0 MAJOR; 1 MINOR (thuật ngữ "giữ chỗ mồ côi") đã thêm vào `domain-glossary.md`.

## Đánh giá sơ bộ

- Loại: nghiệp vụ nền + migration (index) + phụ thuộc mới. Service chạm: **listing** (chỉ). Không đổi `contracts/`, sự kiện, mã lỗi.
- Phụ thuộc mới: `@nestjs/schedule` 6.1.3 (đã có trong lockfile qua rental) → cần A duyệt `pnpm add`.

## Definition of Done

- [x] Test 48–54 của `RE.LISTING/Component_Class_Design.md §3` pass (dán output)
- [x] Mọi test listing (`test`, `test:e2e`, `test:infra`) pass
- [x] `pnpm lint`, `pnpm format:check`, `pnpm build`, `pnpm contracts:check` không lỗi (phạm vi listing)
- [x] Compose: tin seed `HELD` quá hạn 10 phút → `AVAILABLE` trong ≤ 1 phút, log `warn`; tin còn hạn hoặc quá hạn < 5 phút không đổi
- [x] Walkthrough listing cập nhật

## Các bước thực hiện (tổng quan)

- [x] 1. Đọc context, đối chiếu thiết kế
- [x] 2. Quét tái sử dụng + kế hoạch chi tiết (chờ duyệt)
- [x] 3. Phụ thuộc `@nestjs/schedule` (A duyệt)
- [x] 4. Code + test theo TDD (playbook `tdd` bật, `warn`)
- [x] 5. Migration index + test hạ tầng (A chạy)
- [x] 6. Compose, `.env.example`; kiểm chứng
- [x] 7. Walkthrough, `code-review` 5 chiều, PR

## Tái sử dụng

> Quét 2026-11-30 · Nguồn: `services/listing/src`, `services/_template-nest/src`, `services/{rental,payment,identity,api-gateway}/src` (phát hiện trùng), `services/listing/package.json` · Cách tra: Grep regex + đọc file
> Từ khóa: `IntervalJob`, `setInterval(`, `SchedulerRegistry`, `ScheduleModule`, `@Interval`, `@Cron`, `*.job.ts`, `release`, `held_until` · Vùng mù: không

| Thành phần cần | Nhóm | Vị trí đã có / lý do |
|---|---|---|
| Khung chạy định kỳ (không chạy chồng, `0` tắt, lỗi chỉ log, dọn khi tắt) | MỞ RỘNG — **chép** sang listing (đề xuất) | Chỉ có `services/rental/src/rental/jobs/interval-job.ts#IntervalJob` (+ spec 82 dòng), không có trong `_template-nest`. Không import chéo được. Chép nguyên vào `services/listing/src/listing/jobs/interval-job.ts`; khung trùng ở 2 service → ứng viên đưa vào template (ADR-0014), ghi tech-debt #29. Phương án khác: đưa vào `_template-nest` ngay rồi chép sang listing (phải thêm `@nestjs/schedule` vào template, rental giữ bản riêng tới khi đồng bộ) — rộng hơn phạm vi C28 |
| `ScheduleModule.forRoot()` + provider config theo `ConfigService` | DÙNG LẠI mẫu | `services/rental/src/rental/rental.module.ts` (`HOLD_EXPIRY_CONFIG` useFactory) |
| Câu nhả chỗ | VIẾT MỚI | Chưa có câu nhả hàng loạt; khác `ListingHoldService` (theo `depositId`). Đặt trong `HoldReleaseJob.runOnce` |
| Biến môi trường | DÙNG LẠI mẫu | `services/listing/src/config/env.validation.ts` (`LISTING_IMAGE_*` dạng `Joi.number().integer().min().max().default()`) |
| Migration index | DÙNG LẠI mẫu | `1733500000000-listings-rooms.ts` |

## Kế hoạch chi tiết

Playbook bật: `tdd` (`warn`). Nơi chạy: `test`, `test:e2e`, lint, build trong bản sao Linux của Claude; `test:infra` và compose trên máy A.

**Bước 0 — phụ thuộc (A duyệt):** thêm `"@nestjs/schedule": "6.1.3"` vào `services/listing/package.json`; Claude tạo lại `pnpm-lock.yaml` bằng `pnpm install --lockfile-only` ở bản sao Linux (gói đã có trong lockfile qua rental) rồi chép về; A chạy `pnpm install` trên máy để liên kết `node_modules`.

| # | Hành vi | Test (tầng) | File code |
|---|---|---|---|
| 1 | Hai biến: mặc định 60000, 300; đệm < 60, chu kỳ âm/> 3600000 → lỗi (test 50) | `src/config/env.validation.spec.ts` (`test`) | `src/config/env.validation.ts` |
| 2 | `IntervalJob`: `0` không đăng ký; không chạy chồng; lỗi chỉ log (test 49) | **mới** `src/listing/jobs/interval-job.spec.ts` (chép từ rental) | **mới** `src/listing/jobs/interval-job.ts` (chép) |
| 3 | `HoldReleaseJob.runOnce`: một truy vấn, tham số đệm; trả `{ released, ids }`; log `warn` khi ≥ 1, im khi 0 (test 48) | **mới** `src/listing/jobs/hold-release.job.spec.ts` (`test`, DataSource giả) | **mới** `src/listing/jobs/hold-release.job.ts` |
| 4 | Nối module; test không tự chạy job | `test:e2e` toàn bộ (phải xanh) | `src/listing/listing.module.ts`; `test/setup-env.ts`, `test/setup-infra-env.ts` đặt `LISTING_HOLD_RELEASE_INTERVAL_MS=0` |
| 5 | Index `ix_listings_held_until`, `down` (test 54) | **mới** `test/listing-hold-release.infra-spec.ts` (`test:infra`, A chạy) | **mới** `src/database/migrations/1733700000000-listings-held-until-index.ts` |
| 6 | Nhả tin mồ côi quá đệm; giữ nguyên các ca khác; sau khi nhả: đổi trạng thái `AVAILABLE` cũ → `200`, `DEPOSITED` → `409`, giữ chỗ mới → `200`; 1 truy vấn mỗi lượt (test 51–54) | `test/listing-hold-release.infra-spec.ts` (`test:infra`, A chạy) | `hold-release.job.ts` |

**Cấu hình:** `.env.example` gốc và `services/listing/.env.example`, `infra/compose/docker-compose.yml` khối `listing` thêm hai biến.

**Số truy vấn:** job 1 mỗi lượt (ngưỡng không áp cho API; ghi để đối chiếu). Không đổi endpoint nào.

**Tài liệu:** `RE_Listing_Code_Walkthrough.md`; `tech-debt.md` #29 (khung `IntervalJob` trùng rental/listing → template).

## Blockers / Ghi chú

- `test:infra`, compose, `pnpm install` trên Windows, push, PR: A làm.

## Kết quả kiểm (2026-11-30)

- Máy A: `pnpm --filter @realestate/listing test:infra` → 12 suite, **172/172 PASS** (gồm `listing-hold-release` test 51–54; số truy vấn các route không đổi).
- Bản sao Linux: `test` 489 PASS / 6 fail môi trường (`env.bootstrap`, mốc 471/6); `test:e2e` 114/114; `tsc` 0; eslint 0; prettier sạch; `build` OK; `contracts:check` 4 spec OK.
- Compose (máy A): migration `1733700000000` chạy; tin `…001` `HELD` quá hạn 10 phút (UUID đơn ngẫu nhiên) → `AVAILABLE`, `held_until` trống sau ≤ 70 giây; tin `…002` quá hạn 2 phút vẫn `HELD`. Log `warn` (07:17:07Z, context `HoldReleaseJob`): "Nhả 1 tin HELD mồ côi quá held_until + 300 giây: c0000000-…-000000000001 (đơn cũ 0a92e9e2-…)". Lọc theo chữ có dấu thất bại do console PowerShell không ở UTF-8 (`[Console]::OutputEncoding = [Text.Encoding]::UTF8`), log vẫn đúng.

## Code review 5 chiều (2026-11-30)

- **Security:** không secret; SQL có tham số (`$1` khoảng đệm); log chỉ có id tin, id đơn (không dữ liệu cá nhân); không đổi API, quyền, gateway.
- **Performance:** 1 truy vấn mỗi phút (test 54), dùng partial index `ix_listings_held_until`; không có `LIMIT` — chấp nhận vì tin mồ côi rất hiếm, câu chạy một lần cho mọi tin.
- **Correctness:** khớp `RE.LISTING §2.3`; điều kiện lặp ở dòng đích để Postgres đánh giá lại sau khóa (test 53); đệm tối thiểu 60 giây ở validation; lịch tắt trong test; `make_interval(secs => $1)` nhận số (đã chạy trên Postgres thật).
- **Style:** `jobs/*.job.ts` theo `coding-convention.md`; `project-structure.md` đã cập nhật; biến môi trường khai đủ ở `env.validation.ts`, `.env.example` gốc + listing, compose.
- **Reuse:** có Reuse Report; `IntervalJob` chép nguyên (khác chú thích) → tech-debt #29. Không import chéo service.
- Kết luận: 0 CRITICAL, 0 MAJOR; 1 MINOR chấp nhận (không `LIMIT`).
