---
task: BUG-001 infra: image Postgres/PostGIS chạy được trên ARM (linux/arm64)
created: 2026-12-03
status: done
phase: ngoài kế hoạch — QA `qa/QA_REPORT.md` BUG-001; chốt 2026-12-03 (C50 `van-de-can-quyet-dinh.md`)
---

## Mô tả
`infra/compose/docker-compose.yml:27` dùng `postgis/postgis:16-3.5`, image này chỉ có `linux/amd64`. Trên VM Oracle Ampere (ARM) compose báo `no matching manifest for linux/arm64`, Postgres không lên, 5 service chết theo. Đổi sang image có cả `amd64` và `arm64`, giữ PostGIS 3.5, dùng chung cho laptop và máy ARM. Nhánh `fix/BUG-001-postgis-arm64` từ `develop` (`564d4f7`).

## Thiết kế liên quan
Không có `design/` cho hạ tầng. Liên quan: ADR-0002 (tên image), ADR-0008 (script init), `PHASE-8.md` (deploy Render + Neon, lệch với mục tiêu Oracle ARM ở `qa/01_DISCOVERY_MAP.md` Q9 → C50).

## Definition of Done
- [x] C50 chốt 2026-12-03: deploy Oracle Cloud Always Free, VM ARM + compose; image (a)
- [x] Image có `linux/amd64` + `linux/arm64/v8` (`docker buildx imagetools inspect`)
- [x] ARM (`--platform linux/arm64`, `uname -m` = `aarch64`), volume trống: init đủ 5 DB + `postgis 3.5.3`, `pgcrypto`, `uuid-ossp`; `migration:run` exit 0 cả 5 service (identity 6, listing 9, rental 3, payment 5, notification 4 migration); `listings.location` kiểu `geography`, `ST_DWithin` chạy được
- [x] amd64 (`x86_64`), bản sao `pg_basebackup` của volume dev (58 tin): Postgres lên, cảnh báo collation 2.31 → 2.36 như dự kiến; `REINDEX` + `REFRESH COLLATION VERSION` 7 DB, `postgis_extensions_upgrade()` 3.5.2 → 3.5.3; khởi động lại hết cảnh báo; `ST_DWithin` 5 km ra 25/58 tin. **Lệch kế hoạch:** không đổi volume thật, không chạy lại cả stack (stack dev đang chạy kèm override QA) — người dùng làm theo guide §7.1
- [x] `pnpm build` exit 0; `pnpm contracts:check` 4 spec OK; `docker compose config --images` ra image mới. `pnpm lint` (127) và `format:check` (24 file) chỉ báo file chưa track/ignore (`qa/`, `Claude outputs/`, `.claude/logs`, `scripts/*-test-ui`), không file nào của thay đổi này
- [x] ADR-0002, `RE_Docker_Local_Guide.md` §7.1 + bảng gỡ lỗi, `gotchas.md` (cache nhầm kiến trúc)

## Các bước thực hiện (tổng quan)
- [x] 1. Đọc context, thử nghiệm phương án (scratchpad, không sửa repo)
- [x] 2. Kế hoạch chi tiết (duyệt 2026-12-03)
- [x] 3. Sửa compose + tài liệu
- [x] 4. Kiểm chứng ARM và amd64, xác nhận PASS
- [x] 5. `code-review` 5 chiều (không CRITICAL/MAJOR; MINOR: image cá nhân duy trì — ghim digest giảm rủi ro, đổi lại không tự nhận bản vá; C50 đưa về đúng quy ước mục D), commit (không ghi công AI), push

## Tái sử dụng
Không tạo thành phần dùng chung (không util, helper, client, hằng…). Không cần `reuse-scan`. Dùng lại nguyên `infra/compose/postgres/init/01-create-databases.sh`.

## Kết quả thử nghiệm (2026-12-03, chạy thật trên máy A, Docker 29.4.0 amd64, buildx có `linux/arm64`)

| Kiểm | Kết quả |
|---|---|
| `postgis/postgis:16-3.5` hiện tại | Chỉ `linux/amd64`; bên trong Debian 11 (bullseye), PG 16.9, PostGIS **3.5.2** |
| `postgis/postgis:16-3.7` | Cũng chỉ `linux/amd64` → nâng tag chính thức không giải quyết |
| Tự build `FROM postgres:16-bookworm` + apt `postgresql-16-postgis-3` (phương án cũ) | `postgres:16-bookworm` có `arm64`, nhưng kho apt PGDG **chỉ còn PostGIS 3.7.0** (`apt-cache madison`, arm64). Muốn 3.5 phải lấy từ `apt-archive.postgresql.org`, dễ gãy |
| `imresamu/postgis:16-3.5` | Có `linux/amd64` + `linux/arm64/v8`; Debian 12 (bookworm), PG 16.10, PostGIS **3.5.3**. Digest `sha256:92031b614897082103c00729ea26e62f118ecb59b71e27b5c3ac3a8dc13bff23` |
| Chạy `imresamu/postgis:16-3.5` `--platform linux/arm64` + script init thật | `uname -m` = `aarch64`; tạo đủ 5 DB + `postgis`, `pgcrypto`, `uuid-ossp`; `postgis_lib_version()` = `3.5.3`; `ST_DWithin` 2 điểm cách ~1 km, bán kính 2 km → `t` |

## Kế hoạch chi tiết
_Duyệt 2026-12-03._

1. `infra/compose/docker-compose.yml` dòng 24–27: `image: imresamu/postgis:16-3.5@sha256:92031b61…` (ghim cả tag và digest để tái lập được); sửa chú thích dòng 24 (lý do: image chính thức không có arm64, C50).
2. `project-knowledge/decisions/0002-moi-service-mot-database-chung-container.md`: tên image ở §Quyết định + dòng "Cập nhật 2026-12-03 (C50)".
3. `project-knowledge/guides/RE_Docker_Local_Guide.md`: mục chuyển volume cũ sang image mới — `SELECT postgis_extensions_upgrade();` trong `listing_db` (3.5.2 → 3.5.3); nếu log báo lệch phiên bản collation (glibc bullseye → bookworm) thì `ALTER DATABASE <db> REFRESH COLLATION VERSION` cho từng DB; hoặc xóa volume nếu chấp nhận mất dữ liệu dev.
4. Kiểm chứng ARM: container `--platform linux/arm64` volume trống, cổng tạm `127.0.0.1:5434`; `migration:run` 5 service trỏ cổng đó qua biến môi trường của phiên terminal; truy vấn `ST_DWithin`.
5. Kiểm chứng amd64: chép volume `realestate_postgres_data` sang volume tạm (không đụng volume thật); chạy image mới trên bản sao; nâng extension; sau khi đạt mới đổi trên volume thật, chạy cả stack, health 6 service, tìm kiếm theo bán kính.
6. `pnpm lint`, `format:check`, `build`, `contracts:check`.
7. Walkthrough: không có code TypeScript, chỉ đổi 1 dòng cấu hình → cập nhật `RE_Docker_Local_Guide.md` thay cho file walkthrough mới `[cần xác nhận]`.
8. `code-review` 5 chiều, commit `fix(infra): đổi image PostGIS có bản arm64 (BUG-001)`. Không push.

Playbook: `tdd` bật (`warn`) nhưng chỉ áp cho `.ts` trong `services/*/src/`; task này không chạm file đó.
Số truy vấn: không đổi endpoint, không đổi truy vấn.

## Blockers / Ghi chú
- T2.12 (PR #62 đã merge) còn `in_progress` trong file cũ; đã cất sang `current-task.T2.12.md`, `progress.T2.12.md`. File cũ ghi còn thiếu walkthrough identity và `code-review` — cần A kiểm lại.
- Đích deploy chưa thống nhất: `PHASE-8.md` (A chốt 2026-12-01) là Render + Neon (Postgres managed, không chạy container Postgres → BUG-001 không chặn); `qa/01_DISCOVERY_MAP.md` Q9 (2026-12-03) là Oracle ARM + compose. Ghi C50.
- `imresamu/postgis` do một cá nhân duy trì (theo hiểu biết là người tham gia duy trì `postgis/docker-postgis` `[cần xác nhận]`), không phải image chính thức. Ghim digest để không nhận bản build lạ.
