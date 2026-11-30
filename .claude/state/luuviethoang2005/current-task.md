---
task: T1.8 Idempotency-Key gắn với đường dẫn thật (C29)
created: 2026-11-30
status: in_progress
phase: implementation/PHASE-1.md#T1.8 (task ngoài kế hoạch, A đồng ý — C29 2026-11-30)
branch: feature/T1.8-idempotency-fingerprint (từ `develop` tại `a4751b9`)
---

## Mô tả

Fingerprint của `IdempotencyInterceptor` băm cả `req.path` và body, để dùng lại `Idempotency-Key` cho tài nguyên khác (cùng mẫu route, khác `:id`) trả `422 IDEMPOTENCY_KEY_REUSED` thay vì trả nhầm kết quả cũ. Sửa `_template-nest`, chép sang 5 service.

## Thiết kế liên quan

`design/SHARED/RE.SERVICE_TEMPLATE/` v2.4 (`API_Spec.md §1`, `Processing_Flow.md §3`, `Component_Class_Design.md` bảng test). Commit `a6bf633`, `06a543c`.

## Definition of Done

- [x] Test idempotency mới pass ở template và 5 service (dán output)
- [x] Bản chép giống hệt template (`cmp`)
- [x] `test`, `test:e2e` của 6 gói pass; `pnpm lint`, `format:check`, `build`, `contracts:check` không lỗi
- [x] Walkthrough template cập nhật

## Các bước thực hiện (tổng quan)

- [x] 1. Đọc context, đối chiếu thiết kế
- [x] 2. Quét tái sử dụng + kế hoạch chi tiết (A duyệt 2026-11-30 14:42 cùng phạm vi C29)
- [x] 3. TDD ở `_template-nest`
- [x] 4. Chép sang 5 service, chạy test từng gói
- [x] 5. Walkthrough, `code-review` 5 chiều, PR

## Tái sử dụng

> Quét 2026-11-30 · Nguồn: `services/*/src/common/idempotency/`, `services/*/test/idempotency.e2e-spec.ts` · Cách tra: `cmp` với template + đọc file · Vùng mù: không

| Thành phần cần | Nhóm | Vị trí đã có / lý do |
|---|---|---|
| Băm request đã chuẩn hóa | MỞ RỘNG | `_template-nest/src/common/idempotency/request-fingerprint.ts#fingerprintBody` (canonicalize + sha256): thêm `fingerprintRequest(path, body)` dùng cùng `canonicalize`; `fingerprintBody` giữ (spec đang dùng) |
| Interceptor | MỞ RỘNG | `_template-nest/src/common/idempotency/idempotency.interceptor.ts`: đổi một dòng tính `hash` |
| Test e2e | MỞ RỘNG | `_template-nest/test/idempotency.e2e-spec.ts` (`FakeRedis`, `TestIdemController`): thêm route `items/:id/close` body rỗng |
| Bản chép ở 5 service | DÙNG LẠI (chép nguyên) | api-gateway, identity, listing, payment, rental: interceptor, `request-fingerprint.ts`, spec, e2e spec hiện giống hệt template (`cmp` 2026-11-30) |

## Kế hoạch chi tiết

Playbook `tdd` (`warn`). Mọi test của T1.8 là `test`/`test:e2e` (FakeRedis), chạy được trong bản sao Linux của Claude.

| # | Hành vi | Test | File code |
|---|---|---|---|
| 1 | `fingerprintRequest`: khác `path` → khác; cùng `path`, khóa body khác thứ tự → giống; body `undefined`/`{}` cùng path vẫn ổn định | `request-fingerprint.spec.ts` (`test`) | `request-fingerprint.ts` |
| 2 | Cùng key, khác `:id`, body rỗng → `422 IDEMPOTENCY_KEY_REUSED`, handler chạy 1 lần; cùng key cùng `:id` → replay | `test/idempotency.e2e-spec.ts` (`test:e2e`) | `idempotency.interceptor.ts` |
| 3 | Chép 4 file sang 5 service; `cmp` giống hệt; `test` + `test:e2e` từng gói | các spec trên ở từng service | — |

Số truy vấn: không đổi (không đụng DB). Không đổi env, mã lỗi, hợp đồng.

## Blockers / Ghi chú

- Push, PR: A làm.

## Kết quả kiểm (2026-11-30, bản sao Linux của Claude)

- Vòng 1 `fingerprintRequest`: RED TS2305 → GREEN 7/7 (`src/common/idempotency`).
- Vòng 2 e2e: RED tái hiện C29 (cùng key, khác `:id` → `201` thay vì `422`) → GREEN 13/13 sau khi đổi một dòng interceptor.
- `test:e2e`: template 130/130, api-gateway 146/146, identity 116/116, listing 116/116, payment 116/116, rental 116/116.
- `test`: template 149, api-gateway 286, identity 398, listing 493, payment 323, rental 698 PASS; chỉ fail `env.bootstrap.spec.ts` (môi trường bản sao Linux, tech-debt #18; trên máy A xanh).
- `cmp`: 4 file × 5 service giống hệt template. eslint 0, prettier sạch, `build` 6 gói OK.

## Code review 5 chiều (2026-11-30)

- **Security:** sửa đúng lỗ C29 (thao tác tiền bị bỏ qua lặng lẽ); không log key hay body; không đổi xác thực.
- **Performance:** thêm một lần băm chuỗi ngắn mỗi request `@Idempotent`; không thêm lệnh Redis.
- **Correctness:** `req.path` là đường dẫn thật không gồm query (route `@Idempotent` đều là `POST` có `:id` trong path); replay cùng tài nguyên giữ nguyên (test); bản ghi cũ trước triển khai → `422` (đã ghi CHANGELOG, walkthrough).
- **Style:** tên hàm, chú thích tham chiếu C29, v2.4; không đổi cấu trúc.
- **Reuse:** sửa template trước, chép nguyên sang 5 service (ADR-0014). Không import chéo.
- Kết luận: 0 CRITICAL, 0 MAJOR, 0 MINOR.
