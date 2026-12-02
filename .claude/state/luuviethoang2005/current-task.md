---
task: Ngoài kế hoạch — bỏ bước chủ trọ xác nhận đơn (B2, BR-11), làm sạch sau PR #53
created: 2026-12-02
status: done
phase: không có mục trong PHASE-x.md — task ngoài kế hoạch, A yêu cầu trực tiếp 2026-12-02
---

## Mô tả
PR #53 (đã merge) bỏ điều kiện `NOT_ACKNOWLEDGED` khi rút và cho chủ trọ thấy đơn ngay khi quản trị viên bàn giao, nhưng chưa sửa tài liệu, contract và còn sót route `acknowledge`, action `ACKNOWLEDGE`, mã lỗi chỉ route đó dùng. Task này chốt lại B2 (bỏ bước chủ trọ xác nhận, sửa báo cáo), sửa tài liệu trước rồi gỡ phần còn sót trong code.

## Thiết kế liên quan
`design/RENTAL/RE.DEPOSIT_LIFECYCLE/` (v1.3 → v2.0, MAJOR: xóa route 7, bỏ mã lỗi, đổi shape `DepositDto`). Đọc thêm: `business-spec/RE.BUSINESS_RULES.md` (BR-11, BR-15, UC-DEP-03, §5), `RE.SRS.md` (tiền điều kiện rút), `implementation/van-de-can-quyet-dinh.md` B2, `contracts/openapi/rental-internal.v1.yaml`.

## Definition of Done
- [x] B2 ghi quyết định mới (A chốt 2026-12-02) + dòng ở mục D
- [x] BR-11, BR-15, UC-DEP-03, §5 `RE.BUSINESS_RULES.md`; tiền điều kiện rút `RE.SRS.md`
- [x] `RE.DEPOSIT_LIFECYCLE` v2.0: 3 tài liệu + `CHANGELOG.md`
- [x] `rental-internal.v1.yaml` bỏ `NOT_ACKNOWLEDGED`; `pnpm contracts:check` xanh (dán output)
- [x] Code rental, payment, gateway không còn route/action/lý do/mã lỗi của bước xác nhận
- [x] Test unit + e2e rental, payment, gateway PASS (dán output); infra-spec rental cập nhật và chạy nếu có hạ tầng
- [x] `pnpm lint`, `pnpm format:check`, `pnpm build`, `pnpm contracts:check` không lỗi
- [x] Migration xóa cột `seller_acknowledged_at` chạy được lên/xuống trên Postgres thật
- [x] `RE.PAYOUT` ghi phần payout của PR #53
- [x] `RE_Rental_Code_Walkthrough.md`, walkthrough payment cập nhật; các guide nhắc bước xác nhận được sửa

## Các bước thực hiện (tổng quan)
- [x] 1. Đọc context, đối chiếu thiết kế
- [x] 2. Quét tái sử dụng + kế hoạch chi tiết (A duyệt 2026-12-02)
- [x] 3. Sửa tài liệu nghiệp vụ + thiết kế (trước code)
- [x] 4. Sửa `contracts/` + `pnpm contracts:check` (trước code)
- [x] 5. Code + test theo TDD
- [x] 6. Chạy test và lệnh kiểm chứng, xác nhận PASS
- [x] 7. Walkthrough, `code-review` 5 chiều, chuẩn bị PR

## Tái sử dụng

| Thành phần | Kết luận | Ghi chú |
|---|---|---|
| — | Không tạo thành phần dùng chung mới | Task chỉ xóa code và sửa tài liệu; không util, helper, guard, client, hằng, enum mới |

## Kế hoạch chi tiết

### A. Quyết định A chốt ở cổng duyệt (2026-12-02)
- Kế hoạch: **duyệt**.
- Cột `deposits.seller_acknowledged_at`: A yêu cầu kiểm cột có thật và có liên quan gì không; không liên quan thì xóa hẳn. **Kết quả kiểm:** chạy `migration:run` rental trên Postgres 16 → cột có (`timestamptz NULL`); không index, ràng buộc, view nào phụ thuộc (`pg_depend` = 0); ngoài bước xác nhận đơn không nơi nào dùng (service khác, `contracts/`, sự kiện, job, `infra/k6/snapshot.mjs`, seed). → **Xóa bằng migration mới** `1766000000000-drop-seller-acknowledged-at.ts` (down thêm lại cột NULL); sửa DDL `RE.DEPOSIT_SAGA` (+ CHANGELOG), `data-model.md`, `domain-glossary.md`, ví dụ `coding-convention.md`, `RE.BUSINESS_RULES.md` §2. Bảng 3.5 báo cáo: nhóm sửa khi viết báo cáo cuối kỳ.
- RE.PAYOUT cho phần payout của PR #53: **làm trong task này** — mục CHANGELOG MINOR (thêm `receiptUrl`, `ownerConfirmedAt`, route `POST /withdrawals/:id/confirm-received`, cột `owner_confirmed_at`); bỏ `[cần xác nhận]` ở code payout.

### B. Tài liệu (làm trước code)
| File | Sửa |
|---|---|
| `implementation/van-de-can-quyet-dinh.md` | B2 → "Bỏ bước chủ trọ xác nhận (A chốt 2026-12-02, sau PR #53); sửa báo cáo cuối kỳ"; thêm dòng mục D |
| `business-spec/RE.BUSINESS_RULES.md` | BR-11: bàn giao = admin xác nhận đã nhận đủ cọc, từ đó đơn vào danh sách chủ trọ; BR-15: "đã bàn giao" thay "hai mốc"; UC-DEP-03 bỏ "chủ trọ xác nhận"; §5 câu về mốc |
| `business-spec/RE.SRS.md` | Tiền điều kiện rút: "đã có mốc bàn giao" |
| `design/RENTAL/RE.DEPOSIT_LIFECYCLE/API_Spec.md` | Route 1, 2; xóa route 7 + 2 dòng bảng kiểm; `allowedActions`; `DepositDto` bỏ `sellerAcknowledgedAt`; bảng điều kiện rút; catalog bỏ `RENTAL_NOT_HANDED_OVER`; header v2.0 |
| `design/RENTAL/RE.DEPOSIT_LIFECYCLE/Processing_Flow.md` | §1 "Bàn giao (BR-11)", bỏ bước `acknowledge`; header v2.0 |
| `design/RENTAL/RE.DEPOSIT_LIFECYCLE/Component_Class_Design.md` | Bỏ `acknowledge()`; test 11 bỏ, test 12 "chủ trọ xem danh sách trước bàn giao → không thấy"; header v2.0 |
| `design/RENTAL/RE.DEPOSIT_LIFECYCLE/CHANGELOG.md` | Mục `[v2.0] — 2026-12-02` MAJOR |
| `design/RENTAL/RE.DEPOSIT_SAGA/*` + `CHANGELOG.md`, `data-model.md`, `domain-glossary.md`, `standards/coding-convention.md` | DDL bỏ cột `seller_acknowledged_at`; ví dụ tên cột đổi sang `admin_confirmed_at` |
| `design/PAYMENT/RE.PAYOUT/*` + `CHANGELOG.md` | Ghi phần payout của PR #53 (MINOR) |
| `guides/RE_Report_Defense_Guide.md`, `guides/RE_OpenAPI_Postman_Guide.md` | Bỏ "chủ trọ xác nhận" khỏi kịch bản |

### C. Contract (skill `contract-change`, trước code)
- `contracts/openapi/rental-internal.v1.yaml`: enum `missing` bỏ `NOT_ACKNOWLEDGED`. Phân loại: thu hẹp giá trị trả về, rental đã không phát giá trị này từ PR #53; bên gọi duy nhất là payment, chỉ chuyển tiếp chuỗi → không cần `v2`. Người duyệt: A (sở hữu payment theo chốt 2026-11-18). Chạy `pnpm contracts:check`.

### D. Code (TDD: sửa test trước → RED → sửa code → GREEN)
| File | Sửa |
|---|---|
| `rental/src/rental/domain/deposit-state.ts` (+ spec) | Bỏ `ACKNOWLEDGE` khỏi `DepositAction`, `allowedActions`; bỏ `sellerAcknowledgedAt` khỏi `DepositView`; sửa comment đầu file |
| `rental/src/rental/services/deposit-lifecycle.service.ts` (+ spec) | Xóa `acknowledge()`; `withdrawalEligibility` bỏ comment `[cần xác nhận]`, sửa doc "cần mốc bàn giao"; sửa doc route 6 |
| `rental/src/rental/controllers/deposits.controller.ts` | Xóa `POST :id/acknowledge` (route 7) |
| `rental/src/rental/services/deposit-query.service.ts` (+ spec) | Bỏ `[cần xác nhận]` trong doc route 1; spec chi tiết đơn không còn `ACKNOWLEDGE` |
| `rental/src/rental/dto/deposit.dto.ts` | Bỏ `sellerAcknowledgedAt`, `ACKNOWLEDGE`, `NOT_ACKNOWLEDGED` |
| `rental/src/rental/errors/rental.errors.ts` | Xóa `RENTAL_NOT_HANDED_OVER` + `notHandedOver()` (chỉ route 7 dùng) |
| `rental/src/rental/entities/deposit.entity.ts` | Bỏ thuộc tính `sellerAcknowledgedAt` |
| `rental/src/database/migrations/1766000000000-drop-seller-acknowledged-at.ts` (mới) | `ALTER TABLE deposits DROP COLUMN seller_acknowledged_at`; down thêm lại cột NULL |
| `payment/src/...` (payout PR #53) | Bỏ `[cần xác nhận]` ở migration `1765000000000`, entity, DTO, controller, service, spec |
| `rental/test/deposit-lifecycle.infra-spec.ts` | Bỏ test route 7; test 12 kiểm đơn hiện trong danh sách ngay sau bàn giao, `allowedActions` rỗng với chủ trọ |
| `payment/src/payment/clients/rental.client.ts`, `errors/payment.errors.ts` | `EligibilityMissing` bỏ `NOT_ACKNOWLEDGED`; sửa doc |
| `api-gateway/src/gateway/route-resolver.spec.ts` | Đổi ca `/deposits/d-1/acknowledge` sang `/deposits/d-1/confirm-move-in` |

### E. Test
- Unit: `deposit-state.spec`, `deposit-lifecycle.service.spec`, `deposit-query.service.spec` (rental); `withdrawal.service.spec` (payment); `route-resolver.spec` (gateway). Tầng `test`.
- E2E: `swagger.e2e-spec` rental (route biến mất khỏi OpenAPI). Tầng `test:e2e`.
- Hạ tầng: `deposit-lifecycle.infra-spec.ts`. Tầng `test:infra` — chạy nếu dựng được Postgres/RabbitMQ; không thì ghi rõ để A chạy `pnpm --filter @realestate/rental test:infra`.

### F. Số truy vấn
Không thêm endpoint, không đổi truy vấn. Route 1 giữ 2 truy vấn (lọc `admin_confirmed_at` đã có từ PR #53).

### G. Playbook
`tdd` bật (`warn`): mỗi hành vi sửa spec trước, chạy thấy FAIL, sửa code, chạy thấy PASS, gọi `progress-tracker`.

## Kết quả kiểm chứng (2026-12-02, workspace Claude: Postgres 16, RabbitMQ 3.12, Redis cài bằng apt; vhost `realestate_test` nạp `definitions.json`)
- `pnpm contracts:check`: 18 event OK, 4 spec OK. `pnpm lint`, `pnpm format:check`, `pnpm build`: 0 lỗi.
- rental: unit 704/704 (trước 709: bớt 4 test route 7 + 1 ca điều kiện rút), e2e 116/116, infra 63/63 (`deposit-lifecycle` 23/23; RED trước khi sửa: 2 test đỏ đúng lý do — cột còn, response còn `sellerAcknowledgedAt`).
- payment: unit 339/339 (+1 test 18 không bật S3), e2e 116/116, infra 79/79. api-gateway: unit 295/295, e2e 146/146.
- `storage.infra-spec` (rental, payment) không chạy: cần S3/R2, không có trong workspace; task không đụng phần đó.
- Migration `1766000000000` trên `rental_db` thật: cột 1 → up 0 → down 1 → up 0.
- Số truy vấn: route 1 chủ trọ ≤ 2 (infra test 12), bàn giao 4, `withdrawal-eligibility` 1 — không đổi.

## Code review 5 chiều (2026-12-02)
- **Security:** bớt một route ghi; không đổi guard, quyền, gateway. Route 15 kiểm chủ sở hữu trong `WHERE owner_id`. Không secret, không log mới. — 0 vấn đề.
- **Performance:** không thêm truy vấn; route 3, 4 vẫn 2 truy vấn (subquery theo PK), route 15 tối đa 2. — 0 vấn đề.
- **Correctness:** khớp `RE.DEPOSIT_LIFECYCLE` v2.0, `RE.DEPOSIT_SAGA` v2.0, `RE.PAYOUT` v1.5, BR-11/BR-15 sửa. MINOR: thứ tự triển khai — rental mới chạy được với cả hai schema, rental cũ (entity còn cột) lỗi khi cột đã xóa → **triển khai code mới trước, chạy `migration:run` sau** (ghi ở PR).
- **Style:** comment, tên test theo quy ước; prettier, eslint sạch. — 0 vấn đề.
- **Reuse:** không thành phần dùng chung mới; không import chéo service. — 0 vấn đề.
- Kết luận: 0 CRITICAL, 0 MAJOR, 1 MINOR (thứ tự triển khai). Nợ kỹ thuật ghi #32, #33, #34.

## Blockers / Ghi chú
- `current-task.md` trước đó là T6.1 (đã merge ở PR #52) — ghi đè theo quy ước.
- `van-de-can-quyet-dinh.md` trên máy A đang có thay đổi chưa commit ở nhánh `docs/T8-deploy-plan` (C42–C47, cuối mục D). Task này sửa B2 và thêm dòng cuối mục D → có thể xung đột nhẹ khi merge, giải quyết bằng giữ cả hai.
- Nội dung thông báo `DEPOSIT_HANDED_OVER` ghi cứng "sau 3 ngày" trong khi `AUTO_RELEASE_SECONDS` cấu hình được — ngoài phạm vi, ghi tech-debt.
