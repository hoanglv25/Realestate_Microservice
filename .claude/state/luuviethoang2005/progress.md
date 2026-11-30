---
task: T2.10 identity — thời gian chờ gửi lại OTP theo email (C21)
updated: 2026-11-30
percent: 85
---

## Đang làm
- A chạy `pnpm --filter @realestate/identity test:infra`; push, PR.

## Đã xong (phiên này)
- C21 chốt, thêm T2.10 (`ea8b3bd`); thiết kế `RE.IDENTITY` v2.7 (`35eee82`); tick T1.8 (`5d284d1`). A duyệt kế hoạch.
- Vòng unit: RED 2 fail (test 25, 26) → GREEN `email-verification.service.spec.ts` 14/14.
- Interface `OtpStore` (`cooldown: {email, seconds}`, `tryStartCooldown(email, …)`), `RedisOtpStore` key `otp-cooldown:<sha256(email chuẩn hóa)>`, `resend` kiểm thời gian chờ trước khi tra tài khoản.
- Test hạ tầng viết trước: `otp.store.infra-spec.ts` (đổi 8 `save`, 6 `tryStartCooldown`, thêm test 26–27), `otp.infra-spec.ts` (test 25, 26 thay test "email lạ/ACTIVE → 202").
- Bản sao Linux: `tsc` 0 lỗi; `test` 400 PASS / 7 fail môi trường (`env.bootstrap`); `test:e2e` 116/116; eslint 0; prettier sạch; build OK; `contracts:check` OK.
- Walkthrough identity, `project-knowledge/CLAUDE.md §2.5`, tech-debt #17 resolved; code-review 0 CRITICAL, 0 MAJOR, 1 MINOR.

## Còn lại
- `test:infra` (A); push, PR, merge; tick `implementation/progress.md` T2.10 sau merge.

## Blockers
- `test:infra` chỉ chạy trên máy A.
