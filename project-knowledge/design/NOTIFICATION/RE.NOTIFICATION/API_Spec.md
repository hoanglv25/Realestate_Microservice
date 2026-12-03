# RE.NOTIFICATION — Đặc tả API

| | |
|---|---|
| **Mã chức năng** | `RE.NOTIFICATION` — thông báo trong ứng dụng từ sự kiện, đẩy WebSocket |
| **Service** | `notification` (cổng 3005) |
| **Quy tắc** | BR-19; US07; NFR08 |
| **Quyết định** | ADR-0006, ADR-0008 (PostgreSQL `jsonb`) |
| **CSDL** | `notification_db` / `notification_user`: `notifications`, `processed_events` |
| **Chủ sở hữu / Cập nhật / Phiên bản** | hoang.lv — 2026-12-04 — v1.5 |

## 1. API công khai

Đường dẫn chốt 2026-11-12 (A6).

| # | Method, đường dẫn | Quyền | Kết quả |
|---|---|---|---|
| 1 | `GET /api/v1/notifications` | user | Thông báo của người gọi (theo `user_id`; `ADMIN` thấy thêm thông báo `recipient_role = 'ADMIN'`), phân trang, mới nhất trước; lọc `unread=true` |
| 2 | `PATCH /api/v1/notifications/:id/read` | user | `200`, đặt `read_at` (idempotent) |

Route 2: không có hoặc không thuộc người gọi → `404 NOTIFICATION_NOT_FOUND` (không lộ tồn tại; BR-19; chốt 2026-11-16).

Mỗi thông báo:

```json
{ "id": "uuid", "type": "DEPOSIT_PAID", "title": "Đặt cọc thành công", "body": "…",
  "data": { "depositId": "uuid", "listingId": "uuid", "deepLink": "/deposits/uuid" },
  "readAt": null, "createdAt": "…" }
```

## 2. Sự kiện nghe (queue `notification.events`)

Người nhận và loại chốt 2026-11-16; `deepLink` chốt 2026-11-30 (C36) — đường dẫn của giao diện, thay `:x` bằng giá trị trong payload. Tiêu đề, nội dung từng loại ở `message-templates.ts`; `data` gồm các id có trong payload (`depositId`, `listingId`, `viewingId`, `withdrawalId`…) và `deepLink`.

| Sự kiện | Người nhận | `type` | `data.deepLink` |
|---|---|---|---|
| `identity.registered` | `userId` | `WELCOME` | `/account` |
| `rental.viewing-requested` | `ownerId` | `VIEWING_REQUESTED` | `/viewings/:viewingId` |
| `rental.viewing-responded` | `tenantId` | `VIEWING_RESPONDED` | `/viewings/:viewingId` |
| `rental.viewing-confirmed` | `ownerId` | `VIEWING_CONFIRMED` | `/viewings/:viewingId` |
| `rental.viewing-cancelled` | `reason = TENANT` → `ownerId`; `reason = LISTING_DEPOSITED` → `tenantId` | `VIEWING_CANCELLED` | `/viewings/:viewingId` |
| `rental.deposit-created` | `tenantId` | `DEPOSIT_CREATED` | `/deposits/:depositId` |
| `payment.deposited` | `tenantId` | `DEPOSIT_PAID` | `/deposits/:depositId` |
| `rental.deposit-expired` | `tenantId` | `DEPOSIT_EXPIRED` | `/deposits/:depositId` |
| `rental.deposit-cancelled` | `tenantId` | `DEPOSIT_CANCELLED` | `/deposits/:depositId` |
| `rental.deposit-handed-over` | `ownerId` | `DEPOSIT_HANDED_OVER` | `/deposits/:depositId` |
| `rental.release-reminder` | `tenantId` | `RELEASE_REMINDER` | `/deposits/:depositId` |
| `rental.deposit-released` | `ownerId`, `tenantId` | `DEPOSIT_RELEASED` | `/deposits/:depositId` |
| `rental.move-out-requested` (v1.5) | `ownerId` | `MOVE_OUT_REQUESTED` | `/landlord/rooms?id=:listingId` (trang Sản phẩm, mở đúng phòng) |
| `rental.moved-out` (v1.5) | `tenantId` | `MOVED_OUT` | `/my-properties` |
| `payment.refunded` | `tenantId` | `DEPOSIT_REFUNDED` | `/deposits/:depositId` |
| `payment.refund-rejected` | `tenantId` | `REFUND_REJECTED` | `/deposits/:depositId` |
| `payment.late-payment-credited` | `tenantId`, quản trị viên | `LATE_PAYMENT` | người thuê `/deposits/:depositId`; quản trị viên `/admin/refund-requests` |
| `payment.withdrawal-requested` | quản trị viên | `WITHDRAWAL_REQUESTED` | `/admin/withdrawals/:withdrawalId` |
| `payment.withdrawal-completed` | `ownerId` | `WITHDRAWAL_COMPLETED` | `/withdrawals` |
| `payment.withdrawal-failed` | `ownerId` | `WITHDRAWAL_FAILED` | `/withdrawals` |

"Quản trị viên" = một thông báo theo vai trò: `recipient_role = 'ADMIN'`, `user_id = null`; mọi admin cùng thấy (JWT `role`), đẩy WebSocket tới phòng `role:ADMIN`; một admin đánh dấu đã đọc thì đã đọc với mọi admin (chốt 2026-11-16).

`identity.registered` còn ghi bản chụp `user_snapshots` cho tên hiển thị trong chat (`RE.CHAT §4`).

Sự kiện của payment chưa có `tenantId` trong payload báo cáo → xem `RE.MESSAGING/API_Spec.md §6`.

## 3. Đẩy thời gian thực

Socket.IO (làm ở T4.4a ngay sau T4.2, C35): sau khi transaction của consumer commit, đẩy sự kiện `notification` tới phòng `user:<userId>` (hoặc `role:ADMIN`); đẩy hỏng thì client vẫn tải qua route 1. Kết nối xác thực bằng access token. Chi tiết kết nối ở `RE.CHAT/API_Spec.md §3`.

**Cơ chế (T4.4a, 2026-12-01):** handler của `DomainEventsHandler` ghi thông báo bằng `manager` rồi **trả một hàm "sau commit"** (`AfterCommit`, `RE.MESSAGING/Component_Class_Design.md §3`); `EventConsumer` chỉ gọi hàm này khi transaction đã commit và sự kiện không trùng. Hàm gọi `RealtimeGateway.emitNotifications(các dòng vừa chèn)` → mỗi dòng tới `user:<userId>` hoặc `role:ADMIN`, sự kiện `notification`, dữ liệu `NotificationDto`. Sự kiện rollback (payload sai → DLQ) hoặc trùng thì không đẩy. Lỗi khi đẩy chỉ log `warn`, không đổi ack. Chỉ transport `websocket` (`RE.CHAT §3`, C39).

## 4. Catalog mã lỗi

| Mã | HTTP | Thông báo | Quy tắc | Nguồn |
|---|---|---|---|---|
| `NOTIFICATION_NOT_FOUND` | 404 | Không tìm thấy thông báo | BR-19 | Đề xuất |

## 5. Biến môi trường

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `PORT` | `3005` | |
| `DATABASE_URL` | `postgres://notification_user:…@localhost:5433/notification_db` | |
| `RABBITMQ_URL`, `RABBITMQ_QUEUE` | `notification.events` | |
| `JWT_PUBLIC_KEY_PATH`, `JWT_ISSUER` | | REST và WebSocket |

## 6. DDL (đề xuất)

```sql
CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid,                            -- null khi gửi theo vai trò
  recipient_role varchar(20) CHECK (recipient_role IN ('ADMIN')),
  type varchar(40) NOT NULL,
  title varchar(200) NOT NULL,
  body text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}',        -- nội dung linh hoạt (ADR-0008)
  source_event_id uuid NOT NULL,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_event_id, user_id),       -- lớp chống trùng thứ hai ngoài processed_events
  CHECK (user_id IS NOT NULL OR recipient_role IS NOT NULL)
);
CREATE UNIQUE INDEX uq_notifications_role_event ON notifications (source_event_id, recipient_role) WHERE recipient_role IS NOT NULL;
CREATE INDEX ix_notifications_role ON notifications (recipient_role, created_at DESC) WHERE recipient_role IS NOT NULL;
CREATE INDEX ix_notifications_user ON notifications (user_id, created_at DESC);
CREATE INDEX ix_notifications_unread ON notifications (user_id) WHERE read_at IS NULL;
-- outbox_events, processed_events: migration CreateMessagingTables
```

## 7. Đã chốt 2026-11-16

1. Thông báo của người khác → `404 NOTIFICATION_NOT_FOUND`.
2. Người nhận và loại theo bảng §2.
3. Quản trị viên nhận thông báo theo vai trò (`recipient_role = 'ADMIN'`).
4. Email thông báo (X3) ngoài phạm vi.

## 8. Đã chốt 2026-11-30

1. `data.deepLink` theo cột cuối bảng §2 (C36).
2. Đẩy WebSocket (§3) làm ở **T4.4a** (A) ngay sau T4.2: `RealtimeGateway` + móc sau commit cho consumer; T4.2 chỉ ghi thông báo, client tải qua route 1. Chat (T4.4b) dùng lại `RealtimeGateway` (C35).
3. Bản chụp `user_snapshots` từ `identity.registered` thuộc chat (T4.4b); T4.2 không làm. Registry chỉ nhận một handler mỗi `eventType` → chat gọi qua `DomainEventsHandler` hoặc sửa template (C36).

## 9. Kiểm payload (chốt 2026-11-30, C37)

Trước khi dựng thông báo, `checkPayload(event)` (`events/payload-rules.ts`) kiểm **chỉ các trường notification dùng** cho từng loại ở §2: id người nhận và id tài nguyên là UUID, `amountVnd` là số nguyên ≥ 1, `fullName`/`reason` là chuỗi khác rỗng, `reason`/`decision`/`trigger` thuộc tập giá trị của hợp đồng. Sai bất kỳ quy tắc nào → `NonRetryableEventError` → `notification.events.dlq` ngay, không thử lại, không ghi dòng nào (test 3, E9).

- **Bỏ qua trường lạ** (`contracts/events/README.md` "Quy tắc cho consumer"): không kiểm bằng nguyên schema (`additionalProperties: false`) lúc chạy, để bên phát thêm trường không bắt buộc mà notification chưa deploy lại không đẩy mọi sự kiện vào DLQ.
- Không dùng `ajv` lúc chạy, image không chứa `contracts/` (ghi chú `test/helpers/contracts.ts` của template).
- Chống lệch hợp đồng: test đối chiếu mỗi quy tắc với schema trong `contracts/events/` (trường phải `required`, cùng kiểu, tập `enum` nằm trong `enum` của schema) và chạy mọi ví dụ — chạy trong CI.
