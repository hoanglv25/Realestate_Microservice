---
task: T1.7 Tiền cọc tự tính bằng 10% giá thuê
updated: 2026-11-30 01:15
percent: 90
---

## Đang làm
- Commit, A push + mở PR; compose kiểm chứng.

## Đã xong (phiên này)
- Thiết kế `RE.LISTING` v2.2, BR-04, C33, T1.7 (`880e5a0`, `ea911e6`, `b0b5027`, `1c5493d`); A duyệt kế hoạch.
- Vòng 1 `listing-deposit.rules.ts`: RED (thiếu module) → GREEN 7/7.
- Vòng 2–3 DTO: RED 19 fail → GREEN 136/136.
- Vòng 4 `listing-edit.rules.ts`: RED TS2345 → GREEN 27/27.
- Vòng 9 seed: RED 1 fail → GREEN 15/15; bỏ `depositAmountVnd` của 30 tin, seed ghi `depositOf`.
- Vòng 5–8: test hạ tầng viết trước (`listing-crud` test 41–44, 47; `listing-internal` test 45; mới `listing-deposit-migration` test 46; fixture, seed infra); rồi `listing-command.service.ts` (tạo, sửa giá, 2b) và migration `1733600000000`. RED của tầng hạ tầng chưa quan sát được (không có Postgres ở môi trường Claude).
- Bản sao Linux: `tsc` (src + test) 0 lỗi; `test` 471 PASS / 6 fail môi trường (`env.bootstrap`, mốc 459/6); `test:e2e` 114/114; eslint 0; prettier sạch; `build` OK; `contracts:check` 4 spec OK.

- A chạy `test:infra` listing 168/168, `rental test` 699/699 PASS.
- Walkthrough listing + `CLAUDE.md §2.5`; code-review 5 chiều (0 CRITICAL, 0 MAJOR).

## Còn lại
- A push, PR, merge; compose kiểm chứng; tick `implementation/progress.md` T1.7 sau merge; báo nhóm giao diện bỏ ô tiền cọc.

## Blockers
- `test:infra`, compose chỉ chạy trên máy A.
