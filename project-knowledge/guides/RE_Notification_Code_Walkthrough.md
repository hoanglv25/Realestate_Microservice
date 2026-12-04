# Giải thích code — notification

> Đọc khi: cần hiểu code của notification để sửa tiếp (gắn chat T4.4b vào `RealtimeGateway`, thêm loại thông báo), review, hoặc chuẩn bị vấn đáp.

| | |
|---|---|
| **Chủ sở hữu / Cập nhật** | hoang.lv — 2026-12-01 (T4.2: consumer 18 loại sự kiện, 2 route thông báo; T4.3: kiểm payload, dừng/bật lại, DLQ, vhost test; T4.4a: đẩy WebSocket sau commit, `RealtimeGateway`); Đỗ Trung Thông — 2026-12-01 (T4.4b: chat 4 route, `user_snapshots`, đẩy `message` qua `RealtimeGateway`); 2026-12-02 (RE.CHAT v1.3: đang nhập, đã xem, online — `ChatGateway` dùng chung `/ws`); hoang.lv — 2026-12-02 (RE.CHAT v1.5: id không phân biệt hoa thường, kiểm quyền `typing` có nhớ và giới hạn — sửa B1, B2 sau PR #54); Đỗ Trung Thành — 2026-12-04 (trả phòng `RE.DEPOSIT_LIFECYCLE` v1.4: `MOVE_OUT_REQUESTED` gửi chủ trọ, `MOVED_OUT` gửi người thuê; tổng 27 loại kể cả 5 sự kiện bảo trì) |
| **Thành phần** | `services/notification/` (cổng 3005); phần chép từ `services/_template-nest/` ghi ở §3.3 |
| **Task** | `T4.2`, `T4.3`, `T4.4a`, `T4.4b` (`implementation/PHASE-4.md`); C35, C36, C37, C38, C39, C40 (`van-de-can-quyet-dinh.md`) |
| **Thiết kế** | `design/NOTIFICATION/RE.NOTIFICATION/` (v1.4), `design/NOTIFICATION/RE.CHAT/` §3 (v1.2, WebSocket), `design/SHARED/RE.MESSAGING/` (v1.3, móc sau commit), ADR-0006, ADR-0008 |
| **Commit / PR** | T4.2: PR #49 (`19855c2`). T4.3: PR #50 (`d74dbe0`). T4.4a: PR #51 (`43d066c`). T4.4b: nhánh `feature/T4.4b-chat` (C, chưa PR) |

## 1. Luồng chung

Notification **không quyết định kết quả nghiệp vụ**: nó chỉ nghe sự kiện mà identity, rental, payment đã ghi vào outbox của họ. Queue `notification.events` bind `identity.*`, `rental.*`, `payment.*` (`infra/rabbitmq/definitions.json`). `EventConsumer` của template nhận message, mở **một transaction**: `INSERT processed_events(event_id)` (đã có → bỏ qua, chống trùng lớp 1), rồi gọi handler đã đăng ký cho `eventType`. `DomainEventsHandler` đăng ký **một** handler cho mỗi loại trong 27 loại; handler gọi hàm thuần `renderNotifications(event)` — trước hết `checkPayload` (T4.3, `payload-rules.ts`) kiểm các trường sẽ dùng — (người nhận, `type`, tiêu đề, nội dung, `data.deepLink` theo `API_Spec.md §2`) rồi `NotificationService.createMany` ghi **một `INSERT` nhiều dòng `ON CONFLICT DO NOTHING`** bằng `manager` của consumer (chống trùng lớp 2). Commit cả hai → ack. Payload sai quy tắc (thiếu id, UUID sai, `amountVnd` không phải số nguyên ≥ 1, `reason`/`trigger` lạ) hoặc loại lạ → `NonRetryableEventError` → `notification.events.dlq` ngay, không thử lại; trường lạ được bỏ qua. Lỗi tạm thời (DB) → consumer thử lại 3 lần (200/400/800 ms) rồi mới DLQ. Notification dừng → sự kiện nằm chờ trong queue (durable), bật lại thì xử lý bù.

Người dùng đọc qua gateway: `GET /api/v1/notifications` (của mình; ADMIN thấy thêm thông báo gửi theo vai trò), `PATCH /api/v1/notifications/:id/read` (idempotent; của người khác → `404`).

**Đẩy tức thì (T4.4a).** Client mở Socket.IO tới gateway `ws://<gateway>/ws` (chỉ transport `websocket`, `auth.token` = access token). Gateway chỉ chuyển tiếp **upgrade** sang notification (không qua `AccessGuard`), nên notification tự kiểm token ở **bước bắt tay**: middleware của `RealtimeGateway` gọi `JwtTokenVerifier.verify` (cùng bộ kiểm của REST); sai → client nhận `connect_error` với `data.code` = `AUTH_TOKEN_MISSING` / `AUTH_TOKEN_INVALID` / `AUTH_TOKEN_EXPIRED`. Đúng → `handleConnection` cho socket vào phòng `user:<sub>` (admin vào thêm `role:ADMIN`). Khi có sự kiện: `createMany` trả **các dòng vừa chèn** (`INSERT … RETURNING *`), handler **không đẩy ngay** mà trả về một hàm `AfterCommit`; `EventConsumer` (template) chỉ gọi hàm đó **sau khi transaction commit** và sự kiện không trùng → `RealtimeGateway.emitNotifications` gửi sự kiện `notification` (dữ liệu `NotificationDto`, giống phần tử của route 1) tới đúng phòng. Rollback (payload sai → DLQ), trùng, hoặc không chèn dòng mới → không đẩy gì. Đẩy lỗi chỉ log `warn`, không đổi ack: client vẫn tải lại được qua route 1.

**Nhắn tin (T4.4b).** Code ở `src/chat/`, dùng chung `RealtimeGateway` (không có gateway riêng, không `@SubscribeMessage`). Gửi tin chỉ qua REST: `POST /api/v1/conversations/:id/messages` → `assertCanRead` (1 truy vấn, trả luôn danh sách người tham gia) → transaction `INSERT messages` + `UPDATE conversations` tin cuối (quản trị viên trả lời `SUPPORT` lần đầu: thêm vào `conversation_participants`) → commit → `emitToRoom` sự kiện `message` tới phòng `user:<id>` của từng người tham gia, tin `SUPPORT` thêm `role:ADMIN` (`messageRooms`, C40 đề xuất (a), chờ chốt). Socket rớt thì tin vẫn trong DB, client tải lại bằng route 3. Mở hội thoại (route 1) khóa `pg_advisory_xact_lock` theo cặp + tin để hai lời mở đồng thời chỉ ra một hội thoại. Tên hiển thị lấy từ `user_snapshots`, do `DomainEventsHandler` ghi khi nhận `identity.registered` (cùng transaction với thông báo chào mừng, C36).

**Đang nhập, đã xem, online (RE.CHAT v1.3).** `ChatGateway` (`src/chat/realtime/`) khai báo `@WebSocketGateway` cùng `path: '/ws'` và cùng cổng với `RealtimeGateway`, nên NestJS dùng chung MỘT server Socket.IO: vẫn một kết nối mỗi tab, middleware kiểm token của T4.4a đã gắn `socket.data.user`, phòng `user:`/`role:ADMIN` vẫn do T4.4a join; `RealtimeGateway` không bị sửa. Client gửi được duy nhất `typing` `{ conversationId, isTyping }`: kiểm dạng (id về chữ thường) → hội thoại đã nhớ trong `socket.data.readable` thì lấy luôn phòng nhận, chưa nhớ thì `allowLookup` (tối đa 5 lần tra/giây mỗi socket) → `assertCanRead` (người ngoài bị bỏ qua lặng lẽ) → nhớ (tối đa 100) → chặn spam (`true` tối đa 1 lần/giây/hội thoại; `false` luôn qua; mốc chỉ ghi sau khi qua kiểm quyền, v1.5) → `socket.to(phòng người còn lại)`; không ghi DB. Đã xem: cột `conversation_participants.last_read_at` (migration `1739000000000`); gửi tin thì người gửi đọc tới tin của mình; route 5 `POST …/:id/read` đặt `GREATEST(cũ, now())` rồi đẩy `read`; route 2 trả `lastReadAt` từng người và `unreadCount` (tính bằng subquery trong truy vấn trang, vẫn 3 truy vấn). Online: `PresenceService` đếm socket mỗi người trong bộ nhớ; chuyển 0 ↔ 1 socket thì `ChatGateway` đẩy `presence` tới `user:` của người cùng hội thoại (1 truy vấn `partnersOf`).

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
    H->>DB: INSERT notifications … ON CONFLICT DO NOTHING RETURNING *
    H-->>C: return () => realtime.emitNotifications(rows)
    C->>DB: COMMIT
    C->>U: (sau commit) emit 'notification' tới user:<id> / role:ADMIN qua /ws
    C->>MQ: ack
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
│  │  ├─ events/payload-rules.ts (+ .spec.ts)   # T4.3
│  │  ├─ realtime/realtime.gateway.ts (+ .spec.ts)   # T4.4a: Socket.IO /ws
│  │  ├─ entities/notification.entity.ts
│  │  ├─ dto/notification.dto.ts
│  │  └─ errors/notification.errors.ts
│  ├─ chat/                                 # T4.4b: nhắn tin
│  │  ├─ chat.module.ts
│  │  ├─ controllers/conversations.controller.ts
│  │  ├─ services/conversation.service.ts, message.service.ts, presence.service.ts (+ .spec.ts)
│  │  ├─ realtime/chat.gateway.ts               # v1.3: typing, online/offline (dùng chung /ws)
│  │  ├─ domain/chat-rules.ts (+ .spec.ts)
│  │  ├─ events/user-snapshots.ts (+ .spec.ts)
│  │  ├─ entities/ (conversation, conversation-participant, message, user-snapshot)
│  │  ├─ dto/chat.dto.ts
│  │  └─ errors/chat.errors.ts
│  ├─ database/migrations/
│  │  ├─ 1730000000001-create-messaging-tables.ts   # chép template
│  │  ├─ 1737000000000-create-notifications.ts      # T4.2
│  │  ├─ 1738000000000-create-chat.ts               # T4.4b
│  │  └─ 1739000000000-chat-last-read.ts            # v1.3: đã xem
│  ├─ config/feature-flags.ts                # + isNotificationEnabled
│  ├─ app.module.ts                          # + NotificationModule, ChatModule
│  └─ common/ messaging/ health/ redis/ storage/ scripts/ …   # chép template (§3.3)
├─ test/
│  ├─ notifications.infra-spec.ts            # T4.2: test 2, 4, 5, 6 + số truy vấn; T4.3: test 3
│  ├─ notification-broker.infra-spec.ts      # T4.3: test 7, E9 với RabbitMQ thật
│  ├─ realtime.infra-spec.ts                 # T4.4a: client socket.io-client thật, Postgres thật
│  ├─ chat.infra-spec.ts                     # T4.4b: test 1–5 RE.CHAT §3, SUPPORT, số truy vấn
│  ├─ setup-infra-env.ts                     # NOTIFICATION_DB_*; vhost test (C38)
│  └─ *.e2e-spec.ts, messaging/storage.infra-spec.ts, helpers/   # chép template
├─ .env.example  README.md  Dockerfile  Dockerfile.dockerignore  package.json  tsconfig*.json  nest-cli.json
```

## 3. Chức năng từng file

### 3.1 Phần riêng của notification (`src/notification/`)

| File | Làm gì | Gọi tới / được gọi bởi | Ghi chú |
|---|---|---|---|
| `notification.module.ts` | Gom entity, controller, service, handler, `RealtimeGateway` | Nạp ở `app.module.ts` khi `isNotificationEnabled()` | `EventHandlerRegistry`, `JwtTokenVerifier` đến từ module global của template; export `NotificationService`, `RealtimeGateway` cho chat (T4.4b) |
| `events/message-templates.ts` | Hàm thuần `renderNotifications(event)` → `NotificationDraft[]`; bảng `TEMPLATES` 27 loại (v1.4 thêm `rental.move-out-requested` → chủ trọ `/landlord/rooms?id=:listingId` (trang Sản phẩm), `rental.moved-out` → người thuê `/my-properties`); `HANDLED_EVENT_TYPES` | Được `DomainEventsHandler` gọi | Người nhận theo `API_Spec.md §2`: `viewing-cancelled` theo `reason`; `deposit-released` 2 người; `late-payment-credited` người thuê + `ADMIN`; `withdrawal-requested` chỉ `ADMIN`. `need()` ném `NonRetryableEventError` khi thiếu id người nhận. Tiền định dạng `Intl.NumberFormat('vi-VN')` + ` đ`. Gọi `checkPayload` đầu `renderNotifications` (T4.3); `need` chỉ còn đọc id đã kiểm. `data` chỉ chép id tài nguyên (`depositId`, `listingId`, `viewingId`, `withdrawalId`, `refundRequestId`) + `deepLink`, không chép id người dùng |
| `events/domain-events.handler.ts` | `onModuleInit` đăng ký handler cho 18 `eventType`; `onEvent` = render + `createMany(manager, drafts, eventId)`; có dòng mới → trả `AfterCommit` `() => realtime.emitNotifications(created)`, không có → `undefined` | `EventHandlerRegistry` (template) → `EventConsumer` gọi | Registry chỉ nhận **một** handler mỗi loại: `identity.registered` gọi thêm `upsertUserSnapshot(manager, payload)` của chat (T4.4b) trước khi ghi thông báo, không đăng ký handler thứ hai (C36). Không gọi `emit` trong transaction: client sẽ thấy thông báo chưa commit |
| `services/notification.service.ts` | `createMany` (một `INSERT` nhiều dòng `orIgnore` + `RETURNING *`, trả `Notification[]` chỉ gồm dòng **mới**, T4.4a), `list` (`findAndCount`, `where` là mảng OR), `markRead` (`UPDATE … RETURNING`, 0 dòng → `SELECT` phân biệt "đã đọc" với "không có") | Handler, controller | Quyền: `user_id = sub` hoặc (`roles` có `ADMIN` và `recipient_role = 'ADMIN'`). `fromRow` đổi dòng thô snake_case sang entity |
| `controllers/notifications.controller.ts` | `GET /notifications`, `PATCH /notifications/:id/read` | `NotificationService` | Không `@Roles`: mọi vai đã đăng nhập (`JwtAuthGuard` toàn cục). `createUuidParamPipe('id')` → `400` khi id sai dạng |
| `entities/notification.entity.ts` | Bảng `notifications` | TypeORM | `data` `jsonb` (ADR-0008); `userId` null khi gửi theo vai trò |
| `dto/notification.dto.ts` | `ListNotificationsQuery` (kế thừa `PageQueryDto`, `unread` true/false), `NotificationDto.from` | Controller, service | Danh sách trắng: không lộ `user_id`, `recipient_role`, `source_event_id` |
| `errors/notification.errors.ts` | `NOTIFICATION_NOT_FOUND` (404) | Service | Một mã cho "không có" và "của người khác" (BR-19) |
| `realtime/realtime.gateway.ts` (T4.4a) | `@WebSocketGateway({ path: '/ws', transports: ['websocket'] })`. `afterInit` → `server.use` middleware bắt tay: đọc `handshake.auth.token` → `JwtTokenVerifier.verify` → `socket.data.user`; lỗi → `next(Error)` có `data.code` (mã AppException; lỗi lạ → `AUTH_TOKEN_INVALID`, không lộ chi tiết). `handleConnection` join `user:<sub>` (+ `role:ADMIN`) đồng bộ; không có user → `disconnect(true)`. `emitNotifications(rows)` → `emitToRoom(user:<id> \| role:<role>, 'notification', NotificationDto.from(row))`; `emitToRoom` bắt lỗi → `warn` | `DomainEventsHandler` (qua `AfterCommit`); chat (T4.4b) dùng `emitToRoom(user:<id> \| role:ADMIN, 'message', …)` (C40 chờ chốt) | `userRoom`, `roleRoom` export để chat dùng chung tên phòng. Không có `@SubscribeMessage`: server không nhận gì từ client (gửi tin qua REST, `RE.CHAT §3`). Phòng nằm trong bộ nhớ → chỉ đúng với một instance |
| `realtime/realtime.gateway.spec.ts` | 9 ca: thiếu token, token sai (mã của verifier giữ nguyên), lỗi lạ → `AUTH_TOKEN_INVALID` không lộ chi tiết, token đúng gắn user; người thường 1 phòng, admin 2 phòng, không có user → ngắt; emit đúng phòng + đúng `NotificationDto`; emit lỗi → `warn`, dòng sau vẫn gửi | | Server, socket giả |
| `events/payload-rules.ts` | `PAYLOAD_RULES` 27 loại (`uuid`, `text`, `positiveInt`, `enum`) chỉ cho trường mẫu thông báo dùng; `checkPayload` gom mọi lỗi rồi ném `NonRetryableEventError` | Được `renderNotifications` gọi | T4.3, C37: không dùng `ajv`/schema lúc chạy; trường lạ bỏ qua; `isUUID` của `class-validator` |
| `events/payload-rules.spec.ts` | Test 3 — đủ 27 loại, mọi ví dụ qua, **đối chiếu từng quy tắc với `contracts/events/*.schema.json`** (`required`, cùng kiểu, `enum` ⊆ hợp đồng), dữ liệu sai trượt, gom lỗi, trường lạ qua | | Hợp đồng đổi mà quên sửa quy tắc → đỏ trong CI |
| `events/message-templates.spec.ts` | Test 1 — 27 loại lấy payload từ `contracts/events/examples`, danh sách loại khớp thư mục ví dụ, `reason = TENANT`, `data`, VND, thiếu người nhận, loại lạ | | Thêm sự kiện mới vào `contracts/` mà quên mẫu → test đỏ |
| `events/domain-events.handler.spec.ts` | Đăng ký đủ 27 loại; ghi bằng `manager` của consumer, `eventId` làm `source_event_id`; trả `AfterCommit` đẩy đúng các dòng vừa chèn (chưa đẩy khi còn trong transaction); không có dòng mới → `undefined` | | |
| `services/notification.service.spec.ts` | Điều kiện `where` (người thường, ADMIN, `unread`), `markRead` 404 | | |

### 3.1b Chat (`src/chat/`, T4.4b)

| File | Làm gì | Gọi tới / được gọi bởi | Ghi chú |
|---|---|---|---|
| `chat.module.ts` | Gom 4 entity, controller, 2 service; import `NotificationModule` để lấy `RealtimeGateway` | Nạp ở `app.module.ts` cùng `NotificationModule` (cùng cờ `isNotificationEnabled`) | Không có provider nghe sự kiện: `user_snapshots` ghi qua `DomainEventsHandler` |
| `controllers/conversations.controller.ts` | Route 1–4 `/api/v1/conversations` | 2 service | Route 1 trả `201` khi tạo, `200` khi đã có (`@Res({ passthrough: true })` giữ envelope). Người gọi luôn là `sub` của JWT |
| `services/conversation.service.ts` | `open` (route 1), `listMine` (route 2), `assertCanRead` | Controller, `MessageService` | SQL viết tay để đếm truy vấn. `open`: khóa advisory theo `openLockKey`, tìm hội thoại cũ rồi mới chèn; `SUPPORT` của người thường dùng lại hội thoại cũ, admin mở thì tạo mới. `listMine` 3 truy vấn (đếm, trang, người tham gia + tên). `assertCanRead` 1 truy vấn, trả `participantIds` |
| `services/message.service.ts` | `list` (route 3, 2 truy vấn: kiểm quyền, trang kèm `COUNT(*) OVER ()`), `send` (route 4, 3 truy vấn; +1 khi admin trả lời `SUPPORT` lần đầu) | Controller → `RealtimeGateway.emitToRoom` sau commit | Emit lỗi không làm hỏng response (gateway tự `warn`) |
| `domain/chat-rules.ts` | Hàm thuần: `openLockKey`, `toPreview` (cắt 200 ký tự theo code point), `canRead` (người tham gia; admin đọc mọi `SUPPORT`), `messageRooms` (`user:<id>` từng người, bỏ trùng; `SUPPORT` + `role:ADMIN`) | Hai service | `messageRooms` là chỗ duy nhất phải đổi khi A chốt C40 |
| `events/user-snapshots.ts` | `upsertUserSnapshot(manager, { userId, fullName, role })`: `INSERT … ON CONFLICT (user_id) DO UPDATE` | `DomainEventsHandler.onEvent` khi `identity.registered` | Hàm thuần, không phải provider → không có vòng phụ thuộc `NotificationModule` ⇄ `ChatModule` |
| `entities/*.entity.ts` | 4 bảng của migration `1738000000000` | TypeORM `autoLoadEntities` | Service không dùng repository, entity chỉ để khai báo bảng |
| `dto/chat.dto.ts` | `OpenConversationDto` (`participantId` bắt buộc khi `TENANT_LANDLORD`; `participantId`, `listingId` về chữ thường trước khi kiểm, v1.5), `SendMessageDto` (trim, 1–2000 ký tự), `ListChatQuery`, DTO trả về | Controller, service | Thiếu bản chụp tên → `"Người dùng"` |
| `errors/chat.errors.ts` | `NOTIFICATION_CONVERSATION_NOT_FOUND` 404, `NOTIFICATION_CONVERSATION_FORBIDDEN` 403, `NOTIFICATION_SELF_CONVERSATION` 400 | Service | Đúng catalog `RE.CHAT §2` |
| `realtime/chat.gateway.ts` (v1.3) | `emit(rooms[], event, data)`: mọi sự kiện chat (`message`, `read`, `presence`) gửi MỘT lần tới nhiều phòng qua server chung (`@WebSocketServer`), Socket.IO tự bỏ trùng — admin đã tham gia `SUPPORT` (ở cả `user:` và `role:ADMIN`) nhận một lần. `@SubscribeMessage('typing')` → `parseTyping` → phòng nhớ trong `socket.data.readable` hoặc `allowLookup` + `assertCanRead` + `rememberReadable` → `allowTyping` → `socket.to(rooms).emit('typing')` (v1.5); `handleConnection`/`handleDisconnect` → `PresenceService` → `announce` (`presence` tới `user:` của `partnersOf`) | Socket.IO (server chung với `RealtimeGateway`) | Lỗi quyền/dữ liệu sai → bỏ qua, không trả lỗi cho client; `announce` lỗi chỉ `warn` |
| `services/presence.service.ts` (v1.3) | `connect`/`disconnect` trả `true` khi chuyển 0 ↔ 1; `isOnline`, `lastSeenAt` | `ChatGateway`, `ConversationService.participantsOf` | Trong bộ nhớ, một instance |
| `MessageService.markRead` (v1.3, v1.4) | Route 5: `assertCanRead` → `INSERT … ON CONFLICT DO UPDATE SET last_read_at = GREATEST(…) RETURNING` → đẩy `read` | Controller | v1.4: admin chưa tham gia `SUPPORT` được thêm vào người tham gia khi mở (không phải trả lời mới hết chưa đọc). TypeORM trả mảng dòng cho `INSERT … RETURNING` nhưng `[dòng[], số dòng]` cho `UPDATE … RETURNING` |
| `events/payload-rules.ts` (sửa, T4.4b) | `identity.registered` kiểm thêm `role` ∈ `TENANT`/`LANDLORD`/`ADMIN` | `renderNotifications` | Chat dùng `role`; test đối chiếu schema tự kiểm `enum` ⊆ hợp đồng |

### 3.2 Cấu hình, database, triển khai

| File | Làm gì | Ghi chú |
|---|---|---|
| `src/database/migrations/1737000000000-create-notifications.ts` | DDL `API_Spec.md §6`: bảng, `CHECK` vai trò và người nhận, `UNIQUE (source_event_id, user_id)`, index một phần `uq_notifications_role_event`, `ix_notifications_role`, `ix_notifications_user`, `ix_notifications_unread` | Chạy tay: `pnpm --filter @realestate/notification migration:run` (`migrationsRun: false` như mọi service). Chat dùng mốc lớn hơn (`1738…`) |
| `src/database/migrations/1738000000000-create-chat.ts` (T4.4b) | DDL `RE.CHAT/API_Spec.md §4`: `conversations` (`CHECK` loại), `conversation_participants` (khóa chính cặp, `ix_participants_user`), `messages` (`ix_messages_conversation (conversation_id, created_at DESC)`), `user_snapshots` | `user_id`, `sender_id`, `listing_id` không khóa ngoại (ADR-0005). DB dev đã chạy bản chat cũ (migration `CreateChatTables1737000000000`) thì phải dựng lại `notification_db` trước khi chạy |
| `src/database/migrations/1730000000001-create-messaging-tables.ts` | `outbox_events`, `processed_events` | Chép template; `processed_events` là lớp chống trùng 1 |
| `src/config/feature-flags.ts` | `isNotificationEnabled = isMessagingEnabled()` (cần `RABBITMQ_URL` + `DATABASE_URL`) | Thiếu → module không nạp, route `404`, e2e của template vẫn chạy |
| `src/app.module.ts` | Nạp `NotificationModule` theo cờ, trước `DatabaseModule` | Như `RentalModule` ở rental |
| `.env.example` | `DATABASE_URL` (`notification_user`), `RABBITMQ_URL`, `RABBITMQ_QUEUE=notification.events`, JWT khóa công khai | Không Redis, S3, `/internal` |
| `infra/compose/docker-compose.yml` (khối `notification`) | Profile `apps`, `re-notification`, không publish cổng, phụ thuộc postgres, rabbitmq, rabbitmq-init | Gateway đã có `INTERNAL_NOTIFICATION_URL` và route `/api/v1/notifications/*` từ T1.2 |
| `infra/compose/docker-compose.yml` (`rabbitmq-init`, T4.3) | Sau khi nạp topology cho vhost dev: tạo vhost `RABBITMQ_TEST_VHOST` (mặc định `realestate_test`), cấp quyền `RABBITMQ_USER`, nạp cùng `definitions.json` (đổi `"vhost": "/"` bằng `sed`), policy `test-max-length` (1000 message/queue) | C38, tech-debt #30; chạy lại an toàn (PUT/POST idempotent) |
| `test/setup-infra-env.ts` (template + 6 service, T4.3) | `RABBITMQ_URL` của test trỏ vhost `RABBITMQ_TEST_VHOST` thay `RABBITMQ_VHOST` | Test không bao giờ phát sự kiện vào vhost dev |
| `infra/scripts/check-infra.ps1`, `.sh`, `.env.example` (T4.3) | Kiểm vhost test tồn tại và có cùng queue; biến `RABBITMQ_TEST_VHOST` | `infra:check` 27 mục |
| `.github/workflows/ci.yml` | Thêm `notification` vào ma trận `test` (`test`, `test:e2e`) | `test:infra` không chạy trong CI (như mọi service) |
| `package.json`, `pnpm-lock.yaml` (T4.4a) | Thêm `@nestjs/websockets`, `@nestjs/platform-socket.io` 11.2.8 (cùng phiên bản `@nestjs/core`), `socket.io` 4.8.3 (để import kiểu `Server`, `Socket`; đúng bản `platform-socket.io` kéo theo — pnpm không cho import gói gián tiếp), `socket.io-client` 4.8.4 (dev, cho test) | Lockfile đổi khóa peer của `@nestjs/core` ở các importer khác (`@nestjs/websockets` là peer tùy chọn), phiên bản không đổi |
| `Dockerfile`, `package.json`, `README.md` | Đổi tên từ template (`@realestate/notification`, `services/notification`, cổng 3005) | `pnpm-lock.yaml` chỉ thêm importer, không đổi phiên bản |
| `project-knowledge/project-structure.md` | Đánh dấu `notification/` đã có | |

### 3.3 Phần chép từ template (không giải thích lại)

`src/common/`, `src/messaging/`, `src/health/`, `src/redis/`, `src/storage/`, `src/database/{data-source,database.module,database.health,transformers}.ts`, `src/config/` (trừ `feature-flags.ts`), `src/main.ts`, `app.setup.ts`, `swagger.setup.ts`, `scripts/ensure-env.mjs`, `test/helpers/`, các `*.e2e-spec.ts`, `messaging.infra-spec.ts`, `storage.infra-spec.ts`: giống hệt `services/_template-nest` lúc chép (`develop` `68ba890`) — xem `guides/RE_Template_Code_Walkthrough.md`. T4.4a: `src/messaging/{event-handler.registry,event.consumer}.ts` (+ spec) chép lại từ template sau khi thêm móc `AfterCommit` (6 service giống hệt template). Đã xóa module mẫu (`src/example/`, entity + migration mẫu, `test/example.e2e-spec.ts`). `RedisModule`, `StorageModule` có trong code nhưng không bật (không đặt biến).

### 3.4 Test

| Tầng | File | Kết quả (2026-11-30) |
|---|---|---|
| `test` | 4 spec của `src/notification/` + spec template | T4.3: 79/79 phần notification (payload-rules 50); T4.2: 29/29; cả gói 178/181 trên bản sao Linux (3 = `env.bootstrap.spec.ts`, lỗi môi trường, tech-debt #18) |
| `test:e2e` | e2e của template | 116/116 |
| `test` (T4.4a) | + `realtime.gateway.spec.ts` (9), `domain-events.handler.spec.ts` (+2), `event.consumer.spec.ts` (+6, móc sau commit) | Máy A 2026-12-01: notification 248/248; 7 gói 2662/2662 |
| `test` (T4.4b) | + `chat-rules.spec.ts` (7), `user-snapshots.spec.ts` (1), `domain-events.handler.spec.ts` (+2: ghi bản chụp cùng `manager`; sự kiện khác không đụng `user_snapshots`) | Máy C 2026-12-01: notification 258/258; `test:e2e` 116/116 |
| `test`, `test:infra` (v1.3) | + `chat-rules.spec.ts` (`parseTyping`, `allowTyping`), `presence.service.spec.ts` (3). `chat.infra-spec.ts` +3: test 6 typing (người còn lại nhận, người ngoài/dữ liệu sai bị bỏ qua, dồn dập 1 lần, `false` luôn qua, người gõ không nhận lại), test 7 đã xem (route 5 `200`, 2 truy vấn, `read` tới bên kia, `unreadCount`, `lastReadAt`, người ngoài `403`), test 8 online (tab đầu báo, tab hai không báo lại, tab cuối đóng báo offline, route 2 `online`). Gửi tin 4 truy vấn (+ đã đọc của người gửi) | Máy C 2026-12-02: unit 263/263, e2e 116/116, infra 53/53 (chat 13/13); qua gateway 8080 với 3 tài khoản seed: 11/11 |
| `test`, `test:infra` (v1.5, B1 B2) | + `chat-rules.spec.ts` (+3: `parseTyping` chữ hoa, `allowLookup`, `rememberReadable`), `chat.dto.spec.ts` (2, id chữ hoa → chữ thường, không phải UUID vẫn lỗi), `chat.gateway.spec.ts` (4: 20 UUID ngẫu nhiên → 5 lần tra, hội thoại thật tra 1 lần, hết lượt vẫn chuyển tiếp hội thoại đã nhớ, không ghi mốc khi bị chặn). `chat.infra-spec.ts` +2: test 9 (id mình viết hoa → 400 SELF; id người khác viết hoa → `200` cùng hội thoại), test 10 (20 UUID ngẫu nhiên → ≤ 5 truy vấn; hội thoại thật 1 truy vấn) | Máy A 2026-12-02: notification 272/272, `test:e2e` 116/116, `test:infra` 62/62 (chat 17/17) |
| `test:infra` (T4.4b) | `chat.infra-spec.ts` (10 ca): test 1 (người ngoài 403, admin không đọc `TENANT_LANDLORD`, 404), test 2 (mở lại → `200` cùng hội thoại, mở ngược chiều, 5 lời mở đồng thời → 1), test 3 (`201`, chủ trọ nhận `message`, người ngoài không; gửi 3 truy vấn, danh sách tin 2), test 4 (token sai/rỗng/giả chữ ký bị từ chối), test 5 (sắp theo tin mới nhất, tên từ bản chụp, thiếu → "Người dùng", 3 truy vấn); tự nhắn mình 400; tin rỗng/quá 2000 → 400; hội thoại mở sau khi nối socket vẫn nhận; `SUPPORT`: admin chưa tham gia nhận tin, trả lời đầu tiên thành người tham gia (4 truy vấn) | Máy C, hạ tầng thật: chat 10/10; notification 50/50 (5 suite, 1 bỏ qua) |
| `test:infra` (T4.4a) | `realtime.infra-spec.ts` (10 ca): app `listen(0)`, client `socket.io-client` chỉ websocket — thiếu/sai/hết hạn token → `connect_error` đúng mã; long-polling bị từ chối; A nhận đúng phần tử như `GET /notifications`, B không nhận; thông báo theo vai trò tới mọi admin đang mở, LANDLORD khác không nhận; giao trùng không đẩy lần hai; payload sai → DLQ, không ghi, không đẩy; hai tab cùng người đều nhận. `notifications.infra-spec.ts`: `createMany` trả `[]` khi trùng, 2 dòng mới có `id`, `createdAt`. Thử phá handler (không trả `AfterCommit`) → 4 ca đỏ | Máy A: notification 45/45 (5 suite); 7 gói xanh. Lần đầu `storage.infra-spec` đỏ `/health` (R2 chậm > 2 s), chạy lại xanh — tech-debt #31 |
| Kiểm chứng compose (T4.4a) | `--profile dev --profile apps up -d --build notification`; trang `scripts/notification-test-ui/` (local) mở Socket.IO thẳng tới gateway `localhost:8080/ws`; tắt tự làm mới | 3 vai nhãn "⚡ realtime"; đặt lịch xem → chủ trọ nhận sau 0,7 s; thanh toán giả → người thuê nhận `DEPOSIT_PAID` sau 0,8 s, chip "⚡ realtime"; hộp không liên quan không nhận |
| `test:infra` (T4.3) | + `notifications.infra-spec.ts` test 3 (4 ca payload sai → DLQ, không ghi dòng, không ghi `processed_events`; trường lạ vẫn qua); + `notification-broker.infra-spec.ts` (queue tạm, không bind `domain.events`): test 7 — 5 sự kiện chờ khi chưa có consumer → bật → đủ, queue 0 → dừng → 3 sự kiện chờ → bật → đủ, không xử lý lại; E9 — message không phải JSON + payload sai vào `.dlq` có `x-death`, message tốt phía sau vẫn thành thông báo | Máy A, vhost `realestate_test`: 4/4 suite, 35/35; `test:infra` 7 gói xanh, thông báo dev 11 trước = 11 sau |
| Kiểm chứng compose (T4.3) | `docker stop re-notification` → đặt lịch xem + đặt cọc → `notification.events` (vhost `/`) Ready 2 → `docker start` → Ready 0 → publish `hello` → `.dlq` có `x-death` (`reason: rejected`, exchange `domain.events.dlx`) | 3 ảnh RabbitMQ UI (Báo cáo Chương 6) |
| `test:infra` (T4.2) | `notifications.infra-spec.ts` (15 ca: test 2 giao trùng, 2 người nhận, ADMIN; lớp chống trùng 2; payload hỏng → DLQ; test 4, 5, 6; 401, 400; số truy vấn) + messaging, storage | Máy A, hạ tầng thật: 28/28 |
| Kiểm chứng compose | `re-notification` log "Bắt đầu nhận event" 18 loại; trang `scripts/notification-test-ui/` (local, không commit) chạy lịch xem → đặt cọc → thanh toán giả → bàn giao → nhận phòng → lệnh rút | DB: `VIEWING_REQUESTED` 3, `VIEWING_RESPONDED` 1, `VIEWING_CANCELLED` 1, `DEPOSIT_CREATED` 1, `DEPOSIT_PAID` 1, `DEPOSIT_HANDED_OVER` 1, `DEPOSIT_RELEASED` 2, `WITHDRAWAL_REQUESTED` 1 (ADMIN) — khớp kỳ vọng |

## 4. Quyết định không hiển nhiên

| Quyết định | Lý do | Phương án đã loại | Căn cứ |
|---|---|---|---|
| Ghi thông báo bằng `manager` của consumer, cùng transaction với `processed_events` | Lỗi giữa chừng thì rollback cả hai, message giao lại; không có trạng thái "đã đánh dấu xử lý nhưng chưa có thông báo" | Ghi bằng repository riêng sau khi consumer commit (mất thông báo nếu chết giữa hai bước) | `RE.MESSAGING`, ADR-0006 |
| Hai lớp chống trùng: `processed_events` + `UNIQUE`/index một phần với `ON CONFLICT DO NOTHING` | Dòng `processed_events` mất (dọn tay, khôi phục) thì giao lại vẫn không trùng; `ON CONFLICT` không làm handler lỗi → không retry → không vào DLQ oan | Bắt lỗi `23505` rồi ném (thành retry → DLQ) | `API_Spec.md §6` "lớp chống trùng thứ hai", US07 |
| Index một phần cho thông báo theo vai trò | `UNIQUE (source_event_id, user_id)` không chặn hai dòng `user_id NULL` (NULL khác nhau) | Một cột giả cho admin | `API_Spec.md §6` |
| Quản trị viên nhận **một** thông báo theo vai trò, không nhân bản cho từng admin | Notification không có danh sách admin (thuộc identity); một admin xử lý thì cả nhóm thấy đã đọc | Gọi identity lấy danh sách admin (lời gọi đồng bộ mới, ADR-0005) | Chốt 2026-11-16 (`API_Spec.md §2`) |
| `renderNotifications` là hàm thuần, payload test lấy từ `contracts/events/examples` | Test nhanh, không cần DB; mẫu luôn chạy trên đúng hình dạng sự kiện bên phát gửi | Dựng payload tay trong test (lệch hợp đồng mà không biết) | ADR-0012 |
| Payload sai → `NonRetryableEventError` | Thử lại 3 lần cũng vô ích, đẩy DLQ ngay để người phụ trách xem | Bỏ qua lặng lẽ (mất dấu lỗi) | `RE.MESSAGING §2` |
| Kiểm payload bằng quy tắc viết tay cho trường đang dùng, bỏ qua trường lạ (T4.3) | Schema có `additionalProperties: false`; kiểm bằng nguyên schema lúc chạy thì bên phát thêm trường không bắt buộc (được phép trong v1) → mọi sự kiện vào DLQ khi notification chưa deploy lại. Image không có `contracts/`, `ajv` là dev dependency | `ajv` + chép `contracts/` vào image | C37, `contracts/events/README.md` "Quy tắc cho consumer" |
| Test đối chiếu quy tắc với schema thay vì sinh quy tắc từ schema | Giữ code chạy thật không phụ thuộc thư mục `contracts/`, vẫn bắt lệch hợp đồng trong CI | Sinh code lúc build | ADR-0012 |
| vhost RabbitMQ riêng cho test (T4.3) | Relay trong `test:infra` phát sự kiện thật; dùng chung vhost dev thì dồn vào `notification.events` (90 message 30/11) → thông báo rác, DLQ bẩn, số liệu E3/E9 sai | Tắt relay mặc định (còn rò từ `messaging.infra-spec`); purge tay | C38, tech-debt #30 |
| Test 7 chạy migration bằng app thứ nhất (không đọc queue), rồi mới dựng app đọc queue | Consumer bắt đầu ở `onApplicationBootstrap`, trước khi test kịp chạy migration → handler lỗi vì chưa có bảng → message vào DLQ oan | Chạy migration trong cùng app | `notification-broker.infra-spec.ts` |
| Đánh dấu đã đọc: `UPDATE … AND read_at IS NULL RETURNING`, 0 dòng → `SELECT` | Gọi lại không đổi `read_at` (idempotent); 1 truy vấn cho đường thường | `SELECT` rồi `UPDATE` (luôn 2 truy vấn, có khe đua) | `Processing_Flow.md §3`, test 5 |
| Thông báo của người khác trả `404`, không `403` | Không cho dò id thông báo của người khác | `403 FORBIDDEN` | BR-19, chốt 2026-11-16 |
| T4.2 không đẩy WebSocket | Template chưa có móc sau commit; `RealtimeGateway` dùng chung với chat | Đẩy trong transaction (client thấy thông báo chưa commit) | C35 → T4.4a |
| T4.4a: handler trả `AfterCommit`, consumer gọi sau commit | Đẩy trước commit thì client có thể thấy thông báo rồi transaction rollback (payload sai, DB lỗi) hoặc bị thử lại → thông báo "ma" / đẩy hai lần. Hàm chỉ chạy khi commit xong và không trùng; lần thử lỗi trước đó không để lại hàm nào | Gọi `emit` trong handler; sự kiện nội bộ sau commit của TypeORM (`afterTransactionCommit` subscriber, gắn với `QueryRunner`, khó test) | `RE.MESSAGING` v1.3 §3, `RE.NOTIFICATION` v1.4 §3 |
| Đẩy lỗi chỉ `warn`, không đổi ack | Dữ liệu đã commit; thử lại sẽ bị `processed_events` coi là trùng nên cũng không đẩy lại được. Client offline vẫn thấy qua route 1 | Ném lỗi để retry (vô ích, có thể đẩy DLQ oan) | `RE.NOTIFICATION §3` |
| Kiểm token ở middleware bắt tay (`server.use`), không trong `handleConnection` | Socket.IO gửi gói "đã kết nối" cho client **trước** khi `handleConnection` chạy; kiểm token bất đồng bộ ở đó thì có khe client đã "connected" mà chưa vào phòng → lỡ thông báo; token sai cũng chỉ thấy bị ngắt, không biết vì sao. Middleware chạy trước khi kết nối, join trong `handleConnection` là đồng bộ | Kiểm trong `handleConnection` rồi `disconnect` (kế hoạch ban đầu, đổi khi code) | `RE.CHAT` v1.2 §3 |
| Dùng mã lỗi AUTH_* có sẵn trong `connect_error` | Client xử lý giống REST (hết hạn → refresh rồi nối lại); không thêm mã mới ngoài thiết kế | Mã riêng cho WebSocket | `api-convention.md`, `RE.CHAT §3` |
| Chỉ transport `websocket`, không CORS | Gateway chỉ chuyển tiếp upgrade `/ws`; long-polling là HTTP thường → qua `AccessGuard` → `401`. Trình duyệt không áp CORS cho WebSocket; xác thực bằng token, không cookie nên không có CSRF | Mở polling + CORS (phải sửa gateway, thêm cấu hình) | C39 |
| Một thông báo theo vai trò → phòng `role:ADMIN` | Giữ đúng mô hình "một dòng cho cả nhóm admin" của T4.2; admin nào đang mở cũng nhận | Phát tới từng admin (notification không có danh sách admin) | `RE.NOTIFICATION §1` |
| `createMany` dùng `result.raw` (`RETURNING *`) rồi `fromRow` | `identifiers` của TypeORM ghép theo vị trí, lệch khi `ON CONFLICT` bỏ dòng; `raw` chỉ chứa dòng thật sự chèn. Vẫn 1 truy vấn | `INSERT` rồi `SELECT` lại (thêm truy vấn) | `non-functional-standards.md §1` |
| `deepLink` là đường dẫn giao diện, không phải API | Client mở thẳng trang; không lộ đường dẫn nội bộ | Trả `/api/v1/...` | C36, `API_Spec.md §2` |
| Chat dùng lại `RealtimeGateway`, không có gateway riêng (T4.4b) | Một kết nối `/ws` cho cả thông báo và tin nhắn; xác thực một chỗ | Gateway thứ hai cho chat (hai kết nối, hai chỗ kiểm token) | `PHASE-4.md` T4.4b "Bàn giao" |
| Tin `message` tới `user:<id>` của từng người tham gia (+ `role:ADMIN` với `SUPPORT`) | Gateway chỉ join `user:`/`role:ADMIN`; không phải sửa gateway, không thêm truy vấn mỗi kết nối, hội thoại mở sau khi nối vẫn nhận | Phòng `conversation:<id>` (gateway phải join theo DB lúc nối, hội thoại mới không nhận tới khi nối lại); client tự gửi `join` | C40 đề xuất (a) của A, **chờ chốt** |
| `assertCanRead` trả luôn `participantIds` | Route 4 biết gửi tới ai mà vẫn 3 truy vấn | Truy vấn người tham gia riêng (4 truy vấn) | `RE.CHAT/Processing_Flow.md §5` |
| `user_snapshots` ghi bằng hàm thuần gọi từ `DomainEventsHandler` | Registry chỉ một handler mỗi loại (C36); provider của chat inject vào `NotificationModule` sẽ tạo vòng module | Handler thứ hai cho `identity.registered` (registry ném lỗi); `forwardRef` hai module | C36 |
| Khóa `pg_advisory_xact_lock(hashtext(khóa cặp + tin))` khi mở hội thoại | DDL không có ràng buộc duy nhất cho "cặp + tin"; vẫn giữ "đã có → 200" khi hai người mở cùng lúc | Thêm `UNIQUE` (lệch DDL thiết kế) | Test 2 |
| Sự kiện chat gửi qua `ChatGateway.emit(rooms[])`, không qua `RealtimeGateway.emitToRoom` | `emitToRoom` nhận một phòng mỗi lần; gọi lần lượt `user:<admin>` rồi `role:ADMIN` thì admin nhận hai lần. `server.to([...])` bỏ trùng, không sửa code A | Sửa `emitToRoom` nhận mảng (đụng code A) | Test "đúng MỘT lần" |
| `ChatGateway` riêng cùng `path: '/ws'` thay vì thêm `@SubscribeMessage` vào `RealtimeGateway` (v1.3) | NestJS gộp các gateway cùng cổng và đường dẫn vào một server: một kết nối, kiểm token một chỗ, không sửa code T4.4a | Sửa `RealtimeGateway` (đụng phần của A); gateway thứ hai đường dẫn khác (hai kết nối) | `RE.CHAT` v1.3 §3, test 6, 8 |
| `typing` chỉ chuyển tiếp, chặn spam ở server | Tín hiệu tạm, mất cũng không sao; chặn 1 lần/giây để một client lỗi không làm ngập socket người khác | Ghi DB; tin cậy client tự giới hạn | `RE.CHAT` v1.3 §3 |
| `typing` nhớ hội thoại đã kiểm kèm phòng nhận, tra DB hội thoại mới tối đa 5 lần/giây mỗi socket (v1.5) | Bản v1.3 ghi mốc chặn spam theo id TRƯỚC khi kiểm quyền: gửi UUID ngẫu nhiên liên tục thì mỗi gói một truy vấn và `Map` phình. Nhớ an toàn vì người tham gia không bị xóa, admin mới vào `SUPPORT` đã ở `role:ADMIN` | Tra DB mỗi gói; giới hạn chung theo socket mà không nhớ (người dùng thật vẫn tốn 1 truy vấn/giây) | `RE.CHAT` v1.5 §3, test 10 |
| Id đưa về chữ thường ở DTO (v1.5) | Postgres coi UUID không phân biệt hoa thường nhưng so chuỗi trong JS thì có: id mình viết hoa lọt kiểm "tự nhắn" → `500` trùng khóa chính hoặc trả nhầm hội thoại; khóa advisory cũng lệch | So sánh không phân biệt hoa thường ở từng chỗ | `RE.CHAT` v1.5 §1, test 9 |
| Đã xem lưu mốc thời gian `last_read_at` mỗi người, không lưu trạng thái từng tin | Một dòng cho mỗi người mỗi hội thoại; "Đã xem" = mốc ≥ giờ tin; đếm chưa đọc bằng một subquery có index | Bảng đã đọc theo từng tin (nhiều dòng, nhiều ghi) | `RE.CHAT` v1.3 §4 |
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
| Notification dừng cả ngày thì sự kiện có mất không? | Không. `notification.events` durable, message `persistent`; nằm chờ tới khi bật lại (test 7, ảnh 1–2). Đặt cọc không phụ thuộc notification | NFR08 |
| Message hỏng có làm consumer kẹt không? | Không. Không phải JSON, phong bì sai, payload sai quy tắc → `nack` không requeue → `.dlq` (`x-death` ghi queue gốc, lý do `rejected`); message sau vẫn xử lý (E9, ảnh 3) | `RE.MESSAGING §2` |
| Sao không kiểm payload bằng chính JSON Schema? | Schema chặt (`additionalProperties: false`) dùng phía nhận sẽ chặn cả trường mới hợp lệ; hợp đồng yêu cầu consumer bỏ qua trường lạ. Kiểm đúng trường mình dùng, đối chiếu schema bằng test | C37 |
| Chạy test có làm bẩn dữ liệu dev không? | Không. Test dùng vhost `realestate_test`; đếm thông báo dev trước/sau toàn bộ `test:infra` không đổi (11 = 11) | C38 |
| Thông báo hiện ngay trên trình duyệt bằng cách nào? | Client giữ một kết nối WebSocket tới gateway `/ws`; notification ghi xong thông báo (commit) thì gửi sự kiện `notification` vào phòng `user:<id>` của người nhận; trình duyệt nhận và chèn vào danh sách, không cần tải lại | §1, `realtime.gateway.ts` |
| Vì sao không đẩy ngay trong lúc ghi DB? | Transaction còn có thể rollback (payload sai) hoặc bị thử lại; đẩy trước commit thì client thấy thông báo không tồn tại hoặc thấy hai lần. Handler trả hàm, consumer gọi sau commit | `RE.MESSAGING` v1.3 §3 |
| Gateway không kiểm token cho `/ws`, vậy ai kiểm? | Notification, ở bước bắt tay, bằng đúng `JwtTokenVerifier` của REST. Token sai không vào được phòng nào | `RE.CHAT §3`, `realtime.infra-spec.ts` |
| Người A có nhận được thông báo của B không? | Không: mỗi socket chỉ vào phòng theo `sub` trong token đã kiểm; server không nhận lệnh "join" nào từ client | Test "B không nhận" |
| Mất mạng lúc có thông báo thì sao? | Không đẩy lại (không có hàng đợi theo client); thông báo đã ở DB, mở lại trang thì route 1 trả đủ | §6 |
| Chạy 2 instance notification thì realtime còn đúng không? | Không: phòng nằm trong bộ nhớ mỗi instance; client nối instance A, sự kiện xử lý ở B → không nhận. Cần adapter Redis của Socket.IO | §6 |
| Gửi tin nhắn đi qua đâu? Sao không gửi thẳng qua socket? | Qua REST route 4: lưu DB, commit xong mới đẩy `message` qua socket. Một đường ghi duy nhất nên thấy tin trên màn hình là tin đã có trong DB; socket rớt thì tải lại bằng route 3 | §1 "Nhắn tin", `RE.CHAT §3` |
| Hai người cùng bấm "Nhắn tin" một lúc có ra hai hội thoại không? | Không: khóa advisory theo cặp + tin làm hai lời mở chạy nối tiếp; lời sau thấy hội thoại đã có → `200` | Test 2 (5 lời mở đồng thời) |
| Spam `typing` bằng id ngẫu nhiên có làm nặng DB không? | Không: mỗi socket chỉ được tra quyền hội thoại mới 5 lần/giây; hội thoại đã kiểm được nhớ (tối đa 100) nên người dùng thật chỉ tốn 1 truy vấn cho mỗi hội thoại mỗi kết nối | `RE.CHAT` v1.5, test 10 |
| Người ngoài đoán được id hội thoại thì đọc được không? | Không: `assertCanRead` → `403`; tin cũng chỉ đẩy tới phòng của người tham gia | Test 1, test 3 |
| Quản trị viên thấy hội thoại hỗ trợ thế nào? | Đọc được mọi `SUPPORT` (route 2, 3), nhận tin qua `role:ADMIN`; trả lời đầu tiên thì thành người tham gia | `RE.CHAT §5` mục 2 |
| Tên người chat lấy ở đâu? | Bảng `user_snapshots` trong `notification_db`, ghi từ sự kiện `identity.registered`; không gọi identity lúc đọc | ADR-0005, C36 |
| Vì sao không gửi email thông báo? | Ngoài phạm vi (X3); chỉ OTP, quên mật khẩu đi email | `API_Spec.md §7` |

## 6. Hạn chế đã biết

| Hạn chế | Ảnh hưởng | Hướng xử lý |
|---|---|---|
| ~~Chưa đẩy WebSocket~~ | Hết từ T4.4a | — |
| Phòng Socket.IO trong bộ nhớ (một instance) | Chạy nhiều instance notification thì client chỉ nhận sự kiện do đúng instance mình nối xử lý | `@socket.io/redis-adapter` khi cần scale (demo chạy 1 instance) |
| Token chỉ kiểm lúc bắt tay | Kết nối đã mở vẫn nhận thông báo **của chính mình** sau khi access token hết hạn hoặc tài khoản bị khóa, tới khi ngắt (đóng tab, mất mạng) | Ngắt socket khi token hết hạn (hẹn giờ theo `exp`), hoặc thêm sự kiện khóa tài khoản vào `contracts/` (hiện chưa có) để ngắt; ngoài phạm vi v1 |
| Không đẩy lại cho client offline, không có xác nhận đã nhận | Client mất kết nối lúc có thông báo thì không nhận realtime | Thiết kế chủ ý: route 1 là nguồn đầy đủ, client tải lại khi nối lại |
| Message trong `.dlq` không tự xử lý lại | Người phụ trách phải xem và chuyển tay (RabbitMQ UI "Move messages") | Thiết kế chủ ý (`RE.MESSAGING §2`) |
| `notification.events` ở vhost dev không giới hạn độ dài | Notification dừng lâu → queue dài (RAM/đĩa RabbitMQ) | Chỉ vhost test có policy `max-length`; production đặt cảnh báo độ dài queue |
| Không có "đánh dấu tất cả đã đọc", không xóa thông báo | Hộp thư dài dần | Ngoài thiết kế v1.2 |
| Nội dung chung chung, không có tên tin | Người dùng phải mở `deepLink` để biết tin nào | Thêm `listingTitle` vào payload sự kiện (đổi hợp đồng, ADR-0012) nếu cần |
| `toBoolean` của query `unread` chép từ listing (2 nơi) | Trùng nhỏ | Đưa vào template nếu có nơi thứ ba |
| ~~Phòng nhận `message` chưa chốt (C40)~~ | Chốt phương án (a) ở `RE.CHAT` v1.3 | — |
| Tài khoản tạo bằng seed không có bản chụp tên | Chat hiện "Người dùng" cho các tài khoản seed (không phát `identity.registered`) | Đã chốt chấp nhận (`RE.CHAT §5` mục 3) |
| Admin chưa mở hội thoại `SUPPORT` thì chưa phải người tham gia | Chưa có trong `participants`, vẫn nhận tin qua `role:ADMIN`; mở (route 5) là tham gia (v1.4) | Thiết kế chủ ý; chưa có trạng thái "đã xử lý" cho yêu cầu hỗ trợ |
| Online và `lastSeenAt` trong bộ nhớ | Khởi động lại notification thì mất "lần cuối hoạt động"; chạy nhiều instance thì sai | Adapter Redis (giống phòng T4.4a) |
| Chưa gửi ảnh, link chưa bấm được | Chỉ có chữ | Ngoài phạm vi v1.3 (A chốt 2026-12-02) |
