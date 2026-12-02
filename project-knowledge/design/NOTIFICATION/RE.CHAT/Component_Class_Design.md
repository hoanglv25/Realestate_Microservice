# RE.CHAT — Thiết kế thành phần

| | |
|---|---|
| **Service** | `services/notification/src/chat/` |
| **Quy ước** | `standards/coding-convention.md` |
| **Chủ sở hữu / Cập nhật / Phiên bản** | hoang.lv — 2026-12-02 — v1.5 |

## 1. Cấu trúc

```text
src/chat/
├─ chat.module.ts
├─ controllers/conversations.controller.ts
├─ services/conversation.service.ts   # open, list, assertParticipant
├─ services/message.service.ts        # list, send, markRead (v1.3)
├─ services/presence.service.ts       # v1.3: đếm socket mỗi người, online, lastSeenAt (bộ nhớ)
├─ realtime/chat.gateway.ts           # v1.3: cùng /ws; nhận `typing`, đổi online/offline
├─ entities/ (conversation, conversation-participant, message)
└─ dto/
src/notification/realtime/realtime.gateway.ts   # dùng chung: xác thực socket, join phòng, emit (không sửa)
```

## 2. Sơ đồ lớp

```mermaid
classDiagram
    class ConversationService {
      +open(userId, dto) Conversation
      +listMine(user, page) Paginated
      +assertParticipant(userId, id)
    }
    class MessageService {
      +list(userId, id, page) Paginated
      +send(userId, id, text) Message
    }
    class RealtimeGateway {
      +handleConnection(socket)
      +emitToRoom(room, event, payload)
    }
    MessageService --> ConversationService
    MessageService --> RealtimeGateway
```

`send`: transaction `INSERT messages` + `UPDATE conversations SET last_message_*` + `last_read_at` của người gửi; sau commit `emitToRoom` sự kiện `message` tới `user:<id>` của người tham gia (+ `role:ADMIN` với `SUPPORT`).

v1.3:
- `ChatGateway` (`@WebSocketGateway({ path: '/ws', transports: ['websocket'] })`): cùng cổng, cùng đường dẫn với `RealtimeGateway` nên NestJS dùng chung một server; `socket.data.user` đã do middleware của T4.4a gắn. `@SubscribeMessage('typing')` → kiểm dữ liệu (`conversationId` về chữ thường), kiểm quyền có nhớ (v1.5: `socket.data` giữ tối đa 100 hội thoại đã kiểm; chưa nhớ thì `assertCanRead`, tối đa 5 lần/giây mỗi socket; an toàn vì người tham gia không bị xóa), chặn spam theo mốc chỉ ghi sau khi qua kiểm quyền → `socket.to(phòng người khác).emit('typing', …)` (không gửi lại socket người gõ). `handleConnection`/`handleDisconnect` → `PresenceService`; chuyển online/offline thì `emitToRoom('presence')` tới người cùng hội thoại.
- `MessageService.markRead` (route 5): `INSERT … ON CONFLICT (conversation_id, user_id) DO UPDATE SET last_read_at = GREATEST(...)` `RETURNING` — người tham gia thì cập nhật mốc, admin chưa tham gia `SUPPORT` thì được thêm (v1.4); sau đó đẩy `read`.

## 3. Test bắt buộc

| # | Tình huống | Mong đợi |
|---|---|---|
| 1 | Người không tham gia đọc tin | `403` (Báo cáo T15) |
| 2 | Mở hội thoại hai lần cùng cặp, cùng tin | Một hội thoại |
| 3 | Gửi tin | `201`, người còn lại nhận sự kiện `message` |
| 4 | Kết nối socket sai token | Bị ngắt |
| 5 | Danh sách | Sắp theo `last_message_at` |
| 6 | `typing` (v1.3) | Người còn lại nhận `{ conversationId, userId, isTyping }`; người ngoài gửi vào hội thoại không tham gia → không ai nhận; dồn dập trong 1 giây → chỉ 1 lần; `false` luôn qua |
| 9 | Id viết hoa (v1.5) | Route 1 với `participantId` = id của chính mình viết hoa → `400 NOTIFICATION_SELF_CONVERSATION`; id người khác viết hoa → `200` cùng hội thoại đã mở bằng chữ thường |
| 10 | Tra quyền `typing` có giới hạn (v1.5) | Một socket gửi 20 `typing` tới UUID ngẫu nhiên → tối đa 5 truy vấn; `typing` vào hội thoại thật lặp lại chỉ tra DB lần đầu, vẫn tới người còn lại |
| 7b | Admin mở `SUPPORT` chưa tham gia (v1.4) | Route 5 → `200`, `lastReadAt` có giá trị, admin vào `conversation_participants`; `unreadCount` của admin về 0; người dùng nhận `read` |
| 7 | Đã xem (v1.3) | Route 5 → người còn lại nhận `read`; route 2 trả `lastReadAt`, `unreadCount` đúng (gửi tin không tăng `unreadCount` của chính mình) |
| 8 | Online (v1.3) | Mở socket đầu tiên → người cùng hội thoại nhận `presence online=true`; mở tab thứ hai không đẩy lại; đóng tab cuối → `online=false` kèm `lastSeenAt`; route 2 trả `online` đúng |

## 4. Đã chốt

Xem `API_Spec.md §5` (2026-11-16).
