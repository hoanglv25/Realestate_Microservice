---
task: T2.12 identity: quản trị viên tạo, sửa, xóa tài khoản quản trị viên (C49)
created: 2026-12-02
status: in_progress
phase: implementation/PHASE-2.md#T2.12
---

## Mô tả
Ba route ở identity cho tài khoản `ADMIN`: `POST /admin/users` (quản trị viên đặt mật khẩu, `ACTIVE` ngay), `PATCH /admin/users/:id` (`fullName`, `phone`), `DELETE /admin/users/:id` (xóa mềm `DELETED`, thu hồi phiên, không tự xóa, còn ≥ 1 ADMIN `ACTIVE`). A chốt C49 2026-12-02. Nhánh `feature/T2.12-admin-accounts` xếp chồng trên `feature/T2.11-admin-listing-list`. Người dùng yêu cầu viết unit test cho phần làm.

## Thiết kế liên quan
`design/IDENTITY/RE.IDENTITY/` v2.9 (`API_Spec.md §1, §1.2, §1.7–1.9, §1.11–1.15, §4, §6, §10`; `Component_Class_Design.md §1` bảng v2.9, test 28–38; `Processing_Flow.md §3e`; `CHANGELOG.md` v2.9).

## Đánh giá sơ bộ
- Service: identity (A). Có migration (CHECK `CK_users_status`, 3 cột). Không đổi `contracts/`, sự kiện, gateway (`/api/v1/admin/users/*` đã có mức `admin`).
- Phụ thuộc T2.1, T2.5 đã tick.

## Definition of Done
- [x] Test 28–38 pass: 28 `create-admin.dto.spec.ts` 12/12; 29–32 `user-admin.accounts.spec.ts` 25/25; 33–34 bốn spec auth/google/password-reset/profile 75/75; 35 `user-admin.*.spec.ts` 43/43; 36–38 `admin-accounts.infra-spec.ts` 11/11 (đồng thời 3 lượt)
- [x] Mọi test identity pass: `test` 36 suite 479/479, `test:e2e` 13 suite 116/116, `test:infra` 15 suite 218/218
- [x] lint identity sạch; format sạch trên file của task (6 cảnh báo còn lại là file cục bộ ngoài repo); `build` exit 0; `contracts:check` 4/4 OK; `tsc --noEmit` sạch
- [x] `openapi:export` xuất lại (có `POST`, `PATCH`, `DELETE /api/v1/admin/users`)
- [x] Walkthrough identity cập nhật (header, §1, §3 năm dòng, §4 năm quyết định, §5 năm câu, §6 ba hạn chế) + dòng §2.5

## Các bước thực hiện (tổng quan)
- [x] 0. Tài liệu trước: C49, `PHASE-2.md` T2.12, `RE.IDENTITY` v2.9 + `CHANGELOG.md`, BR-01, thuật ngữ
- [x] 1. Đọc context, đối chiếu thiết kế
- [x] 2. Quét tái sử dụng + kế hoạch chi tiết (người dùng duyệt 2026-12-02)
- [x] 3. Migration `1732000000003`
- [x] 4. Code + unit test theo TDD (5 vòng RED → GREEN: DTO; create/update/delete; danh sách/khóa/mở khóa; auth/google/reset/profile; route)
- [x] 5. Test hạ tầng, kiểm chứng PASS (lần đầu đỏ 1 ca do test đăng nhập sai mật khẩu, sửa test)
- [x] 6. Walkthrough, `code-review` 5 chiều (2026-12-02: không CRITICAL/MAJOR; MINOR: `CreateAdminDto` import hằng từ `seed-admin.ts`, `updateAdmin` lặp phần gom trường của `ProfileService`), commit (chưa push)

## Tái sử dụng
> Quét 2026-12-02 · Nguồn: `services/identity/src/` (gồm `common/`), `services/_template-nest/src/common/idempotency/` · Cách tra: Grep `PasswordService|uniqueViolationConstraint|UpdateProfileDto|ADMIN_PASSWORD_MIN_LENGTH|normalizeEmail|Idempotent|revokeAllForUser|cannotLockSelf|userNotFound`, đọc `user-admin.service.ts`, `profile.service.ts`, `register.dto.ts`, `seed/seed-admin.ts`, `auth.service.ts`, `idempotent.decorator.ts`
> Từ khóa: admin, create user, soft delete, password hash, unique violation, idempotent · Vùng mù: không

| Thành phần cần | Nhóm | Vị trí đã có / lý do viết mới |
|---|---|---|
| Băm mật khẩu argon2id | DÙNG LẠI | `src/identity/services/password.service.ts#PasswordService.hash` |
| Phân biệt trùng email / số | DÙNG LẠI | `src/identity/services/unique-violation.ts#uniqueViolationConstraint` + `emailTaken()`, `phoneTaken()` ở `errors/identity.errors.ts` |
| Độ dài mật khẩu quản trị viên | DÙNG LẠI | `src/identity/seed/seed-admin.ts#ADMIN_PASSWORD_MIN_LENGTH`, `PASSWORD_MAX_LENGTH` (`dto/register.dto.ts`) |
| Trường `email`, `fullName`, `phone` + chuẩn hóa | DÙNG LẠI | `PickType(RegisterDto, ['email','fullName','phone'])` (`@nestjs/swagger`), giữ `@Transform(normalizeEmail/trim)` |
| Body sửa `{ fullName?, phone? }` | DÙNG LẠI | `src/identity/dto/update-profile.dto.ts#UpdateProfileDto` |
| Chống gửi lặp khi tạo | DÙNG LẠI | `src/common/idempotency/idempotent.decorator.ts#Idempotent` |
| Thu hồi mọi phiên | DÙNG LẠI | `RefreshTokenStore.revokeAllForUser` (như `lock`) |
| Mã lỗi `404`, `409` cũ | DÙNG LẠI | `userNotFound()`, `phoneTaken()` |
| `CreateAdminDto` | VIẾT MỚI (DTO, một chỗ dùng) | Ghép `PickType` + `password` 12–128; không sửa `RegisterDto` (có `role` tự đăng ký) |
| 4 mã lỗi | VIẾT MỚI | `IDENTITY_ACCOUNT_DELETED`, `IDENTITY_NOT_ADMIN_ACCOUNT`, `IDENTITY_CANNOT_DELETE_SELF`, `IDENTITY_LAST_ADMIN` trong catalog `API_Spec.md §4` |
| `createAdmin`, `updateAdmin`, `deleteAdmin` | VIẾT MỚI (method) | Trong `UserAdminService` cạnh `lock`/`unlock`; không dùng `ProfileService.update` cho route 18 vì cần điều kiện `role = 'ADMIN'` và `404`/`409` khác |

## Kế hoạch chi tiết
Bám `RE.IDENTITY` v2.9. Playbook TDD bật: unit RED → GREEN cho từng hành vi (người dùng yêu cầu unit test), sau đó test hạ tầng.

| # | File | Loại | Nội dung |
|---|---|---|---|
| 1 | `src/database/migrations/1732000000003-admin-account-management.ts` | Mới | §6 v2.9: CHECK thêm `DELETED`, `created_by`, `deleted_at`, `deleted_by`; `down` đưa `DELETED` về `LOCKED` |
| 2 | `src/identity/entities/user.entity.ts` | Sửa | `USER_STATUSES` + `DELETED`; 3 cột |
| 3 | `src/identity/errors/identity.errors.ts` | Sửa | 4 mã + hàm tạo lỗi |
| 4 | `src/identity/dto/create-admin.dto.ts` + `.spec.ts` | Mới | Test 28 |
| 5 | `src/identity/services/user-admin.service.ts` + `user-admin.service.spec.ts` (+ `user-admin.lock.spec.ts`) | Sửa | `createAdmin`, `updateAdmin`, `deleteAdmin` (transaction `FOR UPDATE`, commit rồi `revokeAllForUser`); `list` loại `DELETED`; `lock`/`unlock` `404` khi `DELETED`. Test 29–32, 35 |
| 6 | `src/identity/services/auth.service.ts` + spec | Sửa | `login` `DELETED` → `403` sau mật khẩu; `refresh`, `me` coi `DELETED` như không còn. Test 33, 34 |
| 7 | `src/identity/services/google-auth.service.ts` + spec | Sửa | `DELETED` → `403` (7a). Test 33 |
| 8 | `src/identity/services/password-reset.service.ts` + spec | Sửa | `DELETED` không gửi. Test 34 |
| 9 | `src/identity/services/profile.service.ts` + spec | Sửa | `WHERE status <> 'DELETED'`. Test 34 |
| 10 | `src/identity/controllers/users.admin.controller.ts` | Sửa | Route 17 (`@Idempotent()`, `201`), 18 (`200`), 19 (`@HttpCode(204)`); Swagger |
| 11 | `test/admin-accounts.infra-spec.ts` | Mới | Test 36–38 (HTTP qua app thật, Postgres + Redis; đồng thời; migration; số truy vấn) |
| 12 | `openapi.json`, `guides/RE_Identity_Code_Walkthrough.md`, `project-knowledge/CLAUDE.md §2.5` | Sửa | Xuất lại; walkthrough |

**Số truy vấn** (ghi ≤ 6): tạo 1; sửa ≤ 3; xóa 3 trong transaction. Danh sách giữ ≤ 2.

**Kiểm chứng:** lệnh ở `PHASE-2.md` T2.12. Không cần `pnpm add`.

## Blockers / Ghi chú
- Kiểm chứng compose qua gateway 2026-12-02 (người dùng đưa tài khoản ADMIN dev): migration `1732000000003` chạy trên DB dev bằng `migration:run`; build lại `re-identity`, `re-listing` từ nhánh này; script `verify-gateway.mjs` (scratchpad) 29/29 PASS: T2.11 (lọc 3 trạng thái, thứ tự, 400, 401) và T2.12 (tạo 201 + gọi lại cùng khóa, thiếu khóa 400, `role` 400, trùng email 409, đăng nhập được, sửa 200, TENANT 409, tự xóa 409, xóa 204, đăng nhập lại 403, refresh 401, danh sách không còn, sửa 404, xóa lại 204, không token 401). Chưa thử token LANDLORD qua gateway (không có mật khẩu chủ trọ; đã có ở test 36). DB dev còn tài khoản `t212-verify-4112fd3c@example.com` trạng thái `DELETED`.
- Log identity có cảnh báo `query failed` kèm email + hash khi `INSERT` trùng email: hành vi có từ trước, ghi tech-debt #32.
