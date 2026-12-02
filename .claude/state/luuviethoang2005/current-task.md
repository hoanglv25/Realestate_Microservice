---
task: T2.11 listing: danh sách tin cho quản trị viên duyệt (C48)
created: 2026-12-02
status: in_progress
phase: implementation/PHASE-2.md#T2.11
---

## Mô tả
Thêm route 13 `GET /api/v1/admin/listings` cho quản trị viên: danh sách tin mọi chủ trọ kèm trạng thái duyệt, lọc `approvalStatus` (`PENDING_REVIEW`/`APPROVED`/`REJECTED`), phân trang; `PENDING_REVIEW` sắp cũ nhất trước. Task ngoài kế hoạch, A chốt C48 2026-12-02. Nhánh `feature/T2.11-admin-listing-list` (từ `origin/develop` `e1cc923`).

## Thiết kế liên quan
`design/LISTING/RE.LISTING/` v2.4 (`API_Spec.md §1, §1.4, §1.5`; `Component_Class_Design.md` bảng v2.4, test 55–58; `Processing_Flow.md §5`; `CHANGELOG.md` v2.4).

## Đánh giá sơ bộ
- Service: listing (một controller, một service đọc, một DTO query). Không migration, không đổi `contracts/`, không sự kiện, không sửa gateway (dòng 6 `/api/v1/admin/listings/*` đã có).
- Phụ thuộc T2.2 đã tick (`progress.md` dòng 47).

## Definition of Done
- [x] Test 55–58 của `RE.LISTING/Component_Class_Design.md §3` pass (55: 8/8 unit; `findForAdmin` unit 4 ca trong `listing-query.service.spec.ts` 10/10; 56–58 trong `listing-crud.infra-spec.ts` 66/66, chạy 5 lần xanh)
- [x] Mọi test listing pass: `test` 31 suite 518/518, `test:e2e` 13 suite 116/116, `test:infra` 12 suite 175/175 (một lượt trước đó test 47 cũ đỏ 4 > 3 do tech-debt #26, chạy lại xanh)
- [x] `pnpm lint`, `pnpm format:check`, `pnpm build`, `pnpm contracts:check`: build listing, contracts 4/4 OK; lint, prettier sạch trên mọi file của task (lỗi còn lại chỉ ở `scripts/*-test-ui`, `.claude/logs`, `qa/`, `Claude outputs/` cục bộ, không trong repo)
- [x] `openapi:export` xuất lại `services/listing/openapi.json` (file bị `.gitignore`, không commit)
- [ ] Compose kiểm chứng: qua gateway token ADMIN `?approvalStatus=PENDING_REVIEW` → `200`, cũ nhất trước; token LANDLORD → `403`
- [x] Walkthrough listing cập nhật (CLAUDE.md §8): `RE_Listing_Code_Walkthrough.md` (header, §1, §3 ba dòng, §4 bốn quyết định, §5 sáu câu vấn đáp, §6 hai hạn chế), dòng §2.5 `project-knowledge/CLAUDE.md`

## Các bước thực hiện (tổng quan)
- [x] 0. Tài liệu trước: C48, `PHASE-2.md` T2.11, `RE.LISTING` v2.4 + `CHANGELOG.md`
- [x] 1. Đọc context, đối chiếu thiết kế
- [x] 2. Quét tái sử dụng + kế hoạch chi tiết (người dùng duyệt 2026-12-02)
- [x] 3. Code + test theo TDD (3 vòng RED → GREEN: DTO, `findForAdmin`, route; refactor `import type`)
- [ ] 4. Chạy test và lệnh kiểm chứng, xác nhận PASS
- [x] 5. Walkthrough, `code-review` 5 chiều (2026-12-02: không CRITICAL/MAJOR; MINOR: `findForAdmin` cùng khuôn `findMine`, tách có chủ ý), commit (người dùng cho phép 2026-12-02, chưa push)

## Tái sử dụng
> Quét 2026-12-02 · Nguồn: `services/listing/src/` (gồm `common/`), `services/_template-nest/src/common/response/`, `services/identity/src/identity/dto/` (chỉ phát hiện trùng) · Cách tra: Grep `approvalStatus|APPROVAL_STATUSES|IsIn(|PageQueryDto|ApiEnvelope|findMine|listingColumns`, đọc `listing-query.service.ts`, `listings.admin.controller.ts`, `list-mine.query.ts`, `list-districts.query(.spec).ts`, `identity/.../list-users.query.ts`
> Từ khóa: approval, admin list, paginate, query dto, presenter · Vùng mù: không

| Thành phần cần | Nhóm | Vị trí đã có / lý do viết mới |
|---|---|---|
| Phân trang `page`, `pageSize`, `skip` | DÙNG LẠI | `src/common/response/page-query.dto.ts#PageQueryDto` (kế thừa) |
| Giá trị trạng thái duyệt | DÙNG LẠI | `src/listing/entities/listing.enums.ts#APPROVAL_STATUSES`, `ApprovalStatus` |
| Bọc danh sách + `meta` | DÙNG LẠI | `src/common/response/paginated.ts#Paginated` |
| Cột `SELECT` của `ListingDto` | DÙNG LẠI | `src/listing/services/listing.sql.ts#listingColumns`, `ListingRow` |
| Đổi dòng → `ListingDto` + ảnh (1 truy vấn ảnh cho cả trang) | DÙNG LẠI | `src/listing/services/listing.presenter.ts#ListingPresenter.present` |
| Swagger danh sách | DÙNG LẠI | `src/common/response/api-envelope.decorator.ts#ApiEnvelope(ListingDto, { isArray: true })` |
| Chặn vai trò | DÙNG LẠI | `@Roles('ADMIN')` sẵn ở mức class `ListingsAdminController` |
| Query DTO lọc `approvalStatus` | VIẾT MỚI (không phải thành phần dùng chung) | `ListAdminListingsQuery`, một chỗ dùng; mẫu theo `identity/.../list-users.query.ts#ListUsersQuery` (`@IsOptional @IsIn`). Không mở rộng `ListMineQuery` vì route 6 không lọc (C48 chốt không sửa route 6) |
| Đọc danh sách cho quản trị viên | VIẾT MỚI (method) | `ListingQueryService.findForAdmin`, cạnh `findMine`; khác WHERE (không `owner_id`) và hướng sắp xếp. Không gộp với `findMine` để không đổi route 6 đã merge |

## Kế hoạch chi tiết
Bám `RE.LISTING` v2.4 (`API_Spec.md §1.5`, test 55–58). Playbook TDD bật (`warn`): mỗi hành vi RED → GREEN → REFACTOR, dán output.

**Không đụng:** `contracts/` (không đổi API nội bộ, sự kiện), migration, entity, gateway, `.env`.

| # | File | Loại | Nội dung |
|---|---|---|---|
| 1 | `src/listing/dto/list-admin-listings.query.ts` | Mới | `ListAdminListingsQuery extends PageQueryDto`; `approvalStatus?: ApprovalStatus` (`@ApiPropertyOptional({ enum })`, `@IsOptional`, `@IsIn(APPROVAL_STATUSES)`) |
| 2 | `src/listing/dto/list-admin-listings.query.spec.ts` | Mới | Test 55 (unit): 3 giá trị hợp lệ, `FOO`, `pending_review` (chữ thường), `pageSize` 51, tham số lạ → lỗi đúng trường |
| 3 | `src/listing/services/listing-query.service.ts` | Sửa | `findForAdmin(query)`: (a) `SELECT count(*)::int ... WHERE deleted_at IS NULL [AND approval_status = $1]`; tổng 0 → `Paginated([])`, dừng; (b) `SELECT listingColumns('l') ... ORDER BY l.created_at {dir}, l.id {dir} LIMIT OFFSET`, `dir` = `ASC` khi `PENDING_REVIEW`, còn lại `DESC` (chọn từ hằng, không ghép chuỗi người dùng); (c) `presenter.present(rows)` |
| 4 | `src/listing/services/listing-query.service.spec.ts` | Sửa | Unit: không lọc → 2 truy vấn + present, tham số `[pageSize, skip]`, `DESC`; lọc `PENDING_REVIEW` → tham số có trạng thái, `ASC`; lọc `REJECTED` → `DESC`; tổng 0 → 1 truy vấn, không present |
| 5 | `src/listing/controllers/listings.admin.controller.ts` | Sửa | `@Get()` `list(@Query() query: ListAdminListingsQuery)`; inject `ListingQueryService` (đã là provider của `ListingModule`); Swagger: `ApiOperation`, `ApiEnvelope(ListingDto, { isArray: true })`, `400`/`401`/`403` |
| 6 | `test/listing-crud.infra-spec.ts` | Sửa | `describe` mới "v2.4: danh sách cho quản trị viên (test 56–58)": tạo tin 2 chủ trọ ở 3 trạng thái duyệt + 1 `HIDDEN` + 1 xóa mềm; đặt `created_at` bằng SQL cho thứ tự xác định; so trang đầu với kết quả SQL đối chiếu (schema dùng chung với các test khác nên so bằng DB, không đếm cứng); lọc từng trạng thái, phân trang `pageSize=1`, rỗng; `401`, `403 FORBIDDEN_ROLE` (LANDLORD, TENANT), `400`; đếm truy vấn ≤ 3, rỗng = 1 |
| 7 | `services/listing/openapi.json` | Xuất lại | `pnpm --filter @realestate/listing openapi:export` |
| 8 | `project-knowledge/guides/RE_Listing_Code_Walkthrough.md`, `project-knowledge/CLAUDE.md §2.5` | Sửa | Mục T2.11 (route 13), vấn đáp |

**Thứ tự TDD:** (1) test 55 RED → file 1 GREEN; (2) unit service RED → `findForAdmin` GREEN; (3) infra 56–58 RED (route chưa có → `404`) → controller GREEN; (4) refactor nếu trùng với `findMine`.

**Số truy vấn** (`non-functional-standards.md §1`, danh sách ≤ 4): 3 (đếm, dữ liệu, ảnh của trang); 1 khi rỗng. Index có sẵn: `ix_listings_search` (cột đầu `approval_status`), `ix_listings_created` (`created_at DESC, id DESC`, quét ngược được cho `ASC`).

**Kiểm chứng:** `pnpm --filter @realestate/listing test`, `test:e2e`, `test:infra`, `openapi:export`; `pnpm lint`, `format:check`, `build`, `contracts:check`. Compose: build lại `re-listing`, gọi qua gateway 8080 bằng token ADMIN (seed) và LANDLORD.

**Nhánh:** `feature/T2.11-admin-listing-list` (từ `origin/develop` `e1cc923`, đã bỏ upstream để không đẩy nhầm vào `develop`). Commit, push hỏi trước.

## Blockers / Ghi chú
- Kiểm chứng compose cần token ADMIN và LANDLORD (mật khẩu seed đặt riêng mỗi máy) và build lại container `re-listing`: chờ người dùng.
- Test 58 đếm truy vấn bỏ câu quét `outbox_events` (tech-debt #26) và siết thành đúng 3.
- Rỗng (`total` 0 → 1 truy vấn) kiểm ở unit; infra kiểm trang vượt quá (schema dùng chung nên không tạo được tập rỗng).
