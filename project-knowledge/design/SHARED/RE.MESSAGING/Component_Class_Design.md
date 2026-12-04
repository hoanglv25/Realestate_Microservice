# RE.MESSAGING — Thiết kế thành phần

| | |
|---|---|
| **Service** | `src/messaging/` (từ `_template-nest`), `contracts/events/`, `infra/rabbitmq/definitions.json` |
| **Quy ước** | `standards/coding-convention.md §4`, `standards/reliability-standard.md §2` |
| **Chủ sở hữu / Cập nhật / Phiên bản** | hoang.lv — 2026-12-04 — v1.4 |

## 1. Cấu trúc

```text
src/messaging/
├─ messaging.module.ts
├─ rabbitmq.connection.ts      # amqp-connection-manager 5.0.0 (ghim)
├─ domain-event.ts             # dựng envelope, kiểm eventType
├─ outbox.service.ts           # add(manager, eventType, payload)
├─ outbox.relay.ts             # quét outbox_events, publish, đánh dấu published_at
├─ event-handler.registry.ts   # on(eventType, handler(event, manager) → void | AfterCommit)
├─ event.consumer.ts           # nhận, chống trùng, retry, DLQ
└─ entities/                   # outbox-event.entity.ts, processed-event.entity.ts
```

Handler nghiệp vụ đặt trong module của service: `src/<miền>/events/<nguồn>-events.handler.ts`.

## 2. Sơ đồ lớp

```mermaid
classDiagram
    class OutboxService {
      +add(manager, eventType, payload) void
    }
    class OutboxRelay {
      +tick() void
    }
    class EventHandlerRegistry {
      +on~P~(eventType, handler) void
    }
    class EventConsumer {
      -handle(msg) void
    }
    class NonRetryableEventError
    OutboxRelay --> RabbitMqConnection
    EventConsumer --> EventHandlerRegistry
    EventConsumer --> RabbitMqConnection
    EventConsumer ..> NonRetryableEventError
```

## 3. Cách dùng

**Phát** — trong cùng transaction với thay đổi dữ liệu:

```ts
await this.dataSource.transaction(async (m) => {
  await m.update(Deposit, { id, status: 'PENDING_PAYMENT' }, { status: 'EXPIRED' });
  await this.outbox.add(m, 'rental.deposit-expired', { depositId: id, listingId, tenantId, ownerId });
});
```

**Nhận** — mọi thay đổi dùng `manager` của handler (cùng transaction với `processed_events`), kiểm trạng thái hiện tại trước:

```ts
this.events.on<DepositPaidPayload>('payment.deposited', async (event, m) => {
  const r = await m.update(Deposit, { id: event.payload.depositId, status: 'PENDING_PAYMENT' }, { status: 'PAID', ... });
  if (!r.affected) return;            // đến muộn hoặc trùng: không làm gì
});
```

Handler **không** gọi HTTP (đang trong transaction). Việc cần gọi service khác → đánh dấu trên bản ghi, job làm sau (xem `RE.DEPOSIT_SAGA/Component_Class_Design.md`).

Dữ liệu sai, thử lại vô ích → `throw new NonRetryableEventError(...)` → DLQ ngay.

**Việc sau commit (v1.3, T4.4a):** handler có thể **trả một hàm** `AfterCommit` (`() => void | Promise<void>`). `EventConsumer` gọi hàm đó **sau khi transaction commit**, chỉ khi sự kiện không trùng; handler lỗi (kể cả các lần thử lại thất bại) thì không gọi; lần thử thành công thì gọi đúng một lần. Hàm ném lỗi → log `warn`, kết quả vẫn `processed` (ack). Dùng cho việc không thuộc transaction và không được làm khi chưa commit, ví dụ đẩy WebSocket. Handler cũ trả `void` không đổi gì.

```ts
this.events.on('payment.deposited', async (event, m) => {
  const rows = await this.notifications.createMany(m, drafts, event.eventId);
  return () => this.realtime.emitNotifications(rows); // chạy sau commit
});
```

## 4. Thay đổi hạ tầng cần làm

| File | Việc |
|---|---|
| `infra/rabbitmq/definitions.json` | Thêm binding cho `rental.payment-events` (`API_Spec.md §3`); quyết định queue dự phòng |
| `infra/scripts/check-infra.*` | Cập nhật danh sách binding mong đợi |
| `contracts/events/` | Schema + example cho mọi sự kiện mới; cập nhật `payment.deposited`, `payment.refunded` theo payload v2 |
| `contracts/events/envelope.v1.schema.json` | Nới regex `eventType` nếu dùng khóa có gạch ngang |

## 5. Test bắt buộc

| # | Tình huống | Mong đợi |
|---|---|---|
| 1 | Ghi dữ liệu + outbox, rollback | Không có sự kiện |
| 2 | RabbitMQ tắt khi commit | Outbox giữ, relay gửi lại khi bật (E3) |
| 3 | Giao cùng `eventId` hai lần | Handler chạy một lần |
| 4 | Handler ném lỗi thường | Thử lại 3 lần rồi vào `<queue>.dlq` |
| 5 | `NonRetryableEventError` | Vào DLQ ngay |
| 6 | Sự kiện không có handler | Ack, bỏ qua |
| 7 | Payload mỗi sự kiện | `expectEventMatchesContract` pass |
| 8 | `correlationId` | Giữ nguyên từ request gốc qua consumer và sự kiện phát tiếp |

Template đã có test 1–6 ở `test/messaging.infra-spec.ts`; mỗi service thêm test 7 cho sự kiện của mình.

## 6. Đã chốt

Xem `API_Spec.md §6` (2026-11-16).
