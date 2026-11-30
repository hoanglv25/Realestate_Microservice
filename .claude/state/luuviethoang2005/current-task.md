---
task: T4.3 Thử lại, DLQ, kiểm chứng (notification)
created: 2026-11-30
status: done
phase: implementation/PHASE-4.md#T4.3
branch: feature/T4.3-retry-dlq (từ `develop` tại `19855c2`, sau PR #49)
---

## Mô tả

Chứng minh notification an toàn khi lỗi: payload sai → DLQ ngay (test 3, E9); notification dừng khi có sự kiện, bật lại thì thông báo đến đủ và đặt cọc không bị ảnh hưởng (test 7, NFR08); ảnh chụp DLQ cho báo cáo. Kèm xử lý tech-debt #30 (test `test:infra` đổ sự kiện vào queue dev).

## Thiết kế liên quan

`design/NOTIFICATION/RE.NOTIFICATION/` v1.2 (`Component_Class_Design.md §3` test 3, 7; `Processing_Flow.md §2`); `design/SHARED/RE.MESSAGING/` (`Processing_Flow.md §2` thử lại/DLQ, `Component_Class_Design.md §5` test 4–6); `contracts/events/README.md` "Quy tắc cho consumer" (bỏ qua trường lạ, dữ liệu sai → DLQ); `guides/RE_Failure_Experiment_Guide.md` (E3, E9).

## Định giá sơ bộ

- Phụ thuộc: T4.2 — tick (PR #49, `19855c2`).
- Đã có sẵn (template, đã xanh trong `test:infra` notification 28/28): consumer thử lại 3 lần (200/400/800 ms) rồi `nack` không requeue → `<queue>.dlq`; JSON hỏng / phong bì sai → DLQ; `NonRetryableEventError` → DLQ ngay; queue `notification.events.dlq` có trong `definitions.json`.
- Còn thiếu: kiểm hình dạng payload ở notification (hiện chỉ kiểm id người nhận; `amountVnd: "abc"` vẫn tạo thông báo "NaN đ"); test 7 với RabbitMQ thật; ảnh chụp; tech-debt #30.
- Không đổi `contracts/`, không migration, không route mới.

## Definition of Done

- [x] Test 3 và test 7 pass — máy A 2026-11-30: notification `test:infra` **4/4 suite, 35/35** (`notification-broker.infra-spec.ts` test 7 + E9 với RabbitMQ thật; `notifications.infra-spec.ts` 20); unit 79/79 phần notification
- [x] Ảnh chụp RabbitMQ UI (máy A, 2026-12-01): (1) vhost `/` `notification.events` Ready 2 khi `re-notification` dừng; (2) bật lại → Ready 0, `.dlq` 0; (3) publish `hello` → `notification.events.dlq`: exchange `domain.events.dlx`, routing key `notification.events`, `x-death` count 1, reason `rejected`. Thêm: vhost `realestate_test` có policy `test-max-length` (max-length 1000), 4 message của test nằm ở đó, không ở dev
- [x] Compose: `docker stop re-notification` → đặt lịch xem + đặt cọc qua trang test → 2 sự kiện chờ trong queue (ảnh 1) → `docker start` → queue về 0 (ảnh 2). Log `re-notification`: 16:59:33 "Bắt đầu nhận event" → "Đã kết nối RabbitMQ" → "Đã xử lý event" `rental.viewing-requested`, `rental.deposit-created` (bù phần dồn); 17:01:34 `error` "Message không phải JSON, chuyển vào DLQ" (ảnh 3)
- [x] `pnpm lint`, `format:check`, `build`, `contracts:check` không lỗi (bản sao Linux; lỗi lint/format chỉ ở công cụ local đã exclude)
- [x] tech-debt #30 (C38 vhost): `rabbitmq-init` log 2 dòng (dev + `realestate_test`); `infra:check` **27/27**; `test:infra` 7 gói xanh trên vhost test — template 13, api-gateway 13, identity 206, listing 172, payment 84, rental 68, notification 35; số thông báo trong `notification_db` dev **11 trước = 11 sau** (test không còn đổ sự kiện vào dev)
- [x] Walkthrough notification cập nhật (T4.3: header, luồng, cây, §3 payload-rules + vhost, §3.4 test, §4 +5 quyết định, §5 +4 câu, §6)

## Các bước thực hiện (tổng quan)

- [x] 1. Đọc context, đối chiếu thiết kế
- [x] 2. Quét tái sử dụng + kế hoạch chi tiết (chờ duyệt)
- [x] 3. Thiết kế `RE.NOTIFICATION` v1.3, `RE.MESSAGING` v1.2 + C37, C38 trước code
- [x] 4. TDD: quy tắc payload (test 3) — RED (thiếu module) → GREEN; unit notification 79/79 (payload-rules 50)
- [x] 5. Test 7 + DLQ: `notification-broker.infra-spec.ts` (RabbitMQ thật — chờ A chạy); test 3 trong `notifications.infra-spec.ts` 20/20 (bản sao Linux)
- [x] 6. tech-debt #30: vhost `realestate_test` (compose `rabbitmq-init`, `.env.example`, `check-infra.ps1/.sh`, `setup-infra-env.ts` ×7) — chờ A kiểm
- [x] 7. A kiểm chứng compose, chụp ảnh
- [x] 8. Walkthrough, code-review · [ ] commit, PR (A)

## Tái sử dụng

> Quét 2026-11-30 · Nguồn: `services/notification/src`, `services/_template-nest/src/messaging`, `services/_template-nest/test`, `services/*/test/setup-infra-env.ts`, `contracts/events/` · Cách tra: grep `NonRetryableEventError`, `checkEnvelope`, `ajv`, `isUUID`, `RABBITMQ_VHOST`, `OUTBOX_RELAY_ENABLED` · Vùng mù: không

| Thành phần cần | Nhóm | Vị trí đã có |
|---|---|---|
| Lỗi không thử lại → DLQ | DÙNG LẠI | `messaging/event-handler.registry.ts` (`NonRetryableEventError`) |
| Kiểm phong bì | DÙNG LẠI | `messaging/domain-event.ts` (`checkEnvelope`) — không kiểm payload |
| Kiểm UUID | DÙNG LẠI | `class-validator` (`isUUID`) đã là dependency runtime |
| Kiểm payload theo schema lúc chạy | KHÔNG DÙNG `ajv` runtime | `ajv` chỉ là `devDependencies`; `test/helpers/contracts.ts` ghi "KHÔNG dùng lúc chạy thật" |
| Quy tắc payload 18 loại | VIẾT MỚI cục bộ | `src/notification/events/payload-rules.ts` (chỉ notification dùng; quy tắc của consumer khác nhau → không đưa vào template) |
| Đọc schema trong test để đối chiếu | DÙNG LẠI cách đọc | `test/helpers/contracts.ts` (`CONTRACTS_DIR`) |
| Queue tạm + DLQ trong test infra | DÙNG LẠI mẫu | `test/messaging.infra-spec.ts` (template), `rental/test/rental.infra-spec.ts` |

## Kế hoạch chi tiết

**Đã chốt (A, 2026-11-30): C37 — kiểm payload phương án (a)**: viết tay, chỉ các trường notification dùng, bỏ qua trường lạ (`contracts/events/README.md`); test đối chiếu với schema trong CI. Lý do: (b) `ajv` + schema `additionalProperties: false` trong image sẽ đẩy vào DLQ mọi sự kiện có trường mới hợp lệ khi bên phát deploy trước; phải sửa Dockerfile, chuyển `ajv` sang runtime, trái ghi chú template.

**Cần A chốt — C38 (tech-debt #30):**
- **(i) vhost riêng cho test** `realestate_test` (đề xuất): `rabbitmq-init` tạo vhost, cấp quyền cho `RABBITMQ_USER`, nạp cùng `definitions.json` vào vhost đó; `setup-infra-env.ts` của template + 6 service dùng `RABBITMQ_TEST_VHOST` (mặc định `realestate_test`) thay `RABBITMQ_VHOST`; `check-infra` kiểm thêm vhost. Test không bao giờ chạm vhost `/` của dev. ~2 giờ; A chạy lại `test:infra` 6 service.
- (ii) Mặc định `OUTBOX_RELAY_ENABLED=false` trong `setup-infra-env.ts` (template + 6 service), `messaging.infra-spec.ts` tự bật. Còn rò ~7 sự kiện mỗi lượt từ `messaging.infra-spec.ts`. ~1 giờ.
- (iii) Giữ `purge_queue` thủ công, ghi vào hướng dẫn thí nghiệm. 0 giờ, rủi ro số liệu E3/E9 bẩn.

**Bước con (sau khi duyệt):**

1. Thiết kế: `RE.NOTIFICATION` v1.3 (MINOR): `API_Spec.md` thêm §9 "Kiểm payload" (chỉ trường dùng, bỏ qua trường lạ, sai → `NonRetryableEventError` → DLQ); `Component_Class_Design.md §1` thêm `events/payload-rules.ts`; `CHANGELOG.md`. `van-de-can-quyet-dinh.md` C37, C38. Nếu (i): `RE.MESSAGING` ghi vhost test (`API_Spec.md §1`, `§5`) + `CHANGELOG.md`.
2. TDD `payload-rules.ts` (`test`): mỗi loại một danh sách quy tắc `{ field, kind: 'uuid' | 'text' | 'positiveInt' | 'enum', values? }` chỉ cho trường mẫu thông báo dùng (id người nhận, id tài nguyên, `amountVnd`, `fullName`, `reason`, `decision`, `trigger`); `checkPayload(event)` gom mọi lỗi rồi ném `NonRetryableEventError`. `message-templates.ts` gọi `checkPayload` trước khi dựng, bỏ hàm `need`. Spec:
   - mọi ví dụ `contracts/events/examples` qua;
   - **đối chiếu schema**: mỗi trường trong quy tắc phải nằm trong `required` của schema payload và cùng kiểu (`uuid` ↔ `format: uuid`; `positiveInt` ↔ `integer`, `minimum ≥ 1`; `enum` ⊆ `enum` của schema) → lệch hợp đồng thì đỏ;
   - ví dụ làm hỏng trượt: thiếu trường, `amountVnd: "abc"` / `0` / `1.5`, uuid sai, `reason: "XYZ"`;
   - trường lạ thêm vào payload vẫn qua (bỏ qua trường lạ).
3. `test:infra` `notifications.infra-spec.ts`:
   - test 3: `amountVnd: "abc"` → `dead-lettered`, 0 dòng; `reason` lạ → `dead-lettered`;
   - test 7 (RabbitMQ thật, queue tạm `notification.infra-test.<rand>` + `.dlq`): đẩy 5 sự kiện vào queue khi consumer chưa chạy → dựng app thứ hai đọc queue đó → chờ đủ thông báo, queue Ready = 0;
   - E9 tự động: một message hỏng + một message tốt vào queue tạm → message hỏng nằm trong `.dlq` (header `x-death`), message tốt vẫn thành thông báo.
4. tech-debt #30 theo C38.
5. Kiểm chứng compose (A): kịch bản ở `guides/RE_Failure_Experiment_Guide.md` E3/E9 phần notification — dừng notification, đặt cọc, RabbitMQ UI Ready > 0, bật lại, Ready = 0, thông báo đủ; publish message hỏng qua RabbitMQ UI → `.dlq`; chụp ảnh.
6. Walkthrough notification cập nhật (§3, §4, §5, §6), `code-review`, PR.

**Số truy vấn:** không đổi (kiểm payload chạy trước transaction ghi, không truy vấn).

## Blockers / Ghi chú

- A duyệt 2026-11-30, chốt C38 (i) vhost riêng.
- Bản sao Linux: unit notification 228/231 (3 `env.bootstrap` — tech-debt #18), e2e 116/116, infra DB 20/20; eslint sạch; `tsc` 7 gói OK; prettier sạch (trừ công cụ local đã exclude); script `rabbitmq-init` `sh -n` OK, `sed` cho JSON hợp lệ vhost `realestate_test`.
- Code review 5 chiều (2026-12-01): **0 CRITICAL, 0 MAJOR, 3 MINOR**. Security: không secret mới; mật khẩu RabbitMQ chỉ qua biến môi trường trong `rabbitmq-init` như trước; quyền `.*` chỉ trên vhost test. Performance: `checkPayload` không truy vấn; số truy vấn consumer giữ 2. Correctness: mọi trường `message-templates.ts` đọc (`need`, `money`, `reason`, `trigger`, `fullName`) đều có trong `PAYLOAD_RULES` của loại đó (rà tay 18 loại); lỗi ném trong handler → rollback, `processed_events` không ghi (test 3). Style: đúng cây thiết kế v1.3. Reuse: dùng `isUUID`, `waitFor`, `NonRetryableEventError` có sẵn; `setup-infra-env.ts` sửa giống hệt ở template và 6 service (ADR-0014). MINOR: (1) `sed` trong `rabbitmq-init` dựa vào định dạng `"vhost": "/"` của `definitions.json` — đổi định dạng thì vhost test thiếu topology, `infra:check` mục "vhost test có cùng queue" sẽ FAIL; (2) policy `test-max-length` áp cả `.dlq` của vhost test (chấp nhận); (3) `need` trong `message-templates.ts` ép kiểu, dựa vào `checkPayload` chạy trước.
