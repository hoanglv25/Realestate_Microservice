---
task: T6.1 Hạ tầng đo (k6, ảnh chụp dữ liệu, thư mục kết quả)
updated: 2026-12-01
percent: 90
---

## Đang làm
- A chạy thử lại (kiểm che token), lint/format/build/contracts; commit, PR.

## Đã xong (phiên này)
- Tick T4.4a (PR #51, `43d066c`); ghi chú bàn giao chat ở `PHASE-4.md` T4.4b; C40 (phòng tin nhắn chat) chờ A chốt.
- C41 chốt: `SEED_LOAD_TENANTS`; kết quả thô commit vào `infra/k6/results/`.
- `RE.IDENTITY` v2.8; seed người thuê tải (TDD): unit 33/33, infra 10/10 (máy ảo, Postgres nhúng).
- `infra/k6/`: `lib/common.js`, `e1-concurrent-deposit.js`, `snapshot.mjs`, `run.mjs`, `README.md`; `pnpm exp:run`, `exp:snapshot`; eslint cho k6/Node; hướng dẫn thí nghiệm §1–2 viết lại.

- Máy A: seed 50 người thuê tải; identity `test` 432/432, `seed-users` infra 10/10; `exp:run e1 --trial`: 1×201, 49×409, p50 442 ms, p95 481 ms, file thô đủ 7.
- Phát hiện token trong `summary.json` → `sanitizeResults`; `.prettierignore` cho `results/`.
- Walkthrough mới `RE_Experiment_Tools_Code_Walkthrough.md`, cập nhật identity; code-review 0 CRITICAL, 0 MAJOR, 2 MINOR.

## Còn lại
- Chạy thử trên máy A; xem file thô; identity `test` + `test:infra` trên máy A; lint/format/build/contracts; walkthrough (infra/k6 + identity seed); code-review; PR.

## Blockers
_không có_

## Sửa B1, B2 chat (2026-12-02)
- [x] RE.CHAT v1.5 (thiết kế trước code, CHANGELOG)
- [x] B1: `participantId`, `listingId` về chữ thường (`chat.dto.ts`) — unit `chat.dto.spec.ts` 2/2
- [x] B2: `typing` kiểm quyền có nhớ + giới hạn tra (`chat-rules.ts`, `chat.gateway.ts`) — unit `chat-rules.spec.ts` 12/12, `chat.gateway.spec.ts` 4/4
- [x] notification `test` 272/272, `test:e2e` 116/116
- [x] `test:infra` 62/62 (chat 17/17, test 9, 10)
