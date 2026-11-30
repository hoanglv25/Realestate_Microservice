# Giải thích code — notification

> Đọc khi: cần hiểu code của notification để sửa tiếp (thêm WebSocket T4.4a, gắn chat T4.4b, retry/DLQ T4.3), review, hoặc chuẩn bị vấn đáp.

| | |
|---|---|
| **Chủ sở hữu / Cập nhật** | hoang.lv — 2026-11-30 (T4.2: consumer 18 loại sự kiện, 2 route thông báo) |
| **Thành phần** | `services/notification/` (cổng 3005); phần chép từ `services/_template-nest/` ghi ở §3.3 |
| **Task** | `T4.2` (`implementation/PHASE-4.md`); C35, C36 (`van-de-can-quyet-dinh.md`) |
| **Thiết kế** | `design/NOTIFICATION/RE.NOTIFICATION/` (v1.2), `design/SHARED/RE.MESSAGING/` (v1.1), ADR-0006, ADR-0008 |
| **Commit / PR** | nhánh `feature/T4.2-notification` (A cùng Claude, 2026-11-30) |

## 1. Luồng chung

Notification **không quyết định kết quả nghiệp vụ**: nó chỉ nghe sự kiện mà identity, rental, payment đã ghi vào outbox của họ. Queue `notification.events` bind `identity.*`, `rental.*`, `payment.*` (`infra/rabbitmq/definitions.json`). `EventConsumer` của template nhận message, mở **một transaction**: `INSERT processed_events(event_id)` (đã có → bỏ qua, chống trùng lớp 1), rồi gọi handler đã đăng ký cho `eventType`. `DomainEventsHandler` đăng ký **một** handler cho mỗi loại trong 18 loại; handler gọi hàm thuần `renderNotifications(event)` (người nhận, `type`, tiêu đề, nội dung, `data.deepLink` theo `API_Spec.md §2`) rồi `NotificationService.createMany` ghi **một `INSERT` nhiều dòng `ON CONFLICT DO NOTHING`** bằng `manager` của consumer (chống trùng lớp 2). Commit cả hai → ack. Payload thiếu người nhận hoặc loại lạ → `NonRetryableEventError` → DLQ ngay, không thử lại.

Người dùng đọc qua gateway: `GET /api/v1/notifications` (của mình; ADMIN thấy thêm thông báo gửi theo vai trò), `PATCH /api/v1/notifications/:id/read` (idempotent; của người khác → `404`). WebSocket đẩy tức thì chưa có (T4.4a, C35): client tải lại danh sách.

```mermaid
sequenceDiagram
    participant P as payment (outbox)
    participant MQ as notification.events
    participant C as EventConsumer (template)
    participant H as DomainEventsHandler
    participant DB as notification_db
    participant U as Client (qua gateway)
    P--)MQ: payment.deposited
    MQ->>C: message
    C->>DB: BEGIN; INSERT processed_events (trùng → ROLLBACK, ack)
    C->>H: handler(event, manager)
    H->>H: renderNotifications(event) → [{userId|ADMIN, type, title, body, data}]
    H->>DB: INSERT notifications … ON CONFLICT DO NOTHING
    C->>DB: COMMIT, ack
    U->>DB: GET /api/v1/notifications (count + data)
    U->>DB: PATCH …/:id/read (UPDATE … WHERE id AND chủ AND read_at IS NULL)
```

## 2. Cây thư mục

```text
services/notification/
├─ src/
│  ├─ notification/                         # phần riêng (T4.2)
│  │  ├─ notification.module.ts
│  │  ├─ controllers/notifications.controller.ts
│  │  ├─ services/notification.service.ts (+ .spec.ts)
│  │  ├─ events/domain-events.handler.ts (+ .spec.ts)
│  │  ├─ events/message-templates.ts (+ .spec.ts)
│  │  ├─ entities/notification.entity.ts
│  │  ├─ dto/notification.dto.ts
│  │  └─ errors/notification.errors.ts
│  ├─ database/migrations/
│  │  ├─ 1730000000001-create-messaging-tables.ts   # chép template
│  │  └─ 1737000000000-create-notifications.ts      # T4.2
│  ├─ config/feature-flags.ts                # + isNotificationEnabled
│  ├─ app.module.ts                          # + NotificationModule
│  └─ common/ messaging/ health/ redis/ storage/ scripts/ …   # chép template (§3.3)
├─ test/
│  ├─ notifications.infra-spec.ts            # T4.2: test 2, 4, 5, 6 + số truy vấn
│  ├─ setup-infra-env.ts                     # đổi sang NOTIFICATION_DB_*
│  └─ *.e2e-spec.ts, messaging/storage.infra-spec.ts, helpers/   # chép template
├─ .env.example  README.md  Dockerfile  Dockerfile.dockerignore  package.json  tsconfig*.json  nest-cli.json
```

## 3. Chức năng từng file

### 3.1 Phần riêng của notification (`src/notification/`)

| File | Làm gì | Gọi tới / được gọi bởi | Ghi chú |
|---|---|---|---|
| `notification.module.ts` | Gom entity, controller, service, handler | Nạp ở `app.module.ts` khi `isNotificationEnabled()` | `EventHandlerRegistry` đến từ `MessagingModule` (global) của template; export `NotificationService` cho T4.4a, chat |
| `events/message-templates.ts` | Hàm thuần `renderNotifications(event)` → `NotificationDraft[]`; bảng `TEMPLATES` 18 loại; `HANDLED_EVENT_TYPES` | Được `DomainEventsHandler` gọi | Người nhận theo `API_Spec.md §2`: `viewing-cancelled` theo `reason`; `deposit-released` 2 người; `late-payment-credited` người thuê + `ADMIN`; `withdrawal-requested` chỉ `ADMIN`. `need()` ném `NonRetryableEventError` khi thiếu id người nhận. Tiền định dạng `Intl.NumberFormat('vi-VN')` + ` đ`. `data` chỉ chép id tài nguyên (`depositId`, `listingId`, `viewingId`, `withdrawalId`, `refundRequestId`) + `deepLink`, không chép id người dùng |
| `events/domain-events.handler.ts` | `onModuleInit` đăng ký handler cho 18 `eventType`; `onEvent` = render + `createMany(manager, drafts, eventId)` | `EventHandlerRegistry` (template) → `EventConsumer` gọi | Registry chỉ nhận **một** handler mỗi loại: chat (T4.4b) gọi thêm việc ghi `user_snapshots` trong `onEvent`, không đăng ký handler thứ hai (C36) |
| `services/notification.service.ts` | `createMany` (một `INSERT` nhiều dòng `orIgnore`), `list` (`findAndCount`, `where` là mảng OR), `markRead` (`UPDATE … RETURNING`, 0 dòng → `SELECT` phân biệt "đã đọc" với "không có") | Handler, controller | Quyền: `user_id = sub` hoặc (`roles` có `ADMIN` và `recipient_role = 'ADMIN'`). `fromRow` đổi dòng thô snake_case sang entity |
| `controllers/notifications.controller.ts` | `GET /notifications`, `PATCH /notifications/:id/read` | `NotificationService` | Không `@Roles`: mọi vai đã đăng nhập (`JwtAuthGuard` toàn cục). `createUuidParamPipe('id')` → `400` khi id sai dạng |
| `entities/notification.entity.ts` | Bảng `notifications` | TypeORM | `data` `jsonb` (ADR-0008); `userId` null khi gửi theo vai trò |
| `dto/notification.dto.ts` | `ListNotificationsQuery` (kế thừa `PageQueryDto`, `unread` true/false), `NotificationDto.from` | Controller, service | Danh sách trắng: không lộ `user_id`, `recipient_role`, `source_event_id` |
| `errors/notification.errors.ts` | `NOTIFICATION_NOT_FOUND` (404) | Service | Một mã cho "không có" và "của người khác" (BR-19) |
| `events/message-templates.spec.ts` | Test 1: 24 ca — 18 loại lấy payload từ `contracts/events/examples`, danh sách loại khớp thư mục ví dụ, `reason = TENANT`, `data`, VND, thiếu người nhận, loại lạ | | Thêm sự kiện mới vào `contracts/` mà quên mẫu → test đỏ |
| `events/domain-events.handler.spec.ts` | Đăng ký đủ 18 loại; ghi bằng `manager` của consumer, `eventId` làm `source_event_id` | | |
| `services/notification.service.spec.ts` | Điều kiện `where` (người thường, ADMIN, `unread`), `markRead` 404 | | |

### 3.2 Cấu hình, database, triển khai

| File | Làm gì | Ghi chú |
|---|---|---|
| `src/database/migrations/1737000000000-create-notifications.ts` | DDL `API_Spec.md §6`: bảng, `CHECK` vai trò và người nhận, `UNIQUE (source_event_id, user_id)`, index một phần `uq_notifications_role_event`, `ix_notifications_role`, `ix_notifications_user`, `ix_notifications_unread` | Chạy tay: `pnpm --filter @realestate/notification migration:run` (`migrationsRun: false` như mọi service). Chat dùng mốc lớn hơn (`1738…`) |
| `src/database/migrations/1730000000001-create-messaging-tables.ts` | `outbox_events`, `processed_events` | Chép template; `processed_events` là lớp chống trùng 1 |
| `src/config/feature-flags.ts` | `isNotificationEnabled = isMessagingEnabled()` (cần `RABBITMQ_URL` + `DATABASE_URL`) | Thiếu → module không nạp, route `404`, e2e của template vẫn chạy |
| `src/app.module.ts` | Nạp `NotificationModule` theo cờ, trước `DatabaseModule` | Như `RentalModule` ở rental |
| `.env.example` | `DATABASE_URL` (`notification_user`), `RABBITMQ_URL`, `RABBITMQ_QUEUE=notification.events`, JWT khóa công khai | Không Redis, S3, `/internal` |
| `infra/compose/docker-compose.yml` (khối `notification`) | Profile `apps`, `re-notification`, không publish cổng, phụ thuộc postgres, rabbitmq, rabbitmq-init | Gateway đã có `INTERNAL_NOTIFICATION_URL` và route `/api/v1/notifications/*` từ T1.2 |
| `.github/workflows/ci.yml` | Thêm `notification` vào ma trận `test` (`test`, `test:e2e`) | `test:infra` không chạy trong CI (như mọi service) |
| `Dockerfile`, `package.json`, `README.md` | Đổi tên từ template (`@realestate/notification`, `services/notification`, cổng 3005) | `pnpm-lock.yaml` chỉ thêm importer, không đổi phiên bản |
| `project-knowledge/project-structure.md` | Đánh dấu `notification/` đã có | |

### 3.3 Phần chép từ template (không giải thích lại)

`src/common/`, `src/messaging/`, `src/health/`, `src/redis/`, `src/storage/`, `src/database/{data-source,database.module,database.health,transformers}.ts`, `src/config/` (trừ `feature-flags.ts`), `src/main.ts`, `app.setup.ts`, `swagger.setup.ts`, `scripts/ensure-env.mjs`, `test/helpers/`, các `*.e2e-spec.ts`, `messaging.infra-spec.ts`, `storage.infra-spec.ts`: giống hệt `services/_template-nest` lúc chép (`develop` `68ba890`) — xem `guides/RE_Template_Code_Walkthrough.md`. Đã xóa module mẫu (`src/example/`, entity + migration mẫu, `test/example.e2e-spec.ts`). `RedisModule`, `StorageModule` có trong code nhưng không bật (không đặt biến).

### 3.4 Test

| Tầng | File | Kết quả (2026-11-30) |
|---|---|---|
| `test` | 3 spec của `src/notification/` + spec template | 29/29 phần notification; cả gói 178/181 trên bản sao Linux (3 = `env.bootstrap.spec.ts`, lỗi môi trường, tech-debt #18) |
| `test:e2e` | e2e của template | 116/116 |
| `test:infra` | `notifications.infra-spec.ts` (15 ca: test 2 giao trùng, 2 người nhận, ADMIN; lớp chống trùng 2; payload hỏng → DLQ; test 4, 5, 6; 401, 400; số truy vấn) + messaging, storage | Máy A, hạ tầng thật: 28/28 |
| Kiểm chứng compose | `re-notification` log "Bắt đầu nhận event" 18 loại; trang `scripts/notification-test-ui/` (local, không commit) chạy lịch xem → đặt cọc → thanh toán giả → bàn giao → nhận phòng → lệnh rút | DB: `VIEWING_REQUESTED` 3, `VIEWING_RESPONDED` 1, `VIEWING_CANCELLED` 1, `DEPOSIT_CREATED` 1, `DEPOSIT_PAID` 1, `DEPOSIT_HANDED_OVER` 1, `DEPOSIT_RELEASED` 2, `WITHDRAWAL_REQUESTED` 1 (ADMIN) — khớp kỳ vọng |

## 4. Quyết định không hiển nhiên

| Quyết định | Lý do | Phương án đã loại | Căn cứ |
|---|---|---|---|
| Ghi thông báo bằng `manager` của consumer, cùng transaction với `processed_events` | Lỗi giữa chừng thì rollback cả hai, message giao lại; không có trạng thái "đã đánh dấu xử lý nhưng chưa có thông báo" | Ghi bằng repository riêng sau khi consumer commit (mất thông báo nếu chết giữa hai bước) | `RE.MESSAGING`, ADR-0006 |
| Hai lớp chống trùng: `processed_events` + `UNIQUE`/index một phần với `ON CONFLICT DO NOTHING` | Dòng `processed_events` mất (dọn tay, khôi phục) thì giao lại vẫn không trùng; `ON CONFLICT` không làm handler lỗi → không retry → không vào DLQ oan | Bắt lỗi `23505` rồi ném (thành retry → DLQ) | `API_Spec.md §6` "lớp chống trùng thứ hai", US07 |
| Index một phần cho thông báo theo vai trò | `UNIQUE (source_event_id, user_id)` không chặn hai dòng `user_id NULL` (NULL khác nhau) | Một cột giả cho admin | `API_Spec.md §6` |
| Quản trị viên nhận **một** thông báo theo vai trò, không nhân bản cho từng admin | Notification không có danh sách admin (thuộc identity); một admin xử lý thì cả nhóm thấy đã đọc | Gọi identity lấy danh sách admin (lời gọi đồng bộ mới, ADR-0005) | Chốt 2026-11-16 (`API_Spec.md §2`) |
| `renderNotifications` là hàm thuần, payload test lấy từ `contracts/events/examples` | Test nhanh, không cần DB; mẫu luôn chạy trên đúng hình dạng sự kiện bên phát gửi | Dựng payload tay trong test (lệch hợp đồng mà không biết) | ADR-0012 |
| Payload thiếu người nhận → `NonRetryableEventError` | Thử lại 3 lần cũng vô ích, đẩy DLQ ngay để người phụ trách xem | Bỏ qua lặng lẽ (mất dấu lỗi) | `RE.MESSAGING §2`; kiểm schema đầy đủ ở T4.3 |
| Đánh dấu đã đọc: `UPDATE … AND read_at IS NULL RETURNING`, 0 dòng → `SELECT` | Gọi lại không đổi `read_at` (idempotent); 1 truy vấn cho đường thường | `SELECT` rồi `UPDATE` (luôn 2 truy vấn, có khe đua) | `Processing_Flow.md §3`, test 5 |
| Thông báo của người khác trả `404`, không `403` | Không cho dò id thông báo của người khác | `403 FORBIDDEN` | BR-19, chốt 2026-11-16 |
| T4.2 không đẩy WebSocket | Template chưa có móc sau commit; `RealtimeGateway` dùng chung với chat | Đẩy trong transaction (client thấy thông báo chưa commit) | C35 → T4.4a |
| `deepLink` là đường dẫn giao diện, không phải API | Client mở thẳng trang; không lộ đường dẫn nội bộ | Trả `/api/v1/...` | C36, `API_Spec.md §2` |
| Không gọi identity lấy tên người dùng cho nội dung | Payload không có tên tin, tên người; gọi đồng bộ trong consumer làm chậm và kéo phụ thuộc | Bản chụp tên trong notification (chat làm `user_snapshots`) | ADR-0005 |

## 5. Câu hỏi vấn đáp

| Câu hỏi | Trả lời ngắn | Xem thêm |
|---|---|---|
| Notification dừng thì đặt cọc có bị ảnh hưởng không? | Không. Rental, payment ghi sự kiện vào outbox của họ và trả kết quả ngay; message nằm chờ trong queue, notification bật lại thì xử lý bù | NFR08, T4.3 |
| RabbitMQ giao một sự kiện hai lần thì sao? | `processed_events` chặn lần hai trong cùng transaction; nếu dòng đó mất, `UNIQUE` + `ON CONFLICT DO NOTHING` chặn tiếp | Test 2, "lớp chống trùng thứ hai" |
| Vì sao một số thông báo không có `user_id`? | Thông báo gửi theo vai trò `ADMIN`: một dòng cho cả nhóm quản trị viên, ADMIN thấy qua JWT `roles` | `API_Spec.md §2` |
| Người A đoán được id thông báo của B thì đọc được không? | Không. Mọi truy vấn lọc theo `user_id = sub` (hoặc vai trò ADMIN); không khớp → `404` như không tồn tại | BR-19, test 4 |
| Thêm một loại sự kiện mới thì sửa những đâu? | Schema + ví dụ ở `contracts/events/`; binding đã phủ `<miền>.*`; thêm một dòng `TEMPLATES` — test 1 đỏ nếu quên vì so danh sách loại với thư mục ví dụ | `message-templates.spec.ts` |
| Payload sai thì message đi đâu? | `NonRetryableEventError` → consumer `nack` không requeue → `notification.events.dlq` (header `x-death`) | `RE.MESSAGING §2`, E9 |
| Danh sách tốn mấy truy vấn? | ≤ 2 (`count` + `data`); trang đầu ít hơn `pageSize` thì TypeORM bỏ `count` → 1. Index `ix_notifications_user (user_id, created_at DESC)` phục vụ sắp xếp | Infra test "số truy vấn" |
| Vì sao không gửi email thông báo? | Ngoài phạm vi (X3); chỉ OTP, quên mật khẩu đi email | `API_Spec.md §7` |

## 6. Hạn chế đã biết

| Hạn chế | Ảnh hưởng | Hướng xử lý |
|---|---|---|
| Chưa đẩy WebSocket | Client phải tải lại danh sách mới thấy thông báo mới | T4.4a (C35) |
| Chưa kiểm schema đầy đủ của payload (chỉ kiểm id người nhận) | Trường khác sai kiểu vẫn qua, nội dung có thể hiện `undefined` | T4.3 (test 3) |
| `test:infra` của service khác phát sự kiện thật lên broker dev → dồn vào `notification.events` | Chạy notification sau đó sinh thông báo rác cho user giả | tech-debt #30: purge trước kiểm chứng; vhost riêng cho test (T4.3) |
| Không có "đánh dấu tất cả đã đọc", không xóa thông báo | Hộp thư dài dần | Ngoài thiết kế v1.2 |
| Nội dung chung chung, không có tên tin | Người dùng phải mở `deepLink` để biết tin nào | Thêm `listingTitle` vào payload sự kiện (đổi hợp đồng, ADR-0012) nếu cần |
| `toBoolean` của query `unread` chép từ listing (2 nơi) | Trùng nhỏ | Đưa vào template nếu có nơi thứ ba |
