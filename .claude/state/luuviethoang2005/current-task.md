---
task: T6.1 Hạ tầng đo (k6, ảnh chụp dữ liệu, thư mục kết quả)
created: 2026-12-01
status: in_progress
phase: implementation/PHASE-6.md#T6.1
---

## Mô tả
Dựng "đồ nghề đo" cho thí nghiệm lỗi: kịch bản k6 chạy trong Docker trên network `realestate-net`, script chụp dữ liệu từ các DB trước/sau mỗi lần chạy, thư mục kết quả thô có kèm thông tin môi trường. T6.2 (E1–E3) và T6.3 (E4–E10) dùng lại. DoD của task: chạy thử một lần, có file thô.

## Thiết kế liên quan
Không có `design/` cho hạ tầng đo. Căn cứ: `guides/RE_Failure_Experiment_Guide.md` §1–3, §8; Báo cáo v2 §5.4.3 (E1–E3 bắt buộc); C24 (timeout khi đo E1, E2 — thuộc T6.2); C34 (đo trên compose, không trên Render). Seed người thuê cho k6: `design/IDENTITY/RE.IDENTITY` (mục seed) — sửa tài liệu trước nếu chọn phương án (a) ở Kế hoạch.

## Definition of Done
- [x] Chạy thử một lần trên compose (E1 qua gateway), có file thô: tóm tắt k6, ảnh chụp trước/sau, `meta.json` *(máy A 2026-12-01 07:45Z: 1×201, 49×409 `RENTAL_DEPOSIT_IN_PROGRESS`, p50 442 ms, p95 481 ms; tin `AVAILABLE`→`HELD`, 1 đơn hoạt động, ví khớp — `results/_trial/e1-20261201-074527-gateway/`)*
- [x] Ảnh chụp dữ liệu đủ 6 chỉ số ở `RE_Failure_Experiment_Guide.md §2`
- [x] Test của phần code sửa (seed người thuê) pass (dán output)
- [ ] `pnpm lint`, `pnpm format:check`, `pnpm build`, `pnpm contracts:check` không lỗi *(eslint services+infra sạch; format:check chỉ báo `scripts/*-test-ui` cục bộ, không trong repo)*
- [x] Hướng dẫn chạy cập nhật (`RE_Failure_Experiment_Guide.md` §1–2, bỏ `[cần xác nhận]` tên network)

## Các bước thực hiện (tổng quan)
- [x] 1. Đọc context, đối chiếu hướng dẫn thí nghiệm
- [x] 2. Quét tái sử dụng + kế hoạch chi tiết (chờ duyệt)
- [x] 3. Tài khoản người thuê cho k6 (theo phương án A chốt; TDD nếu sửa code identity)
- [x] 4. Script chụp dữ liệu + script chạy (snapshot trước → k6 → snapshot sau → meta)
- [x] 5. Kịch bản k6 E1 + thư viện dùng chung (đăng nhập nhiều người, chọn tin, UUID)
- [x] 6. Chạy thử trên compose (máy A), xem file thô
- [ ] 7. Cập nhật hướng dẫn, walkthrough, code-review, PR

## Tái sử dụng

| Thành phần cần | Đã có | Quyết định |
|---|---|---|
| Tài khoản người thuê cho k6 | `seed:users` (identity, 3 chủ trọ + 5 người thuê cố định, `ON CONFLICT DO NOTHING`, ghi `identity.registered`) | **MỞ RỘNG** (phương án a) — chỉ 5 người thuê, E1 cần 50 |
| Tin để đặt cọc | `seed:listings` (listing, 30 tin Hà Nội) + `GET /api/v1/listings` công khai | **DÙNG LẠI**: k6 tự chọn tin `AVAILABLE` loại `RENT` qua API, hoặc nhận `LISTING_ID` |
| Truy vấn DB từ script | `infra/scripts/check-infra.ps1/.sh` (`docker exec re-postgres psql`) | **DÙNG LẠI cách làm** (superuser qua socket trong container, không cần mật khẩu trong script) |
| Script Node ở repo | `scripts/generate-jwt-keys.mjs`, `contracts/scripts/*.mjs` (luật eslint cho `.mjs`) | **DÙNG LẠI** kiểu viết; thêm `infra/k6/**/*.mjs` vào cùng khối eslint |
| k6, kịch bản, thư mục kết quả | Không có (`infra/k6/` chỉ `.gitkeep`) | **VIẾT MỚI** |

## Kế hoạch chi tiết

**Quyết định cần A chốt trước khi code** (ghi C41 vào `van-de-can-quyet-dinh.md` khi chốt):
1. Tài khoản người thuê cho E1 (50 người cùng đặt cọc): (a) mở rộng `seed:users` — biến `SEED_LOAD_TENANTS=<n>` (mặc định 0) tạo thêm `k6-tenant-001…n@seed.realestate.local`, id cố định theo số thứ tự, cùng `SEED_USER_PASSWORD`; (b) dùng 5 người thuê seed, mỗi người 10 request (khác bản chất "50 người", 1 người nhiều đơn). Đề xuất (a).
2. Kết quả thô: (a) commit vào `infra/k6/results/` (JSON nhỏ, là bằng chứng cho báo cáo, §8 "kèm commit"); (b) không commit (`.gitignore`), chỉ đính kèm báo cáo. Đề xuất (a); lần chạy thử T6.1 lưu ở `results/_trial/`.

**File tạo / sửa** (theo phương án đề xuất):

| File | Việc |
|---|---|
| `project-knowledge/design/IDENTITY/RE.IDENTITY/*` + `CHANGELOG.md` | (1a) Thêm `SEED_LOAD_TENANTS` vào mục seed (MINOR) — sửa **trước** code |
| `services/identity/src/identity/seed/seed-users.data.ts`, `seed-users.ts` (+ `.spec.ts`) | (1a) Hàm sinh `n` người thuê tải (id `b1000000-0000-4000-8000-<12 số>`, email `k6-tenant-NNN@…`); `seedUsers` nhận `loadTenants`; giới hạn 0–200. TDD |
| `services/identity/src/scripts/seed-users.ts`, `.env.example` (ghi chú) | Đọc `SEED_LOAD_TENANTS` |
| `services/identity/test/seed-users.infra-spec.ts` | Thêm ca: `n = 3` tạo đúng 3, chạy lại không tạo thêm |
| `infra/k6/lib/common.js` | `BASE_URL`, `loginMany(emails, password)` (tuần tự trong `setup`, kiểm 200), `pickListing()` (tin `AVAILABLE` `RENT` hoặc `LISTING_ID`), `uuid()` (không import từ internet) |
| `infra/k6/e1-concurrent-deposit.js` | E1: `per-vu-iterations`, `VUS` (mặc định 50) người, mỗi người 1 `POST /api/v1/deposits` có `Idempotency-Key`; đếm theo status (`Counter` có tag), `http_req_duration` p50/p95; `TARGET=gateway\|rental` (gọi thẳng `http://rental:3003`) |
| `infra/k6/snapshot.mjs` | 6 chỉ số `§2` qua `docker exec re-postgres psql -At` (superuser); ra JSON; `--out <file>` |
| `infra/k6/run.mjs` | `node infra/k6/run.mjs e1 [--label x]`: tạo `results/<exp>/<thời gian>-<label>/`, snapshot trước → `docker run --rm --network realestate-net grafana/k6:<tag cố định> run --summary-export …` → snapshot sau → `meta.json` (commit, nhánh, giờ, biến đo: `HTTP_TIMEOUT_MS`, `*_CALL_TIMEOUT_MS`, `RATE_LIMIT_*`, `HOLD_TTL_SECONDS`, số VU, phiên bản k6; không ghi mật khẩu) |
| `infra/k6/README.md` | Cách chạy, cấu trúc kết quả, biến môi trường |
| `package.json` (gốc) | `"exp:run": "node infra/k6/run.mjs"`, `"exp:snapshot": "node infra/k6/snapshot.mjs"` |
| `eslint.config.mjs` | Khối cho `infra/k6/**/*.mjs` (Node) và `infra/k6/**/*.js` (k6: `__ENV`, `__VU`, `__ITER`, module `k6/*`) |
| `project-knowledge/guides/RE_Failure_Experiment_Guide.md` | §1–2: lệnh thật, bỏ `[cần xác nhận]` network (`realestate-net` đã có `name:` cố định trong compose) |

**Playbook TDD (bật):** áp cho code identity (seed). Script k6/snapshot là công cụ đo ngoài `services/*/src` (hook không áp); kiểm bằng chạy thật (bước 6).

**Số truy vấn:** không thêm endpoint. Seed chạy một lần ngoài request.

**Lưu ý đo (ghi vào README, không chặn T6.1):**
- Rate limit gateway theo IP 100/60 s cho route công khai: `setup` đăng nhập 50 người → chạy 3 lần liền nhau trong 1 phút sẽ `429`. Chờ ≥ 60 s giữa các lần (hoặc A chốt nâng `RATE_LIMIT_IP` khi đo, ghi vào `meta.json`).
- Mỗi lần E1 dùng một tin `AVAILABLE` khác (tin đã có đơn thì `409` cả 50); 30 tin seed đủ cho nhiều lần. Reset sạch bằng `down -v` khi cần (§1).
- Đơn thành công gọi payOS thật (môi trường thử nghiệm) → p95 có độ trễ internet tới payOS; T6.2 ghi rõ khi phân tích.

**Test sẽ chạy:** identity `test` (seed spec), `test:infra` (`seed-users.infra-spec.ts`); `pnpm lint`, `format:check`, `build`, `contracts:check`; chạy thử `pnpm exp:run e1 --label trial` trên compose (máy A).

## Blockers / Ghi chú
- A chốt C41 (a)+(a) và duyệt kế hoạch 2026-12-01.
- k6 image cố định `grafana/k6:1.8.2` (bản ổn định cuối nhánh 1.x; 2.x bỏ API cũ). Máy ảo không cho tải/chạy k6 → kịch bản k6 chỉ kiểm bằng lint; chạy thật ở bước 6 (máy A).
- Đã kiểm trên máy ảo: identity seed unit 33/33, `seed-users.infra-spec` 10/10 (Postgres nhúng, gồm 12c); `run.mjs#aggregate` với raw giả (1×201, 49×409, p50/p95 đúng, loại request setup); `snapshot.mjs` với Postgres nhúng (phát hiện tin 2 đơn hoạt động, ví khớp, bảng thiếu → `error`).
- Chạy thử phát hiện `summary.json` chứa 50 access token (k6 chép `setup_data`) → thêm `sanitizeResults` (giữ `listingId`, che chuỗi dạng JWT ở mọi file); đã làm sạch thư mục chạy thử (0 token). Chạy thử lại 07:51Z (máy A): 0 token (`Select-String eyJ` = 0), 1×201, 49×409, p50 72 ms, p95 111 ms (lần đầu chậm do service nguội → T6.2 làm nóng trước).
- `format:check` vấp `raw.json` (NDJSON) → `.prettierignore` thêm `infra/k6/results`.
- Máy A: identity `test` 432/432, `seed-users.infra-spec` 10/10.

## Code review (5 chiều, 2026-12-01)

Phạm vi: `infra/k6/*`, `services/identity/src/identity/seed/*`, `src/scripts/seed-users.ts`, `test/seed-users.infra-spec.ts`, `eslint.config.mjs`, `package.json`, `.prettierignore`.

| Chiều | Kết quả |
|---|---|
| Security | **Đã sửa trong task (CRITICAL nếu commit):** token trong `summary.json` → `sanitizeResults` + quét JWT mọi file. Mật khẩu seed chỉ qua biến môi trường (`docker run -e SEED_USER_PASSWORD` không giá trị trên dòng lệnh), không ghi file. `meta.config` lọc tên giống bí mật. `snapshot.mjs` chỉ SELECT, `listingId` chỉ nhận UUID trước khi ghép SQL; superuser qua socket trong container, không mật khẩu. Người thuê tải chỉ tạo khi đặt biến (mặc định 0), tối đa 200 |
| Performance | Không thêm endpoint. Seed: một hash argon2 cho mọi tài khoản, một transaction |
| Correctness | Seed: kiểm `loadTenants` trước khi chạm DB, cùng quy tắc chạy lại/xung đột như 8 tài khoản cố định (test 12c). Đo: đăng nhập ngoài số đo; đếm từ `raw.json`; phân vị như k6 (kiểm bằng dữ liệu giả); ảnh chụp sau chờ `--settle` |
| Style | `infra/k6/` đúng `project-structure.md` (đã cập nhật dòng); lint (2 khối mới), prettier sạch; spec seed cạnh file |
| Reuse | Dùng lại `seed:users` (mở rộng), cách `docker exec psql` của `check-infra`, kiểu script `.mjs` của `contracts/scripts` |

- CRITICAL: 0 (lỗ token đã sửa trước commit) · MAJOR: 0
- MINOR 1: `readRootEnv` (đọc `.env` gốc) giống hàm trong trang test cục bộ và `setup-infra-env.ts` của service — khác runtime (script Node ngoài workspace vs TS trong service), chấp nhận.
- MINOR 2: `meta.git.dirty` chỉ xét `services/`, `infra/compose` (thay đổi tài liệu/kết quả không ảnh hưởng số đo) — có chú ý ở code.

