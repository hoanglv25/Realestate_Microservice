---
task: T2.9 listing — job nhả tin HELD mồ côi quá hạn
updated: 2026-11-30 14:25
percent: 90
---

## Đang làm
- Commit; A push + PR; A xác nhận dòng log `warn` của `HoldReleaseJob`.

## Đã xong (phiên này)
- C28 chốt (c), T2.9 (`09a3446`); thiết kế `RE.LISTING` v2.3 + architecture, project-structure, glossary (`b85e595`). A duyệt kế hoạch (thêm `@nestjs/schedule` 6.1.3; chép `IntervalJob`).
- Bước 0: `package.json` listing + `pnpm-lock.yaml` (+3 dòng, tạo ở bản sao Linux).
- Vòng 1 env: RED 8 fail → GREEN 30/30.
- Vòng 2 `IntervalJob` (chép từ rental): RED TS2307 → GREEN 5/5.
- Vòng 3 `HoldReleaseJob`: RED TS2307 → GREEN 10/10 (`src/listing/jobs`).
- Vòng 4 module + `setup-env`/`setup-infra-env` tắt lịch: `tsc` 0 lỗi, `test:e2e` 114/114.
- Vòng 5–6: viết trước `test/listing-hold-release.infra-spec.ts` (test 51–54), rồi migration `1733700000000`.
- Compose, `.env.example` gốc và listing: hai biến.
- Bản sao Linux: `test` 489 PASS / 6 fail môi trường (`env.bootstrap`, mốc 471/6); eslint 0; prettier sạch; build OK; `contracts:check` OK.

- A: `test:infra` 172/172; compose: tin mồ côi quá 10 phút → `AVAILABLE`, quá 2 phút giữ `HELD`.
- Walkthrough listing, tech-debt #29, code-review (0 CRITICAL, 0 MAJOR).

## Còn lại
- Push, PR, merge; tick `implementation/progress.md` T2.9 sau merge.

## Blockers
- `test:infra`, compose chỉ chạy trên máy A.
