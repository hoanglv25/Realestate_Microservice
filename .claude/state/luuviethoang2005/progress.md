---
task: Ngoài kế hoạch — bỏ bước chủ trọ xác nhận đơn (B2, BR-11), làm sạch sau PR #53
updated: 2026-12-02 19:30
percent: 100
---

## Đang làm
- Bước hiện tại: xong — chờ A review PR nhánh `feature/B2-remove-landlord-acknowledge`.
- Tóm tắt: tài liệu, contract, code, test, walkthrough, code-review đã xong; mọi lệnh kiểm chứng xanh.

## Đã xong (phiên này)
- Kế hoạch A duyệt; kiểm cột `seller_acknowledged_at` trên Postgres thật → xóa (A yêu cầu).
- Tài liệu: B2 + mục D; `RE.BUSINESS_RULES`, `RE.SRS`; `RE.DEPOSIT_LIFECYCLE` v2.0; `RE.DEPOSIT_SAGA` v2.0; `RE.PAYOUT` v1.5; `data-model`, glossary, `coding-convention`, `requirements-traceability`; 2 guide.
- Contract `rental-internal.v1.yaml` 2.2.0; `contracts:check` xanh.
- Code (TDD): rental bỏ route 7, `ACKNOWLEDGE`, `RENTAL_NOT_HANDED_OVER`, `sellerAcknowledgedAt`; migration `1766000000000`; payment `EligibilityMissing`, bỏ `[cần xác nhận]` payout; gateway test định tuyến.
- Test: rental 704 + 116 + 63, payment 339 + 116 + 79, gateway 295 + 146 — tất cả PASS. lint, format, build, contracts: 0 lỗi.
- Walkthrough rental, payment cập nhật; `project-knowledge/CLAUDE.md §2.5`.
- Code review 5 chiều: 0 CRITICAL, 0 MAJOR, 1 MINOR (thứ tự triển khai). Tech-debt #32–#34.

## Còn lại
- A review, merge PR. Sau merge: không có mục `implementation/progress.md` để tick (task ngoài kế hoạch).
- Báo B dọn code chết ở FE (#33). Báo cáo cuối kỳ sửa BR-11, BR-15, Bảng 3.5, 3.9.

## Blockers
_không có_
