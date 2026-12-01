---
task: T4.4b Chat
created: 2026-12-01
status: review
phase: 4
---

## Mô tả
Nhắn tin `TENANT_LANDLORD` và `SUPPORT` trong `services/notification/src/chat/`, dùng lại `RealtimeGateway` của T4.4a
(`PHASE-4.md` T4.4b, mục "Bàn giao"). Làm lại trên `develop` mới; bản làm trước (tự dựng service và gateway riêng) giữ ở
nhánh máy `backup/T4.4-chat-old`, chỉ chép phần dùng lại được.

## Thiết kế liên quan
`project-knowledge/design/NOTIFICATION/RE.CHAT/` v1.2 (A, 2026-12-01).

## Definition of Done
- [x] Test 1–5 `RE.CHAT/Component_Class_Design.md §3` pass (`test/chat.infra-spec.ts`, Postgres thật, `socket.io-client`)
- [x] Unit cạnh file pass; `pnpm --filter @realestate/notification test`, `test:e2e`, `test:infra` xanh
- [x] lint, format:check, build sạch
- [x] Walkthrough `RE_Notification_Code_Walkthrough.md` cập nhật phần chat
- [x] code-review 5 chiều (không CRITICAL/MAJOR); [ ] commit `(T4.4b)`, không dòng ghi công AI; **không push** (người dùng tự push)

## Các bước thực hiện (tổng quan)
- [x] Migration `1738000000000-create-chat.ts` theo DDL `RE.CHAT/API_Spec.md §4`
- [x] `src/chat/` (entity, dto, errors, rules, 2 service, controller, module) chép từ backup, sửa theo gateway của A
- [x] `user_snapshots` ghi từ `DomainEventsHandler.onEvent` (C36)
- [x] `ChatModule` vào `app.module.ts`
- [x] Đẩy `message` sau commit qua `RealtimeGateway.emitToRoom` (phòng: chờ C40, xem Blockers)
- [x] Test, walkthrough, review, commit

## Tái sử dụng
| Thành phần | Quyết định | Nguồn |
|---|---|---|
| Đẩy socket sau commit | DÙNG LẠI `RealtimeGateway.emitToRoom`, `userRoom`, `roleRoom` | `src/notification/realtime/realtime.gateway.ts` |
| Xác thực socket, join phòng | DÙNG LẠI (không sửa) | `RealtimeGateway.handleConnection` |
| Nghe `identity.registered` | MỞ RỘNG `DomainEventsHandler.onEvent` (một handler mỗi loại, C36) | `src/notification/events/domain-events.handler.ts` |
| Phân trang, envelope, lỗi | DÙNG LẠI `Paginated`, `PageQueryDto`, `AppException` | `src/common/` |
| Logic chat (mở hội thoại có khóa advisory, kiểm quyền, gửi tin, danh sách) | CHÉP từ backup, bỏ phần gateway riêng | nhánh `backup/T4.4-chat-old` |
| Bản chụp tên | VIẾT MỚI hàm `upsertUserSnapshot(manager, payload)` (hàm thuần, không DI, tránh vòng module notification ⇄ chat) | — |

## Kế hoạch chi tiết
1. `src/database/migrations/1738000000000-create-chat.ts`: 4 bảng + 2 index, `down` xóa ngược.
2. `src/chat/`:
   - Bỏ `addRoomProvider`, `joinUsers`, `emitToRooms`, `ROOM` (không có trong gateway của A).
   - `chat-rules.ts`: `messageRooms(type, participantIds)` thay cho phòng `conversation:<id>`.
   - `ChatModule` import `NotificationModule` (lấy `RealtimeGateway` đã export); bỏ `UserSnapshotHandler` (đăng ký handler thứ hai bị cấm).
   - Thêm `chat/events/user-snapshots.ts`: `upsertUserSnapshot`.
3. Điểm nối vào `src/notification/` (chỉ 2 chỗ):
   - `domain-events.handler.ts`: gọi `upsertUserSnapshot` khi `identity.registered`, cùng `manager`; vẫn trả `AfterCommit` như cũ.
   - `payload-rules.ts`: `identity.registered` kiểm thêm `role` (trường mới được dùng).
4. `app.module.ts`: thêm `ChatModule` cạnh `NotificationModule`.
5. Bỏ "đang nhập" (`@SubscribeMessage('typing')`): bàn giao ghi không thêm `@SubscribeMessage`. Người dùng chọn bỏ (2026-12-01).
6. Test: unit `chat-rules.spec.ts`, `user-snapshots.spec.ts`, cập nhật `domain-events.handler.spec.ts`; infra `test/chat.infra-spec.ts` viết lại theo mẫu `realtime.infra-spec.ts`.

## v1.3 (2026-12-02, A cho phép)
- [x] RE.CHAT v1.3: đang nhập, đã xem, online; chốt C40 (a)
- [x] Migration `1739000000000`, `ChatGateway`, `PresenceService`, route 5
- [x] unit 263/263, e2e 116/116, infra 53/53 (chat 13/13); gateway 8080 11/11
- [x] Web: bật typing, Đã xem, chấm online, số chưa đọc

## Blockers / Ghi chú
- **C40 chưa chốt** (phòng nhận `message`). Tạm làm theo đề xuất (a) của A: emit tới `user:<id>` của từng người tham gia, tin `SUPPORT` thêm `role:ADMIN`; gói trong một hàm `messageRooms` để đổi nhanh nếu A chốt khác. Không sửa `RE.CHAT §3` (việc của A khi chốt). [cần xác nhận C40]
- "Đang nhập" bỏ khỏi T4.4b; muốn có lại cần A đồng ý và sửa `RE.CHAT`.
