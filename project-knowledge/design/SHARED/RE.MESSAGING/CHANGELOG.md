# RE.MESSAGING — Nhật ký thay đổi thiết kế

> Tạo ở lần sửa đầu tiên sau baseline v1.0 (`standards/design-standards.md §9`). Mục mới lên đầu, không sửa mục cũ.

## [v1.4] — 2026-12-04

- **type:** MINOR
- **author:** Claude (B yêu cầu và duyệt kế hoạch 2026-12-04; [cần xác nhận] A — task ngoài kế hoạch)
- **summary:** Danh mục sự kiện thêm `rental.move-out-requested`, `rental.moved-out` (luồng trả phòng, `RE.DEPOSIT_LIFECYCLE` v1.4).

### Thay đổi

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md §3` (bảng danh mục sự kiện) | Thêm |

- **Lý do:** báo chủ trọ khi người thuê yêu cầu trả phòng, báo người thuê khi chủ trọ xác nhận. Routing key `rental.*` đã bind cho notification, không đổi topology.

### File design đã sửa

- `API_Spec.md §3`; header 3 file v1.3 → v1.4

### Ảnh hưởng

- `contracts/events/`: 2 schema + 2 example. notification: `message-templates.ts`, `payload-rules.ts`.

## [v1.3] — 2026-12-01

- **type:** MINOR
- **author:** hoang.lv (A chốt khi lập kế hoạch T4.4a)
- **summary:** Handler sự kiện được trả hàm AfterCommit, consumer gọi sau khi commit.

### Thay đổi

**1.**

| # | Vị trí | Loại |
|---|---|---|
| 1 | `Component_Class_Design.md` §1, §3 ("Việc sau commit") | Thêm |

- **Cũ:** Handler chỉ trả `Promise<void>`; không có chỗ chạy việc sau commit.
- **Mới:** `EventHandler` trả `void | AfterCommit`; `EventConsumer` gọi sau commit, không gọi khi trùng hoặc lỗi; lỗi trong hàm chỉ `warn`.
- **Lý do:** `RE.NOTIFICATION §3` cần đẩy WebSocket sau commit (T4.4a, C35); đặt ở template để chat và service khác dùng lại (ADR-0014).

### File design đã sửa

- `Component_Class_Design.md` §1, §3
- Header 3 file: v1.2 → v1.3

### Ảnh hưởng

- `_template-nest/src/messaging/event-handler.registry.ts`, `event.consumer.ts` (+ spec), chép sang api-gateway, identity, listing, payment, rental, notification. Tương thích ngược.

## [v1.2] — 2026-11-30

- **type:** MINOR
- **author:** hoang.lv (A chốt khi lập kế hoạch T4.3)
- **summary:** Tách vhost RabbitMQ cho test khỏi vhost dev.

### Thay đổi

**1.**

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §1 (vhost cho test) | Thêm |

- **Cũ:** `test:infra` dùng chung vhost `/` với dev; relay trong test phát sự kiện thật lên `domain.events` → dồn vào `notification.events` (90 message 2026-11-30).
- **Mới:** vhost `realestate_test` riêng, cùng topology; test chỉ dùng vhost này.
- **Lý do:** tech-debt #30; bất biến "DLQ chỉ chứa message cố ý làm hỏng" (§`Processing_Flow.md` 4) và số liệu E3/E9 không bị nhiễu (C38).

### File design đã sửa

- `API_Spec.md` §1
- Header 3 file: v1.1 → v1.2

### Ảnh hưởng

- `infra/compose/docker-compose.yml` (`rabbitmq-init`), `.env.example` (`RABBITMQ_TEST_VHOST`), `infra/scripts/check-infra.*`, `test/setup-infra-env.ts` của `_template-nest` và 6 service (ADR-0014).

## [v1.1] — 2026-11-16

- **type:** MINOR
- **author:** hoang.lv (A chốt cùng nhóm; người phụ trách code xem lại khi nhận task)
- **summary:** Rental không nghe payment.withdrawal-requested, payment.withdrawal-failed.

### Thay đổi

**1.**

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §3, §6 | Sửa |
| 2 | `Component_Class_Design.md` §6 | Sửa |

- **Cũ:** các điểm `[cần xác nhận]` ở những mục trên.
- **Mới:** giá trị đã chốt, tóm ở mục "Đã chốt 2026-11-16" cuối `API_Spec.md`.
- **Lý do:** chốt trước khi code; ghi ở `implementation/van-de-can-quyet-dinh.md` mục D ngày 2026-11-16.

### File design đã sửa

- `API_Spec.md` §3, §6
- `Component_Class_Design.md` §6
- Header 3 file: v1.0 → v1.1

### Ảnh hưởng

- `contracts/events/README.md` (ghi chú C10). `definitions.json` không đổi.
