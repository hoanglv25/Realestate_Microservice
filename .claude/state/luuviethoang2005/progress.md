---
task: BUG-001 infra: image Postgres/PostGIS chạy được trên ARM
updated: 2026-12-03
percent: 100
---

## Đang làm
- Bước hiện tại: xong — commit và push nhánh `fix/BUG-001-postgis-arm64`, chờ PR vào `develop`
- Tóm tắt: compose dùng `imresamu/postgis:16-3.5` ghim digest; kiểm init + migration 5 service trên arm64, dữ liệu dev trên amd64.

## Đã xong (phiên này)
- C50 chốt: Oracle Cloud Always Free, VM ARM + compose; image (a)
- `infra/compose/docker-compose.yml`, ADR-0002, `RE_Docker_Local_Guide.md` §7.1, `gotchas.md`, `van-de-can-quyet-dinh.md` C50 + mục D
- Kiểm chứng: xem `current-task.md` DoD

## Còn lại
- Máy dev: làm `RE_Docker_Local_Guide.md` §7.1 cho volume cũ
- `PHASE-8.md` viết lại cho Oracle (ngoài phạm vi BUG-001)

## Blockers
_không_
