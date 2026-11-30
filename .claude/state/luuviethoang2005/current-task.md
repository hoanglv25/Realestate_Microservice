---
task: T2.10 identity — thời gian chờ gửi lại OTP theo email (C21)
created: 2026-11-30
status: in_progress
phase: implementation/PHASE-2.md#T2.10 (task ngoài kế hoạch, A đồng ý — C21 2026-11-30)
branch: feature/T2.10-resend-otp-cooldown-by-email (từ `develop` tại `0d6a8dd`)
---

## Mô tả

`resend-otp` kiểm thời gian chờ theo email chuẩn hóa, trước khi tra tài khoản, cho mọi email → `429` không còn lộ email có tài khoản. Đăng ký cũng đặt thời gian chờ theo email.

## Thiết kế liên quan

`design/IDENTITY/RE.IDENTITY/` v2.7 (`API_Spec.md §1` route 11, `§1.6`, `§9`; `Component_Class_Design.md §3`, test 17, 25–27). Commit `ea8b3bd`, `35eee82`.

## Definition of Done

- [x] Test 17, 25, 26 (unit) pass: `email-verification.service.spec.ts` 14/14 · [ ] test 25–27 hạ tầng chờ A chạy `test:infra`
- [ ] Mọi test identity pass: `test` 400 PASS / 7 fail môi trường (chỉ `env.bootstrap.spec.ts`, như mốc), `test:e2e` 116/116 · `test:infra` chờ A
- [x] `pnpm lint`, `format:check`, `build`, `contracts:check` không lỗi (bản sao Linux, 2026-11-30)
- [x] Walkthrough identity cập nhật (`RE_Identity_Code_Walkthrough.md`, dòng trỏ `project-knowledge/CLAUDE.md §2.5`)

## Tái sử dụng

> Quét 2026-11-30 · Nguồn: `services/identity/src`, `services/_template-nest/src` · Cách tra: Grep `hashToken`, `normalizeEmail`, `sha256`, `cooldown` · Vùng mù: không

| Thành phần cần | Nhóm | Vị trí đã có |
|---|---|---|
| Băm SHA-256 hex | DÙNG LẠI | `services/identity/src/identity/stores/redis-refresh-token.store.ts#hashToken` |
| Chuẩn hóa email (`trim` + chữ thường) | DÙNG LẠI quy tắc | `services/identity/src/identity/dto/register.dto.ts#normalizeEmail` (DTO đã chuẩn hóa; store chuẩn hóa lại cho chắc vì `issue` nhận email từ DB) |
| Thời gian chờ `SET NX EX` | MỞ RỘNG | `RedisOtpStore#tryStartCooldown`, `#save`: đổi khóa từ `userId` sang email |

## Kế hoạch chi tiết

Playbook `tdd` (`warn`). Unit chạy ở bản sao Linux của Claude; `test:infra` (Redis, Postgres thật) A chạy.

| # | Hành vi | Test | File code |
|---|---|---|---|
| 1 | Email không tồn tại / đã xác minh: lần 1 im lặng, lần 2 → `429`, không gửi thư (test 25, 26); `issue` đặt thời gian chờ theo email, gửi lại ngay → `429` (test 17) | `email-verification.service.spec.ts` (`test`; `FakeOtpStore` khóa theo email) | `email-verification.service.ts#resend` (kiểm cooldown trước `findUserByEmail`), `#issue` |
| 2 | Interface: `save(userId, otpHash, ttlSeconds, cooldown: { email, seconds })`, `tryStartCooldown(email, seconds)` | (theo 1) | `stores/otp.store.ts` |
| 3 | Key `identity:otp-cooldown:<sha256(email chuẩn hóa)>`; `A@x.com ` và `a@x.com` chung key; key không chứa email (test 26, 27) | `test/otp.store.infra-spec.ts` (`test:infra`, A chạy) | `stores/redis-otp.store.ts` |
| 4 | Đầu-cuối: email lạ hai lần → `202`, `429`; email đã xác minh → như vậy; sau đăng ký gửi lại → `429` (test 25–27) | `test/otp.infra-spec.ts` (`test:infra`, A chạy) | — |

Số truy vấn: route 11 vẫn ≤ 1 truy vấn DB (tra user), thêm 0; Redis 1 `SET NX` trước. Không đổi env, mã lỗi, hợp đồng.

## Blockers / Ghi chú

- `test:infra`, push, PR: A làm.
- Code review 5 chiều (2026-11-30): 0 CRITICAL, 0 MAJOR, 1 MINOR — `hashToken` nằm ở `redis-refresh-token.store.ts`, `redis-otp.store.ts` import chéo giữa hai store; chấp nhận (đã có tiền lệ ở `password-reset`), dời sang `common/` khi có chỗ thứ ba.
