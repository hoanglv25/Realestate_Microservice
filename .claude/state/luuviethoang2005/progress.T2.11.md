---
task: T2.11 listing: danh sách tin cho quản trị viên duyệt (C48)
updated: 2026-12-02 23:10
percent: 75
---

## Đang làm
- Bước hiện tại: 4. Kiểm chứng compose (qua gateway)
- Tóm tắt: Code và test xong, mọi gói test listing xanh; chờ token ADMIN/LANDLORD để gọi qua gateway sau khi build lại `re-listing`.

## Đã xong (phiên này)
- C48, `PHASE-2.md` T2.11, `RE.LISTING` v2.4 + `CHANGELOG.md`
- `ListAdminListingsQuery` (+ spec), `ListingQueryService.findForAdmin` (+ unit), `GET /admin/listings` ở `ListingsAdminController`
- Test 56–58 (`listing-crud.infra-spec.ts`); unit 518, e2e 116, infra 175 xanh; lint/format/build/contracts sạch trên phần task; `openapi:export`

## Còn lại
- Kiểm chứng compose: `?approvalStatus=PENDING_REVIEW` token ADMIN → 200 cũ nhất trước; token LANDLORD → 403
- Walkthrough listing + dòng ở `project-knowledge/CLAUDE.md §2.5`
- `code-review` 5 chiều, commit (hỏi trước), PR

## Blockers
- Cần mật khẩu tài khoản ADMIN và một LANDLORD seed (hoặc người dùng tự chạy lệnh kiểm chứng)

## Kiểm chứng compose (2026-12-02, làm trong phiên T2.12)
- Qua gateway, token ADMIN: `?approvalStatus=PENDING_REVIEW` 200, 7 tin đều chờ duyệt, cũ nhất trước; không lọc 200 (34 tin, 3 trạng thái), mới nhất trước; `APPROVED` 26, `REJECTED` 1; `FOO` 400; không token, token giả 401. Token LANDLORD → 403 chưa thử qua gateway (không có mật khẩu chủ trọ; đã có ở test 58).
