---
task: T1.7 Tiền cọc tự tính bằng 10% giá thuê
created: 2026-11-30
status: in_progress
phase: implementation/PHASE-1.md#T1.7 (task ngoài kế hoạch, A đồng ý — C33 2026-11-29, bổ sung 2026-11-30)
branch: feature/T1.7-deposit-ten-percent (từ `develop` tại `35586e4`)
---

## Mô tả

Tin `RENT`: listing tự tính `depositAmountVnd = round(priceVnd / 10 000) × 1 000` khi tạo tin và khi sửa `priceVnd`; chủ trọ không nhập (gửi → `400`). Giá thuê tin `RENT` ≥ 500.000 đ. Tin `SALE` không đổi. Migration tính lại mọi tin `RENT`, thêm CHECK giá tối thiểu. Người làm: A cùng Claude.

## Thiết kế liên quan

`design/LISTING/RE.LISTING/` v2.2 (`API_Spec.md §1.1, §1.2 mục 2b, §1.4, §6, §6.4, §7 mục 22–28`; `Component_Class_Design.md` bảng v2.2, test 40–47; `Processing_Flow.md §5`). Đã qua `architect-reviewer` 2026-11-30 (0 CRITICAL, 0 MAJOR; 5 MINOR đã sửa ở `1c5493d`).

## Đánh giá sơ bộ

- Loại: nghiệp vụ + migration + seed + test. Service chạm: **listing** (chỉ). Không đổi `contracts/`, API nội bộ, sự kiện, mã lỗi. Không chạm phần người khác.
- Có migration (`1733600000000`). Phụ thuộc T2.2, T2.4, T2.7 đã merge.

## Definition of Done

- [x] Test 40–47 của `RE.LISTING/Component_Class_Design.md §3` pass (dán output)
- [x] Mọi test listing (`test`, `test:e2e`, `test:infra`) và `rental test` pass
- [ ] DB dev và seed có cọc = 10% giá thuê
- [x] `pnpm lint`, `pnpm format:check`, `pnpm build`, `pnpm contracts:check` không lỗi (phạm vi listing)
- [ ] Lệnh "Kiểm chứng" của T1.7 chạy đúng (compose: tạo tin 3.500.000 → cọc 350.000; gửi cọc → `400`)
- [ ] Walkthrough listing cập nhật (gồm ghi chú payOS thật ≥ 50.000 đ); báo nhóm giao diện bỏ ô tiền cọc

## Các bước thực hiện (tổng quan)

- [x] 1. Đọc context, đối chiếu thiết kế
- [x] 2. Quét tái sử dụng + kế hoạch chi tiết (chờ duyệt)
- [x] 3. Code + test theo TDD (playbook `tdd` bật, `warn`)
- [x] 4. Migration + seed + test hạ tầng
- [x] 5. Chạy test và lệnh kiểm chứng, xác nhận PASS (trừ compose: A chạy sau merge hoặc trước PR)
- [x] 6. Walkthrough, `code-review` 5 chiều, chuẩn bị PR

## Tái sử dụng

> Quét 2026-11-30 · Nguồn: `services/listing/src`, `services/_template-nest/src`, `services/{payment,rental,identity,api-gateway}/src` (chỉ phát hiện trùng), `package.json` · Cách tra: Grep regex + đọc file ứng viên
> Từ khóa: `deposit`, `depositOf`, `calculate`, `compute`, `Math.round`, `Math.floor`, `percent`, `PERCENT`, `_RATE`, `MIN_`, `MAX_`, `VND`, `ValidatorConstraint`, `ValidateIf`, `registerDecorator`, `*.rules.ts` · Vùng mù: không

| Thành phần cần | Nhóm | Vị trí đã có / lý do viết mới |
|---|---|---|
| Hàm tính cọc `depositOf(priceVnd)` | VIẾT MỚI | Không có hàm tính cọc ở listing/template. Gần nhất: `services/payment/src/payment/domain/refund-amount.ts#REFUND_PERCENT, refundAmount` (hằng + hàm thuần) — khác service, không import chéo, là luật nghiệp vụ nên không đưa vào template. Theo cùng mẫu, đặt ở `services/listing/src/listing/services/listing-deposit.rules.ts` cạnh `listing-edit.rules.ts`, `listing-hold.rules.ts` |
| Hằng `MIN_RENT_PRICE_VND`, `MIN_RENT_PRICE_MESSAGE` | VIẾT MỚI | Chưa có hằng giá tối thiểu (`create-listing.dto.ts#MAX_VND` là hằng nội bộ file; `listing.enums.ts#MAX_ROOMS` là hằng giới hạn trường). Đặt cùng file `listing-deposit.rules.ts` vì là một luật (BR-04) dùng ở DTO, service, seed |
| Ràng buộc DTO "giá ≥ tối thiểu khi `RENT`" | MỞ RỘNG (trong file) | Thay `create-listing.dto.ts#NoDepositForSale` (cùng mẫu `@ValidatorConstraint` đọc `args.object.listingType`) bằng `MinRentPrice`; mẫu tương tự `search-listings.query.ts#IsNotLessThanField`. Không chạm phần kỹ thuật chung |
| Lỗi `400 VALIDATION_FAILED` kèm `details` ở service | DÙNG LẠI | `listing-command.service.ts#districtNotInCity` (mẫu `AppException(ErrorCode.VALIDATION_FAILED, ..., 400, [{ field, errors }])`); thêm `rentPriceTooLow` cùng mẫu, bỏ `depositNotAllowedForSale` |
| Báo lỗi trường lạ `depositAmountVnd` | DÙNG LẠI | `services/listing/src/common/errors/validation-pipe.factory.ts#createValidationPipe` (`forbidNonWhitelisted`, `flattenValidationErrors` → `field: depositAmountVnd`) |
| Migration | DÙNG LẠI mẫu | `src/database/migrations/1733500000000-listings-rooms.ts` (một transaction mặc định TypeORM, glob ở `data-source.ts`) |
| Fixture test | MỞ RỘNG | `test/helpers/listing-fixtures.ts#insertListing`: mặc định cọc tin `RENT` = `depositOf(priceVnd)` khi test không truyền `depositAmountVnd` |

## Kế hoạch chi tiết

Playbook bật: `tdd` (`enforcement: warn`) → mỗi hành vi RED → GREEN → REFACTOR, `progress-tracker` sau mỗi vòng.

**Nơi chạy test:** `test`, `test:e2e`, `lint`, `build` chạy được trong bản sao Linux của Claude (`pnpm install` riêng, không đụng `node_modules` của máy A). `test:infra` cần Postgres/PostGIS Docker trên máy A → **A chạy** `pnpm --filter @realestate/listing test:infra` và dán output; compose kiểm chứng cũng do A chạy.

### Vòng TDD (theo thứ tự)

| # | Hành vi | Test (tầng) | File code |
|---|---|---|---|
| 1 | `depositOf`: 500 000 → 50 000; 2 344 999 → 234 000; 2 345 000 → 235 000; 3 500 000 → 350 000; `MAX_SAFE_INTEGER` → số nguyên an toàn (test 40) | `listing-deposit.rules.spec.ts` (`test`) | **mới** `src/listing/services/listing-deposit.rules.ts` |
| 2 | DTO tạo tin: gửi `depositAmountVnd` (`RENT`, `SALE`, `null`) → lỗi trường `depositAmountVnd` (whitelist); `RENT` 499 999 → lỗi `priceVnd` với `MIN_RENT_PRICE_MESSAGE`; `RENT` 500 000 hợp lệ; `SALE` giá 1 hợp lệ (test 42, 43 phần DTO) | `create-listing.dto.spec.ts` (`test`, parse với `forbidNonWhitelisted` như pipe thật) | `src/listing/dto/create-listing.dto.ts` (bỏ `depositAmountVnd`, `NoDepositForSale`, `checksDeposit`; thêm `MinRentPrice`; Swagger `priceVnd`) |
| 3 | DTO sửa tin: gửi `depositAmountVnd` → lỗi trường lạ; `priceVnd` 1 qua DTO (giá tối thiểu kiểm ở service) | `create-listing.dto.spec.ts` (`test`) | `update-listing.dto.ts` không sửa (thừa hưởng) |
| 4 | `EditableFields` bỏ `depositAmountVnd`; `priceVnd` vẫn giữ `APPROVED` | `listing-edit.rules.spec.ts` (`test`) | `src/listing/services/listing-edit.rules.ts` |
| 5 | Route 1 tạo tin `RENT` → cọc tự tính, `SALE` → `null` (test 41, 43) | `listing-crud.infra-spec.ts` (`test:infra`, A chạy) | `listing-command.service.ts#create` |
| 6 | Route 2: sửa `priceVnd` tin `RENT` → cọc tính lại cùng `UPDATE`, giữ `APPROVED`; sửa trường khác → cọc giữ; `priceVnd` 499 999 → `400 priceVnd` sau `404`/`403`, tin không đổi; tin `SALE` sửa giá 1 → `200`, cọc `null`; gửi cọc → `400` (test 42, 44) | `listing-crud.infra-spec.ts` (`test:infra`) | `listing-command.service.ts#update` (bỏ `depositNotAllowedForSale`, thêm `rentPriceTooLow` trên dòng đã khóa trước mục 2a; `COLUMN_OF`, `toEditable` bỏ `depositAmountVnd`; khi `priceVnd ∈ edit.changed` và `RENT` thêm `deposit_amount_vnd = $n`) |
| 7 | Bản chụp nội bộ sau sửa giá trả cọc mới, khớp `listing-internal.v1.yaml` (test 45) | `listing-internal.infra-spec.ts` (`test:infra`) | không sửa code |
| 8 | Migration: tin `RENT` (kể cả xóa mềm) tính lại, `SALE` `null`, `updated_at` giữ; có tin `RENT` < 500 000 → lỗi, dữ liệu không đổi; CHECK chặn `INSERT` 499 999; `down` bỏ CHECK (test 46) | **mới** `test/listing-deposit-migration.infra-spec.ts` (`test:infra`) | **mới** `src/database/migrations/1733600000000-listings-deposit-ten-percent.ts` |
| 9 | Seed 30 tin: cọc = `depositOf(priceVnd)` (test 47) | `seed-listings.spec.ts` (`test`), `seed-listings.infra-spec.ts` (`test:infra`) | `seed/seed-listings.data.ts` (bỏ `depositAmountVnd` của 30 tin và trong kiểu), `seed/seed-listings.ts` |
| 10 | Số truy vấn tạo, sửa không tăng (test 47) | ca đếm truy vấn có sẵn ở `listing-crud.infra-spec.ts` (`test:infra`) | — |

### Sửa test đang có (không thêm hành vi)

- `test/helpers/listing-fixtures.ts`: mặc định `depositAmountVnd` = `depositOf(priceVnd)` cho `RENT` (vẫn cho test truyền số tùy ý, dùng ở test migration).
- `test/listing-crud.infra-spec.ts`, `listing-internal.infra-spec.ts`: bỏ `depositAmountVnd` khỏi body POST/PATCH; test 27–30 viết lại theo v2.2.
- `listing-type-migration.infra-spec.ts`, `listing-location-migration.infra-spec.ts`, `listing-rooms-migration.infra-spec.ts`, `listing-search.infra-spec.ts`: chạy migration cũ trên DB tạm — kiểm lại sau khi thêm `1733600000000` (fixture có giá ≥ 2 triệu nên CHECK không chặn).
- `listing.presenter.spec.ts`, `listing-query.service.spec.ts`, `listing.sql.spec.ts`: chỉ đọc `depositAmountVnd` từ DB → không đổi.

### Số truy vấn (ngưỡng `non-functional-standards.md §1`)

| Endpoint | Trước | Sau | Ghi chú |
|---|---|---|---|
| Route 1 tạo tin | ≤ 4 | ≤ 4 | cọc tính trong bộ nhớ, ghi cùng `INSERT` |
| Route 2 sửa tin | ≤ 4 | ≤ 4 | kiểm giá trên dòng đã khóa; cọc cùng `UPDATE` |
| Route a bản chụp | 1 | 1 | không đổi |

### Tài liệu, kết thúc

- `project-knowledge/guides/RE_Listing_Code_Walkthrough.md`: tiền cọc tự tính, file mới, migration, câu hỏi vấn đáp, ghi chú payOS thật ≥ 50.000 đ (`API_Spec.md §7` mục 28).
- `code-review` 5 chiều → commit theo ý (`feat(listing)`, `test(listing)`, `docs(guides)`) → PR vào `develop` → sau merge tick T1.7 ở `progress.md`.
- Không đổi: `contracts/`, rental, payment, gateway, `.env`, compose.

## Blockers / Ghi chú

- `test:infra` và compose chỉ chạy được trên máy A (Docker). Claude chạy `test`, `test:e2e`, `lint`, `format:check`, `build`, `contracts:check` trong bản sao Linux.
- Push và mở PR do A làm (môi trường của Claude không push được).

## Kết quả kiểm (2026-11-30)

- Máy A: `pnpm --filter @realestate/listing test:infra` → 11 suite, **168/168 PASS** (gồm `listing-deposit-migration` test 46; log "Migration … failed" là ca lỗi cố ý). Số truy vấn: create 3, updateContent 3, updateLocation 4. `pnpm --filter @realestate/rental test` → 30 suite, **699/699 PASS**.
- Bản sao Linux của Claude: `test` 471 PASS / 6 fail môi trường (`env.bootstrap.spec.ts`, có từ trước, mốc 459/6); `test:e2e` 114/114; `tsc` src + test 0 lỗi; eslint 0; prettier sạch; `build` OK; `contracts:check` 4 spec OK.
- Chưa chạy: compose kiểm chứng (tạo tin qua gateway, đặt cọc payOS) — A chạy trên máy có Docker.

## Code review 5 chiều (2026-11-30)

- **Security:** không secret, không log mới; SQL có tham số (`deposit_amount_vnd = $n`); không đổi quyền, gateway, `/internal/*`. Không vấn đề.
- **Performance:** đo thật: tạo 3, sửa 3–4 truy vấn (ngưỡng ghi 6); cọc tính trong bộ nhớ, không thêm truy vấn. Không vấn đề.
- **Correctness:** khớp `RE.LISTING` v2.2 và BR-04 mới; 2b sau `404`/`403`, trước 2a (test 44); tin `SALE` không tính cọc; migration một transaction, dừng khi có tin `RENT` < 500.000 đ (test 46); `bigint` qua transformer/`Number()`. MINOR có từ trước: `PATCH priceVnd: null` lọt DTO (`PartialType` → `@IsOptional`); nay tin `RENT` nhận `400 priceVnd` thay `500`, tin `SALE` vẫn `500` do `NOT NULL` — cùng nhóm "route 2 gửi `null`" đã ghi ở walkthrough từ T2.2, không sửa trong T1.7.
- **Style:** tên file theo mẫu `listing-*.rules.ts`; thứ tự import đã sửa; controller không đổi; không biến môi trường, mã lỗi mới.
- **Reuse:** có Reuse Report; không trùng `_template-nest`; một hàm `depositOf` dùng ở DTO, service, seed, fixture. Không import chéo service.
- Kết luận: 0 CRITICAL, 0 MAJOR, 1 MINOR có từ trước (ghi chú, không chặn).
