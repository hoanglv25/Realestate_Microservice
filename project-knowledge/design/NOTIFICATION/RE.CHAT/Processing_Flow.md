# RE.CHAT — Luồng xử lý

| | |
|---|---|
| **Chức năng** | Mở hội thoại, gửi và nhận tin, kênh hỗ trợ |
| **Tham chiếu** | `API_Spec.md`, `Component_Class_Design.md` |
| **Chủ sở hữu / Cập nhật / Phiên bản** | hoang.lv — 2026-12-02 — v1.5 |

## 1. Gửi tin

```mermaid
sequenceDiagram
    participant A as Người thuê
    participant G as api-gateway
    participant N as notification
    participant DB as notification_db
    participant B as Chủ trọ (socket)
    B->>G: kết nối /ws + token
    G->>N: nâng cấp WebSocket
    N->>N: kiểm token, join user:<id> (+ role:ADMIN)
    A->>G: POST /api/v1/conversations/:id/messages
    G->>N: chuyển tiếp
    N->>DB: kiểm người tham gia, BEGIN, INSERT messages, cập nhật last_message, COMMIT
    N-->>A: 201
    N->>B: emit 'message' tới user:<B>
```

## 1b. Đang nhập, đã xem, online (v1.3)

```mermaid
sequenceDiagram
    participant A as Người thuê (socket)
    participant N as notification (ChatGateway)
    participant B as Chủ trọ (socket)
    A->>N: typing {conversationId, isTyping: true}
    N->>N: dữ liệu đúng? chặn spam 1 lần/giây; assertCanRead (1 truy vấn)
    N->>B: typing {conversationId, userId: A, isTyping: true}
    Note over A: ngừng gõ 3 giây hoặc gửi tin → typing false
    B->>N: POST /conversations/:id/read
    N->>N: UPDATE last_read_at = GREATEST(cũ, now())
    N->>A: read {conversationId, userId: B, lastReadAt}
    Note over A,B: A thấy "Đã xem" dưới tin cuối của mình
    B--xN: đóng tab cuối
    N->>A: presence {userId: B, online: false, lastSeenAt}
```

- `typing` không ghi DB; mất tín hiệu `false` (rớt mạng) thì client tự tắt sau 5 giây.
- `read` gọi khi người dùng đang xem hội thoại: lúc mở và khi có tin mới tới trong lúc đang mở. Admin mở hội thoại hỗ trợ chưa tham gia thì thành người tham gia luôn (v1.4), nên không cần trả lời mới hết "chưa đọc".
- Online đếm socket trong bộ nhớ: nhiều tab chỉ đẩy khi chuyển 0 ↔ 1. Chạy nhiều instance cần adapter Redis (giống phòng của T4.4a).

## 2. Chốt giờ xem nhà

Rental không lưu giờ hẹn xem (`RE.VIEWING`, chốt 2026-11-16). Sau khi đặt lịch, người thuê hoặc chủ trọ bấm nút Nhắn tin: giao diện gọi route 1 với `type = TENANT_LANDLORD`, `listingId` của tin; hội thoại đã có thì dùng lại. Notification không tự tạo hội thoại từ sự kiện lịch xem.

## 3. Kênh hỗ trợ

Người dùng mở hội thoại `SUPPORT` để hỏi quản trị viên, ví dụ khi đã chuyển tiền nhưng đơn hết hạn (BR-10). Quản trị viên tra `late_payments` ở payment rồi xử lý yêu cầu hoàn `SYSTEM` (`RE.PAYOUT`). Kênh chat không đổi dữ liệu tiền.

## 4. Khi phụ thuộc lỗi

| Lỗi | Kết quả |
|---|---|
| Notification dừng | Không nhắn tin được; luồng đặt cọc không ảnh hưởng |
| Socket rớt | Tin vẫn lưu; client tải lại bằng route 3 |

## 5. Số truy vấn

Gửi tin: kiểm người tham gia (1) + insert + update tin cuối + update đã đọc của người gửi (3) = 4 (ngưỡng ghi 6). Danh sách tin: 2. Danh sách hội thoại: 3 (`unreadCount` tính trong truy vấn trang). Đánh dấu đã đọc: kiểm (1) + update (1) = 2. `typing`: 1 (kiểm quyền) ở lần đầu mỗi hội thoại mỗi socket, sau đó 0 (nhớ trong `socket.data`, v1.5); hội thoại chưa nhớ tối đa 5 truy vấn/giây mỗi socket; không ghi. Online/offline: 1 (người cùng hội thoại), chỉ khi chuyển 0 ↔ 1 socket.
