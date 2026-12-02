# RE.CHAT — Nhật ký thay đổi thiết kế

> Tạo ở lần sửa đầu tiên sau baseline v1.0 (`standards/design-standards.md §9`). Mục mới lên đầu, không sửa mục cũ.

## [v1.6] — 2026-12-03

- **type:** PATCH
- **author:** Đỗ Trung Thông (C, T4.4b), người dùng chọn ngày 2026-12-03
- **summary:** Web mở một hội thoại cho mỗi cặp người thuê – chủ trọ; phòng đang hỏi gửi thành thẻ tin đăng trong tin nhắn.

### Thay đổi

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §1 route 1 | Sửa (ghi chú cách web dùng) |
| 2 | `API_Spec.md` §5 mục 6 | Thêm |

- **Cũ:** web gửi `listingId` khi bấm "Chat trực tiếp" → mỗi tin đăng một hội thoại; người thuê hỏi 5 phòng của cùng chủ trọ thì có 5 hội thoại trông giống nhau.
- **Mới:** web không gửi `listingId` → BE dùng lại hội thoại theo cặp người (`listing_id IS NOT DISTINCT FROM null`, đã có sẵn). Tin nhắn đầu tiên sau khi bấm "Chat trực tiếp" ở một phòng được web gửi kèm một tin `Hỏi về tin: <tiêu đề>
/properties/<listingId>`; không gửi lại nếu phòng đó là phòng được nhắc gần nhất. Web vẽ dòng `/properties/<id>` thành thẻ tin đăng, tin đã gỡ hiện "Tin không còn tồn tại".
- **Lý do:** một hộp thư với mỗi chủ trọ, vẫn biết đang hỏi phòng nào; không phải sửa BE sát hạn nộp.

### Ảnh hưởng

- notification: không đổi code, route, mã lỗi, contracts, migration. Tin nhắn chứa link vẫn là chữ thường (≤ 2000 ký tự).
- Web (`feat/web-chat`): `features/chat/lib/listingRef.ts`, `features/chat/components/ListingRefCard.tsx`, `ChatPage.tsx`, nút "Chat trực tiếp" ở `PropertyDetailPage.tsx`.
- Hạn chế: thẻ do web tự gửi nên client khác chỉ thấy chữ và link; thông tin thẻ lấy lúc xem (tên, giá có thể đã đổi so với lúc hỏi).

## [v1.5] — 2026-12-02

- **type:** PATCH
- **author:** hoang.lv (A), sửa lỗi B1, B2 phát hiện khi review PR #54
- **summary:** Id không phân biệt hoa thường; kiểm quyền `typing` có nhớ và có giới hạn.

### Thay đổi

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §1 route 1; §3 dòng "Sự kiện client → server" | Sửa |
| 2 | `Component_Class_Design.md` §2 `ChatGateway`; §3 test 9, 10 | Sửa, Thêm |
| 3 | `Processing_Flow.md` §5 số truy vấn `typing` | Sửa |

- **Cũ:** `participantId` so chuỗi nguyên văn: id của chính mình viết hoa lọt kiểm "tự nhắn" → trả nhầm hội thoại khác hoặc `500` (trùng khóa chính người tham gia). `typing` ghi mốc chặn spam trước khi kiểm quyền, theo từng `conversationId`: gửi UUID ngẫu nhiên liên tục thì mỗi gói một truy vấn và bộ nhớ socket phình không giới hạn.
- **Mới:** `participantId`, `listingId`, `conversationId` của `typing` đưa về chữ thường. `typing`: nhớ tối đa 100 hội thoại đã kiểm mỗi socket; chưa nhớ thì tra DB tối đa 5 lần/giây mỗi socket; mốc chặn spam chỉ ghi sau khi qua kiểm quyền.
- **Lý do:** đúng hành vi đã thiết kế (không tự nhắn cho mình, chặn spam); chặn một đường tốn DB không giới hạn.

### Ảnh hưởng

- notification: `chat.dto.ts`, `chat-rules.ts`, `chat.gateway.ts`. Không đổi route, mã lỗi, contracts, migration.
- Web: không đổi.

## [v1.4] — 2026-12-02

- **type:** PATCH
- **author:** Đỗ Trung Thông (C, T4.4b), người dùng chọn phương án A ngày 2026-12-02
- **summary:** Admin mở hội thoại hỗ trợ (route 5) là thành người tham gia.

### Thay đổi

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §1 route 5; §5 mục 2 | Sửa |
| 2 | `Component_Class_Design.md` §2 `markRead`; §3 test 7b | Sửa, Thêm |
| 3 | `Processing_Flow.md` §1b | Sửa |

- **Cũ:** admin chỉ thành người tham gia `SUPPORT` khi trả lời lần đầu; route 5 của admin chưa tham gia không ghi gì → mở xem vẫn còn "chưa đọc", nhiều admin thì admin khác thấy "chờ trả lời" mãi dù yêu cầu đã xong.
- **Mới:** route 5 thêm admin vào người tham gia cùng mốc đã đọc; người dùng thấy "Đã xem" khi admin mở.
- **Lý do:** admin không phải nhắn thêm chỉ để hết số chưa đọc.

### Ảnh hưởng

- notification: `MessageService.markRead` dùng `INSERT … ON CONFLICT DO UPDATE` (vẫn 2 truy vấn).
- Web: bỏ phân biệt "chờ trả lời"; "Đánh dấu đã đọc tất cả" áp cho mọi hội thoại.

## [v1.3] — 2026-12-02

- **type:** MINOR
- **author:** Đỗ Trung Thông (C, T4.4b), A cho phép ngày 2026-12-02 ("làm chat như ứng dụng thường, có đang nhập")
- **summary:** Thêm đang nhập, đã xem, online/offline; chốt C40 phương án (a).

### Thay đổi

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §1 route 2, 4; route 5 mới | Sửa, Thêm |
| 2 | `API_Spec.md` §3 dòng "Phòng", "Sự kiện server → client"; dòng mới "Sự kiện client → server", "Trạng thái online", "Thành phần chat" | Sửa, Thêm |
| 3 | `API_Spec.md` §4 cột `conversation_participants.last_read_at`; §5 mục 5 | Thêm |
| 4 | `Component_Class_Design.md` §1, §2, §3 test 6–8 | Thêm |
| 5 | `Processing_Flow.md` §1 (join phòng), §1b mới, §5 số truy vấn | Sửa, Thêm |

- **Cũ:** server không nhận gì từ client; tin nhắn vào phòng `conversation:<id>` (gateway T4.4a không join phòng này, C40 treo); không có đã xem, online.
- **Mới:** client gửi được duy nhất `typing` (chỉ chuyển tiếp, không ghi DB, chặn spam). Route 5 đánh dấu đã đọc, sự kiện `read`. `presence` khi người dùng chuyển online/offline. Mọi sự kiện chat tới `user:<id>` của người tham gia (+ `role:ADMIN` với `SUPPORT`). `ChatGateway` riêng dùng chung server `/ws`, không sửa `RealtimeGateway`.
- **Lý do:** A yêu cầu trải nghiệm chat như ứng dụng thường. "Một đường ghi" vẫn giữ: tin nhắn và trạng thái đã đọc đều ghi qua REST; `typing` là tín hiệu tạm không ghi.

### File design đã sửa

- `API_Spec.md`, `Component_Class_Design.md`, `Processing_Flow.md`; header 3 file v1.2 → v1.3

### Ảnh hưởng

- notification (T4.4b): migration mới `last_read_at`; `ChatGateway`, `PresenceService`; route 5.
- Web: bật `typing`, hiện "Đã xem", chấm online, số tin chưa đọc.
- `RealtimeGateway` (T4.4a): không đổi.

## [v1.2] — 2026-12-01

- **type:** MINOR
- **author:** hoang.lv (A chốt khi lập kế hoạch T4.4a)
- **summary:** Chốt transport WebSocket-only, không CORS; nêu thành phần RealtimeGateway dùng chung.

### Thay đổi

**1.**

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §3 (3 dòng mới; dòng "Xác thực", "Phòng") | Thêm, Sửa |

- **Cũ:** §3 không nói transport; `PHASE-4.md` T4.4a ghi "CORS theo biến môi trường". Phòng chỉ có `user:`, `conversation:`; không nói token kiểm ở đâu.
- **Mới:** Chỉ transport `websocket`, không CORS; dữ liệu `notification` = `NotificationDto`; `RealtimeGateway` ở `src/notification/realtime/`. Thêm phòng `role:ADMIN` (đã có ở `RE.NOTIFICATION §1`). Token kiểm ở middleware bắt tay → `connect_error` với mã lỗi có sẵn (tránh lỡ thông báo khi client đã "connected" mà chưa join phòng).
- **Lý do:** Gateway chỉ chuyển tiếp upgrade `/ws`; polling HTTP bị `AccessGuard` chặn `401`. Xác thực bằng token nên không có rủi ro giả mạo kết nối kiểu cookie (C39).

### File design đã sửa

- `API_Spec.md` §3
- Header 3 file: v1.1 → v1.2

### Ảnh hưởng

- notification (A, T4.4a): `RealtimeGateway`.
- Chat (T4.4b): client tin nhắn cũng `transports: ['websocket']`; đẩy `message` qua `RealtimeGateway.emitToRoom`.

## [v1.1] — 2026-11-16

- **type:** MINOR
- **author:** hoang.lv (A chốt cùng nhóm; người phụ trách code xem lại khi nhận task)
- **summary:** Chốt loại hội thoại, kênh hỗ trợ, tên hiển thị từ bản chụp, WebSocket.

### Thay đổi

**1.**

| # | Vị trí | Loại |
|---|---|---|
| 1 | `API_Spec.md` §1, §3, §4, §5 | Sửa |
| 2 | `Component_Class_Design.md` §4 | Sửa |

- **Cũ:** các điểm `[cần xác nhận]` ở những mục trên.
- **Mới:** giá trị đã chốt, tóm ở mục "Đã chốt 2026-11-16" cuối `API_Spec.md`.
- **Lý do:** chốt trước khi code; ghi ở `implementation/van-de-can-quyet-dinh.md` mục D ngày 2026-11-16.

### File design đã sửa

- `API_Spec.md` §1, §3, §4, §5
- `Component_Class_Design.md` §4
- Header 3 file: v1.0 → v1.1

### Ảnh hưởng

- notification (A, T4.4): bảng mới `user_snapshots`, handler `identity.registered` ghi bản chụp.
