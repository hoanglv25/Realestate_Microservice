---
task: T4.4a Đẩy thông báo thời gian thực (WebSocket)
created: 2026-12-01
status: in_progress
phase: implementation/PHASE-4.md#T4.4a (tách từ T4.4, C35)
branch: feature/T4.4a-realtime-gateway (từ `develop` tại `d74dbe0`, sau PR #50)
---

## Mô tả

Thông báo hiện ra ngay trên trình duyệt: client mở Socket.IO tới gateway `8080/ws` với access token; notification ghi thông báo (như T4.2) rồi **sau khi commit** đẩy sự kiện `notification` tới phòng `user:<id>` (hoặc `role:ADMIN`). `RealtimeGateway` là đường ống dùng chung, chat (T4.4b) dùng lại cho phòng `conversation:<id>`, sự kiện `message`.

## Thiết kế liên quan

`design/NOTIFICATION/RE.NOTIFICATION/` v1.3 §3 (đẩy sau commit, đẩy hỏng chỉ log `warn`), `Component_Class_Design.md §2` (`DomainEventsHandler ..> RealtimeGateway : sau commit`); `design/NOTIFICATION/RE.CHAT/API_Spec.md §3` (đường dẫn `/ws`, `auth.token`, phòng, sự kiện); `design/SHARED/RE.GATEWAY/API_Spec.md` route 16 + §6 (gateway chỉ chuyển tiếp upgrade); `design/SHARED/RE.MESSAGING/`; `architecture.md §5` (Socket.IO: `@nestjs/websockets`, `@nestjs/platform-socket.io`).

## Định giá sơ bộ

- Phụ thuộc: T4.2 (PR #49), T1.2 (gateway chuyển tiếp `/ws`, test 12 gateway e2e) — đã có.
- Chạm phần chung: `_template-nest/src/messaging/` (móc sau commit) → chép sang api-gateway, identity, listing, payment, rental, notification (ADR-0014). Đã kiểm: `src/messaging` của 6 service **giống hệt** template (`diff -rq` = 0).
- Thư viện mới (đã duyệt ở `architecture.md §5`): `@nestjs/websockets@11.2.8`, `@nestjs/platform-socket.io@11.2.8` (kéo `socket.io@4.8.3`) — chỉ notification.
- Không migration, không đổi `contracts/`, không route REST mới. Không đổi gateway.

## Definition of Done

- [x] Kết nối qua gateway `8080/ws` có token → nhận `notification` sau khi sự kiện được xử lý; token sai/thiếu → bị ngắt; A không nhận thông báo của B; ADMIN nhận thông báo vai trò
- [x] Đẩy **sau commit**: sự kiện rollback (payload sai → DLQ) không đẩy gì; đẩy hỏng chỉ log `warn`, không ảnh hưởng ack
- [x] Móc sau commit ở template + 6 service; `test` (consumer spec) của 7 gói xanh
- [x] `test`, `test:e2e`, `test:infra` notification xanh; lint, format, build, contracts *(máy A 2026-12-01; build/contracts chạy lại trước commit)*
- [x] Kiểm chứng compose (A): trang test thông báo hiện "Đang kết nối realtime"; đặt cọc → thông báo hiện ngay không chờ làm mới
- [x] Walkthrough notification + template cập nhật

## Các bước thực hiện (tổng quan)

- [x] 1. Đọc context, đối chiếu thiết kế
- [x] 2. Quét tái sử dụng + kế hoạch chi tiết (chờ duyệt)
- [x] 3. Thiết kế: `RE.CHAT` v1.2 §3, `RE.NOTIFICATION` v1.4 §3, `RE.MESSAGING` v1.3 (móc sau commit) + `CHANGELOG`
- [x] 4. TDD móc sau commit ở template → chép 6 service
- [x] 5. TDD `RealtimeGateway` + nối consumer
- [x] 6. Test với client Socket.IO thật (`test:infra`)
- [x] 7. Trang test: chỉ báo realtime; A kiểm chứng compose
- [ ] 8. Walkthrough, code-review, PR

## Tái sử dụng

> Quét 2026-12-01 · Nguồn: `services/_template-nest/src` (`common/auth`, `messaging`), `services/notification/src`, `services/api-gateway/src/gateway`, `package.json` các service · Cách tra: grep `JwtTokenVerifier`, `EventHandler`, `WebSocketGateway`, `socket.io`, `upgrade`, `afterCommit` · Vùng mù: không

| Thành phần cần | Nhóm | Vị trí đã có |
|---|---|---|
| Kiểm access token (RS256/HS256, issuer, hết hạn) | DÙNG LẠI | `common/auth/jwt-token.verifier.ts` (`JwtTokenVerifier.verify` → `AuthUser { sub, roles }`) — dùng trong handshake thay vì tự gọi `JwtService` |
| Chuyển tiếp upgrade `/ws` | DÙNG LẠI (không sửa) | `api-gateway/src/gateway/proxy.middleware.ts` `upgrade()`, test 12 `gateway.e2e-spec.ts` |
| Hình dạng thông báo gửi client | DÙNG LẠI | `NotificationDto.from` (giống route 1) |
| Móc chạy sau commit cho handler sự kiện | MỞ RỘNG phần chung | `messaging/event-handler.registry.ts` (`EventHandler` được trả hàm "sau commit"), `messaging/event.consumer.ts` gọi sau khi transaction xong — sửa template trước, chép 6 service (ADR-0014) |
| `createMany` trả số dòng | MỞ RỘNG | `notification.service.ts` → trả các dòng vừa chèn (`RETURNING *`), vẫn 1 truy vấn |
| `RealtimeGateway` | VIẾT MỚI | `src/notification/realtime/realtime.gateway.ts` (vị trí theo `RE.CHAT/Component_Class_Design.md §1`) |
| Client Socket.IO cho test | CẦN DUYỆT | `socket.io-client@4.8.4` (devDependency notification) — cùng họ Socket.IO đã duyệt, chỉ dùng trong test và trang test local |

## Kế hoạch chi tiết

**Cần A chốt:**

- **Q1 — Chỉ dùng transport `websocket` (bỏ HTTP long-polling của Socket.IO), không cấu hình CORS.** Lý do: gateway chỉ chuyển tiếp **upgrade** `/ws` không qua `AccessGuard`; yêu cầu HTTP polling `/ws/?transport=polling` sẽ đi đường HTTP thường của gateway và bị `401` (route 16 mức `user`, polling không gửi header `Authorization`). Chỉ `websocket` thì CORS của trình duyệt không áp dụng; chống kết nối giả mạo nhờ token trong `auth.token` (không phải cookie). Client phải đặt `transports: ['websocket']`. Ghi vào `RE.CHAT §3` (v1.2). `PHASE-4.md` T4.4a ghi "CORS theo biến môi trường" → sửa thành điều này. Đề xuất: duyệt.
- **Q2 — Thêm `socket.io-client@4.8.4` làm devDependency** của notification cho test thật (và trang test local nạp bản trình duyệt). Đề xuất: duyệt.

**Bước con (sau khi duyệt):**

1. Thiết kế: `RE.CHAT` v1.2 §3 (`transports: ['websocket']`, không CORS, sự kiện `notification` mang `NotificationDto`); `RE.NOTIFICATION` v1.4 §3 (cơ chế: handler trả hàm sau commit); `RE.MESSAGING` v1.3 (`EventHandler` được trả `AfterCommit`); `CHANGELOG` 3 nơi; `PHASE-4.md` T4.4a sửa bước CORS; `van-de-can-quyet-dinh.md` C39 (Q1, Q2).
2. TDD template `messaging`:
   - `EventHandler` trả `Promise<void | AfterCommit>`, `AfterCommit = () => void | Promise<void>` (tương thích ngược: handler cũ trả `void` không đổi gì).
   - `EventConsumer`: lấy hàm từ transaction; **chỉ khi commit thành công và không trùng** thì gọi; lỗi trong hàm → `warn` "Việc sau commit lỗi", kết quả vẫn `processed` (ack).
   - `event.consumer.spec.ts`: gọi sau commit; không gọi khi trùng; không gọi khi handler lỗi (kể cả khi lần thử sau thành công thì chỉ gọi đúng một lần của lần thành công); lỗi trong hàm không đổi outcome.
   - Chép 3 file sang 6 service; chạy `test` 7 gói.
3. TDD notification:
   - `NotificationService.createMany` trả `Notification[]` vừa chèn (`.returning('*')`, `ON CONFLICT DO NOTHING` → chỉ dòng mới) — cập nhật test infra (0 → `[]`, 2 → 2 dòng).
   - `realtime/realtime.gateway.ts`: `@WebSocketGateway({ path: '/ws', transports: ['websocket'] })`; middleware bắt tay (`afterInit` → `server.use`): đọc `handshake.auth.token` → `JwtTokenVerifier.verify` → `socket.data.user`; thiếu/sai/hết hạn → `connect_error` (`data.code` = mã AUTH_* có sẵn). `handleConnection`: join `user:<sub>` (+ `role:ADMIN` nếu có `ADMIN`) đồng bộ *(đổi 2026-12-01 khi code: tránh lỡ emit trước khi join; RE.CHAT v1.2 đã sửa)*; `emitNotifications(rows)` → `user:<id>` hoặc `role:ADMIN`, sự kiện `notification`, payload `NotificationDto`; lỗi emit → `warn`. Spec unit với socket giả.
   - `DomainEventsHandler.onEvent` trả `() => realtime.emitNotifications(created)`; spec cập nhật.
   - `NotificationModule` thêm `RealtimeGateway`; `package.json` thêm 2 thư viện + `socket.io-client` (dev); `pnpm-lock.yaml`.
4. `test:infra` `realtime.infra-spec.ts` (Postgres thật, `app.listen(0)`, `socket.io-client` `transports: ['websocket']`, path `/ws`): A nhận thông báo của mình sau `EventConsumer.handle`; B không nhận; ADMIN nhận thông báo vai trò; token sai / thiếu → `disconnect`; payload sai (DLQ) → không có gì được đẩy; sự kiện trùng → không đẩy lần hai.
5. Trang test `scripts/notification-test-ui/` (local): nút "Kết nối realtime" cho mỗi vai (Socket.IO tới gateway `8080/ws`), thông báo đến qua socket hiện ngay với nhãn "⚡ realtime"; có thể tắt tự làm mới 3 giây để thấy khác biệt.
6. Kiểm chứng compose (A): build lại `notification`; trang test kết nối realtime 3 vai; đặt cọc → thông báo hiện ngay; `docker logs re-notification` thấy kết nối/ngắt.
7. Walkthrough notification (§1, §3, §4, §5, §6) + template (móc sau commit); code-review; PR.

**Số truy vấn:** không đổi (consumer 2: `processed_events` + `INSERT … RETURNING`).

**Hạn chế sẽ ghi:** một instance notification (nhiều instance cần adapter Redis cho Socket.IO); token hết hạn giữa chừng không tự ngắt (client kết nối lại khi làm mới token); client offline lúc đẩy thì lấy lại qua route 1.

## Blockers / Ghi chú

- Chờ A duyệt kế hoạch, chốt Q1, Q2.

## Code review (5 chiều, 2026-12-01)

Phạm vi: `services/_template-nest/src/messaging/{event-handler.registry,event.consumer}.ts` (+ spec, chép 6 service), `services/notification/src/notification/{realtime/realtime.gateway.ts,events/domain-events.handler.ts,services/notification.service.ts,notification.module.ts}`, test mới, `package.json`, lockfile.

| Chiều | Kết quả |
|---|---|
| Security | Token chỉ đọc từ `handshake.auth` (không query string, không log); kiểm bằng `JwtTokenVerifier` chung với REST (chữ ký, `iss`, hạn). Lỗi lạ → `AUTH_TOKEN_INVALID`, không lộ chi tiết. Client không tự chọn phòng (không có `@SubscribeMessage`). `NotificationDto` không lộ `user_id`, `source_event_id`. Không import chéo service |
| Performance | `createMany` vẫn 1 truy vấn (`INSERT … RETURNING *`); bắt tay 0 truy vấn DB; emit O(số dòng) trong bộ nhớ |
| Correctness | Đẩy sau commit, không đẩy khi trùng/rollback/không có dòng mới (unit + infra); `runAfterCommit` không ném nên không lọt vào nhánh retry; join phòng đồng bộ trước mọi emit; khớp `RE.CHAT` v1.2, `RE.NOTIFICATION` v1.4, `RE.MESSAGING` v1.3, C39 |
| Style | Vị trí `src/notification/realtime/` theo `Component_Class_Design.md`; lint, prettier sạch; spec cạnh file |
| Reuse | Dùng lại `JwtTokenVerifier`, `AppException`/`ErrorCode`, `NotificationDto.from`, `fromRow`; móc sau commit sửa ở template rồi chép (ADR-0014, `diff` = 0); `userRoom`/`roleRoom`/`emitToRoom` export cho chat |

- CRITICAL: 0 · MAJOR: 0
- MINOR 1: Socket.IO mặc định `serveClient: true` → notification phục vụ `/ws/socket.io.js` (cổng không publish; qua gateway là HTTP → `401`). Vô hại; không đổi vì thiết kế không yêu cầu.
- MINOR 2: consumer `await` việc sau commit trước khi ack → một `AfterCommit` chậm (gọi mạng) sẽ giữ message lâu hơn. Hiện chỉ có `emit` đồng bộ; ghi chú ở doc của `AfterCommit` ("không ghi DB") — chat giữ cùng quy ước.
- Ghi nhận (có từ trước, không thuộc T4.4a): upgrade `/ws` ở gateway không qua rate limit (`RE_Gateway_Code_Walkthrough.md`).

