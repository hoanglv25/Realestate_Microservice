---
task: Sửa B1, B2 chat (sau T4.4b, PR #54)
created: 2026-12-02
status: done
phase: implementation/PHASE-4.md#T4.4b
---

## Mô tả
Sửa hai lỗi tìm thấy khi review PR #54 (T4.4b, đã merge): B1 `participantId` viết hoa lọt kiểm "tự nhắn cho mình" (trả nhầm hội thoại hoặc `500`); B2 chặn spam `typing` ghi mốc trước khi kiểm quyền nên UUID ngẫu nhiên gây 1 truy vấn/gói và bộ nhớ socket phình. Task ngoài kế hoạch, A yêu cầu 2026-12-02.

## Thiết kế liên quan
`design/NOTIFICATION/RE.CHAT/` v1.5 (sửa trước code, `CHANGELOG.md`).

## Definition of Done
- [x] Test 9, 10 (`RE.CHAT/Component_Class_Design.md §3`) pass (`test:infra` 62/62, chat 17/17; test 10 lúc đầu lỗi chập chờn 6 > 5 do truy vấn báo online lúc nối socket lọt vào lúc đếm, sửa test chờ yên rồi mới đếm, chạy riêng 3 lần xanh); unit `chat-rules.spec.ts` (12), `chat.dto.spec.ts` (2), `chat.gateway.spec.ts` (4) pass
- [x] `pnpm --filter @realestate/notification test` 272/272, `test:e2e` 116/116, `test:infra` 62/62 xanh
- [x] lint, prettier, `tsc --noEmit`, build notification, `contracts:check` sạch trên file sửa (lint/format gốc chỉ báo `scripts/*-test-ui` cục bộ, không trong repo)
- [x] Walkthrough notification cập nhật; code-review 5 chiều (không CRITICAL/MAJOR)

## Các bước thực hiện (tổng quan)
- [x] 1. Đọc context, đối chiếu thiết kế
- [x] 2. Quét tái sử dụng + kế hoạch chi tiết (A duyệt 2026-12-02)
- [x] 3. Code + test theo TDD (RED rồi GREEN cho chat-rules, DTO, gateway)
- [x] 4. Chạy test và lệnh kiểm chứng, xác nhận PASS
- [ ] 5. Walkthrough, code-review, commit (không push khi chưa hỏi)

## Tái sử dụng
| Thành phần | Kết luận | Ghi chú |
|---|---|---|
| Đưa chuỗi về chữ thường trong DTO | DÙNG LẠI mẫu | `identity/src/identity/dto/register.dto.ts:22` dùng `@Transform` trim + `toLowerCase`; notification chưa có helper chung, viết hàm cục bộ trong `chat.dto.ts` (một chỗ dùng, không phải thành phần dùng chung) |
| Chặn tần suất | MỞ RỘNG | `chat-rules.ts` `allowTyping` (hàm thuần) — thêm hàm thuần cạnh nó, không tạo util chung |
| Kiểm quyền hội thoại | DÙNG LẠI | `ConversationService.assertCanRead` |

## Kế hoạch chi tiết
1. Thiết kế v1.5: `API_Spec.md` §1 route 1, §3; `Component_Class_Design.md` §2, test 9, 10; `Processing_Flow.md` §5; `CHANGELOG.md`.
2. B1 `src/chat/dto/chat.dto.ts`: `@Transform` đưa `participantId`, `listingId` về chữ thường trước `@IsUUID`.
3. B2 `src/chat/domain/chat-rules.ts`: `parseTyping` đưa `conversationId` về chữ thường; thêm `allowLookup` (≤ 5 lần/giây mỗi socket), `rememberReadable` (≤ 100 hội thoại); `allowTyping` giữ nguyên nhưng gọi sau kiểm quyền.
4. B2 `src/chat/realtime/chat.gateway.ts`: parse → đã nhớ? bỏ qua DB : `allowLookup` → `assertCanRead` → nhớ → `allowTyping` → emit.
5. Test (TDD): unit `chat-rules.spec.ts`; infra `test/chat.infra-spec.ts` test 9, 10.
6. Số truy vấn: REST không đổi; `typing` 1 truy vấn lần đầu mỗi hội thoại mỗi socket, chưa nhớ ≤ 5/giây.

## Code review 5 chiều (2026-12-02)
- Security: B1 đóng (id chữ hoa không lọt kiểm tự nhắn); B2 đóng (tra quyền typing có giới hạn, bộ nhớ socket có trần). Không secret, không log dữ liệu nhạy cảm.
- Performance: `typing` 1 truy vấn lần đầu mỗi hội thoại mỗi socket, sau đó 0; hội thoại chưa nhớ ≤ 5/giây. REST không đổi.
- Correctness: phòng nhớ không lỗi thời (người tham gia không bị xóa; admin mới vào SUPPORT đã ở `role:ADMIN`). Hai `typing` đồng thời vào hội thoại chưa nhớ có thể tra 2 lần (vẫn trong trần 5/giây). MINOR: không.
- Style: prettier, eslint, tsc sạch.
- Reuse: `assertCanRead`, mẫu `@Transform` của identity; hàm mới là hàm thuần trong `chat-rules.ts`.

> Lưu 2026-12-02 khi bắt đầu T2.11: đã merge vào `develop` ở PR #55 (`f2be7c8`).
