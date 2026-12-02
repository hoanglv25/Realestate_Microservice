# RE.CHAT — Đặc tả API

| | |
|---|---|
| **Mã chức năng** | `RE.CHAT` — nhắn tin người thuê – chủ trọ, kênh hỗ trợ với quản trị viên |
| **Service** | `notification` (cổng 3005) |
| **Quy tắc** | BR-19; FR07 |
| **CSDL** | `notification_db`: `conversations`, `conversation_participants`, `messages` |
| **Chủ sở hữu / Cập nhật / Phiên bản** | hoang.lv — 2026-12-03 — v1.6 (Đỗ Trung Thông: v1.3 đang nhập, đã xem, online; v1.4 admin mở hội thoại hỗ trợ là tham gia; v1.5 id không phân biệt hoa thường, giới hạn tra quyền `typing`; v1.6 web mở một hội thoại cho mỗi cặp người, phòng đang hỏi là thẻ tin đăng trong tin nhắn) |

> Báo cáo v2 Bảng 3.11 nêu bốn thao tác: xem hội thoại và tin nhắn, gửi tin nhắn (đẩy qua WebSocket), `403` nếu không tham gia. Đường dẫn chốt 2026-11-12 (A6); loại hội thoại chốt 2026-11-16.

## 1. API công khai

| # | Method, đường dẫn | Quyền | Kết quả |
|---|---|---|---|
| 1 | `POST /api/v1/conversations` | user | Mở hội thoại. Body `{ type: 'TENANT_LANDLORD', participantId, listingId? }` hoặc `{ type: 'SUPPORT' }`. Đã có cùng cặp + tin → `200` hội thoại cũ. Web (v1.6) không gửi `listingId` → mỗi cặp người thuê – chủ trọ một hội thoại (`listing_id` null); `listingId` vẫn nhận cho client khác. `participantId`, `listingId` không phân biệt hoa thường (đưa về chữ thường trước khi kiểm, v1.5): id của chính mình viết hoa vẫn → `400 NOTIFICATION_SELF_CONVERSATION` |
| 2 | `GET /api/v1/conversations` | user | Hội thoại của tôi, sắp theo tin nhắn mới nhất; admin thấy thêm mọi `SUPPORT`; kèm `participants[{ userId, fullName, lastReadAt, online }]` (tên từ `user_snapshots`, thiếu → `"Người dùng"`; `online` từ kết nối socket hiện có) và `unreadCount` (tin của người khác sau `lastReadAt` của tôi; admin chưa tham gia `SUPPORT` → đếm mọi tin của người khác) (v1.3) |
| 3 | `GET /api/v1/conversations/:id/messages` | người tham gia | Phân trang, mới nhất trước; không tham gia → `403 NOTIFICATION_CONVERSATION_FORBIDDEN` |
| 4 | `POST /api/v1/conversations/:id/messages` | người tham gia | `201`; body `{ text }` 1–2000 ký tự; đẩy WebSocket tới người còn lại. Hội thoại `SUPPORT`: admin gửi tin đầu tiên được thêm vào `conversation_participants`. Người gửi coi như đã đọc tới tin của mình (`last_read_at` = giờ tin) |
| 5 | `POST /api/v1/conversations/:id/read` | người tham gia | Đánh dấu đã đọc tới hiện tại (v1.3): `last_read_at = GREATEST(cũ, now())`; `200 { conversationId, userId, lastReadAt }`; đẩy `read` tới người còn lại. Admin chưa tham gia `SUPPORT` (v1.4) → được thêm vào `conversation_participants` cùng `last_read_at = now()`, rồi đẩy `read` như thường |

## 2. Catalog mã lỗi

| Mã | HTTP | Thông báo | Quy tắc | Nguồn |
|---|---|---|---|---|
| `NOTIFICATION_CONVERSATION_NOT_FOUND` | 404 | Không tìm thấy hội thoại | | Đề xuất |
| `NOTIFICATION_CONVERSATION_FORBIDDEN` | 403 | Bạn không tham gia hội thoại này | BR-19 | Báo cáo (`403`), tên đề xuất |
| `NOTIFICATION_SELF_CONVERSATION` | 400 | Không thể nhắn tin cho chính mình | | Đề xuất |

## 3. WebSocket (Socket.IO)

| Mục | Chốt 2026-11-16 |
|---|---|
| Đường dẫn | `/ws` qua gateway (gateway chỉ chuyển tiếp upgrade, `RE.GATEWAY §6`) |
| Xác thực | `auth.token` = access token khi kết nối; sai → ngắt. Kiểm ở bước bắt tay (middleware `server.use`, T4.4a): thiếu/sai/hết hạn → client nhận `connect_error`, `err.data.code` = `AUTH_TOKEN_MISSING` / `AUTH_TOKEN_INVALID` / `AUTH_TOKEN_EXPIRED` (mã có sẵn, không thêm mã mới) |
| Phòng | `user:<userId>` (thông báo, và mọi sự kiện chat tới từng người tham gia — C40 phương án (a), chốt 2026-12-02), `role:ADMIN` (thông báo theo vai trò; sự kiện chat của hội thoại `SUPPORT` để admin chưa tham gia cũng thấy) |
| Sự kiện server → client | `notification`; chat: `message` (`MessageDto`), `typing` `{ conversationId, userId, isTyping }`, `read` `{ conversationId, userId, lastReadAt }`, `presence` `{ userId, online, lastSeenAt }` (v1.3) |
| Sự kiện client → server (v1.3) | Chỉ `typing` `{ conversationId: uuid, isTyping: boolean }`: chuyển tiếp cho người còn lại, **không ghi DB**. Bỏ qua lặng lẽ khi dữ liệu sai hoặc người gửi không đọc được hội thoại. Chặn spam: `isTyping = true` tối đa 1 lần/giây mỗi socket mỗi hội thoại (mốc chỉ ghi khi đã qua kiểm quyền); `false` luôn đi qua. Kiểm quyền (v1.5): mỗi socket nhớ tối đa 100 hội thoại đã kiểm được đọc, hội thoại đã nhớ không tra DB lại; hội thoại chưa nhớ tra DB tối đa 5 lần/giây mỗi socket, quá thì bỏ qua lặng lẽ. `conversationId` đưa về chữ thường |
| Gửi tin | Qua REST route 4, không nhận tin qua socket (một đường ghi). Socket chỉ nhận tín hiệu tạm `typing` |
| Trạng thái online (v1.3) | Online = người dùng có ≥ 1 socket đang mở (đếm trong bộ nhớ, một instance). Socket đầu tiên mở / socket cuối cùng đóng → đẩy `presence` tới `user:<id>` của những người cùng hội thoại (1 truy vấn). `lastSeenAt` chỉ giữ trong bộ nhớ, mất khi khởi động lại |
| Thành phần chat (v1.3) | `src/chat/realtime/chat.gateway.ts`: `@WebSocketGateway` cùng `path: '/ws'`, cùng cổng → NestJS dùng chung server Socket.IO với `RealtimeGateway` (một kết nối, middleware kiểm token của T4.4a áp cho cả hai). Không sửa `RealtimeGateway` |
| Transport (C39, 2026-12-01) | **Chỉ `websocket`**: server `transports: ['websocket']`, client phải đặt `transports: ['websocket']`. Gateway chỉ chuyển tiếp **upgrade** `/ws` (không qua `AccessGuard`); HTTP long-polling `/ws/?transport=polling` đi đường HTTP thường của gateway và bị `401`. Không cấu hình CORS: trình duyệt không áp CORS cho WebSocket, xác thực bằng token trong `auth.token` (không phải cookie) |
| Dữ liệu sự kiện `notification` | `NotificationDto` (giống phần tử của `GET /api/v1/notifications`) |
| Thành phần | `src/notification/realtime/realtime.gateway.ts` (T4.4a): middleware bắt tay kiểm token bằng `JwtTokenVerifier`, `handleConnection` join phòng (đồng bộ, trước khi có emit nào); `emitNotifications`, `emitToRoom` cho chat dùng lại |

## 4. DDL (đề xuất)

```sql
CREATE TABLE conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type varchar(20) NOT NULL CHECK (type IN ('TENANT_LANDLORD','SUPPORT')),
  listing_id uuid,
  last_message_at timestamptz,
  last_message_preview varchar(200),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE conversation_participants (
  conversation_id uuid NOT NULL REFERENCES conversations(id),
  user_id uuid NOT NULL,
  last_read_at timestamptz,                 -- v1.3: đọc tới đâu (đã xem); null = chưa đọc
  PRIMARY KEY (conversation_id, user_id)
);
CREATE INDEX ix_participants_user ON conversation_participants (user_id);
CREATE TABLE messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversations(id),
  sender_id uuid NOT NULL,
  text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_messages_conversation ON messages (conversation_id, created_at DESC);
CREATE TABLE user_snapshots (               -- ghi từ identity.registered, chỉ để hiển thị tên
  user_id uuid PRIMARY KEY,
  full_name varchar(200) NOT NULL,
  role varchar(20) NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
```

## 5. Đã chốt 2026-11-16

1. Loại hội thoại `TENANT_LANDLORD`, `SUPPORT`; tin 1–2000 ký tự.
2. `SUPPORT`: mọi `ADMIN` thấy; admin trả lời đầu tiên thành người tham gia. **Sửa 2026-12-02 (v1.4):** admin mở hội thoại (route 5, đánh dấu đã đọc) cũng thành người tham gia, để xem xong là hết "chưa đọc" mà không phải trả lời.
3. Tên hiển thị từ `user_snapshots` (bản chụp `identity.registered`); tài khoản tạo bằng seed không có bản chụp → `"Người dùng"`.
4. WebSocket qua gateway: `RE.GATEWAY §6`.
5. (2026-12-02, v1.3) Có đang nhập, đã xem, online/offline (A cho phép làm chat như ứng dụng thường). Chưa làm: gửi ảnh, link bấm được.
6. (2026-12-03, v1.6) Một hội thoại cho mỗi cặp người thuê – chủ trọ (người dùng chọn, giống Chợ Tốt): web mở route 1 không kèm `listingId`. Phòng đang hỏi là một tin nhắn thường có dòng `/properties/<listingId>`; web vẽ dòng đó thành thẻ tin đăng (ảnh, tên, giá) bấm mở trang tin. BE không đổi: tin nhắn vẫn là chữ, không có loại tin mới, không migration. Hội thoại cũ có `listing_id` giữ nguyên.
