# ADR-0017: API nội bộ `/internal/*` xác thực bên gọi bằng token bí mật theo từng service

| | |
|---|---|
| **Trạng thái** | Accepted |
| **Ngày** | 2026-11-28 |
| **Người quyết định** | A (duyệt 2026-11-28) |
| **Liên quan** | ADR-0012 (contract-first), ADR-0014 (template dùng chung), `implementation/van-de-can-quyet-dinh.md` C30, `standards/security-policy.md` §2, §6, `RE.SERVICE_TEMPLATE` v2.3, `contracts/openapi/*-internal.v1.yaml` |

## Bối cảnh

Mọi route `/internal/*` của identity, listing, payment, rental đều gắn `@Public()` và dựa hoàn toàn vào mạng: compose không publish cổng của service con, gateway trả `404` cho `/internal/*` (`security-policy.md §6`, hạn chế đã biết). Một số API nội bộ thao tác trên dữ liệu nhạy cảm và tiền:

- `GET /internal/users/{id}/bank-account` (identity) trả số tài khoản **đã giải mã**; `ownerId` có sẵn trong kết quả tìm kiếm công khai của listing.
- `POST /internal/listings/{id}/holds` (listing) giữ chỗ với `heldUntil` do bên gọi đặt.
- `POST /internal/payment-orders/{depositId}/cancel`, `POST /internal/refund-requests` (payment) hủy link payOS, mở yêu cầu hoàn 70%.

Dự định deploy lên Render: service nào deploy dạng Web Service sẽ có URL công khai riêng, request tới thẳng service mà không qua gateway. Khi đó giả định "chỉ service khác mới gọi được `/internal/*`" sai, và mọi API trên mở cho bất kỳ ai (review 2026-11-28, C1). Cấu hình mạng (Private Service) là cần nhưng chỉ là một lớp: sai cấu hình một lần là lộ.

## Quyết định

Chúng tôi sẽ:

1. Mỗi service gọi API nội bộ có một **token bí mật riêng** (`INTERNAL_AUTH_TOKEN`, ≥ 32 ký tự base64url) và gửi trong header **`X-Internal-Token`**. `InternalHttpService` của template tự gắn header, bên gọi không tự viết.
2. Service nhận khai các bên được gọi vào bằng `INTERNAL_CALLER_TOKENS=<tên>:<token>,...`. Bên gọi được nhận diện bằng token khớp với tên nào; so bằng `timingSafeEqual` trên sha256 của hai bên, so hết mọi mục.
3. Route nội bộ khai bên gọi được phép bằng decorator **`@InternalApi('<tên>', ...)`** (thay `@Public()`); guard toàn cục **`InternalServiceGuard`** của template kiểm:
   - thiếu hoặc sai token → `401 INTERNAL_AUTH_INVALID` (một mã, không cho biết lý do);
   - đúng token nhưng bên gọi không có trong danh sách của route → `403 INTERNAL_CALLER_FORBIDDEN`;
   - service chưa có `INTERNAL_CALLER_TOKENS` → `503 INTERNAL_AUTH_NOT_CONFIGURED` (không mở toang, như `AUTH_NOT_CONFIGURED` của JWT);
   - đường dẫn dưới `/internal` mà thiếu `@InternalApi` → `403` và log `error` (fail closed).
4. Bên gọi nhận một trong ba lỗi trên → `InternalHttpService` không retry, log `error`, ném `503 UPSTREAM_UNAVAILABLE` với `details.outcome = 'NOT_EXECUTED'` (guard từ chối trước handler nên lệnh chắc chắn chưa chạy). Người dùng cuối không thấy `401` của lớp nội bộ.
5. identity, listing, rental, payment **bắt buộc** biến token tương ứng lúc khởi động. Token chỉ nằm trong `.env` (đã ignore), compose ghép từ hai biến gốc `INTERNAL_TOKEN_RENTAL`, `INTERNAL_TOKEN_PAYMENT`. Header bị ẩn trong log.
6. Hợp đồng `contracts/openapi/*-internal.v1.yaml` khai `securitySchemes.InternalToken` và response `401`/`403`/`503`.

Bên gọi được phép (2026-11-28): identity ← payment; listing ← rental; payment ← rental; rental ← payment.

### Phương án đã loại

| Phương án | Lý do loại |
|---|---|
| Giữ nguyên, chỉ tin mạng (Private Service trên Render) | Một lớp bảo vệ; sai cấu hình deploy một lần là lộ số tài khoản và API tiền. Vẫn làm Private Service, nhưng không thay được xác thực ở ứng dụng |
| JWT ngắn hạn cho service (mỗi service một khóa ký, `aud` = service đích) | An toàn hơn (token hết hạn, không gửi bí mật dài hạn), nhưng thêm 4 cặp khóa, phân phối khóa công khai và code ký/kiểm. Quá nặng với phạm vi đồ án |
| mTLS giữa các service | Cần CA, cấp và xoay chứng chỉ; Render và compose không có sẵn; vượt phạm vi |
| Một token chung cho mọi service | Không phân biệt được bên gọi nên không có allowlist theo route; lộ một service là lộ tất cả |
| Dùng lại header `Authorization` | Đang dành cho JWT người dùng (`JwtAuthGuard`); trộn hai loại làm guard phức tạp và dễ nhầm |

## Hệ quả

**Tích cực**

- `/internal/*` không còn mở cho người ngoài kể cả khi service con lỡ có URL công khai.
- Phân quyền theo bên gọi: payment không giữ chỗ được ở listing, rental không đọc được số tài khoản ở identity.
- Không thêm thư viện; một chỗ sửa ở template, chép sang service theo ADR-0014.

**Tiêu cực / đánh đổi**

- Token tĩnh, không hết hạn: lộ `.env` là lộ token. Xoay bằng tay (đổi `.env` của cả hai đầu, khởi động lại cùng lúc); ghi ở `security-policy.md §6`.
- Mọi môi trường (laptop, compose `apps`, Render, CI chạy `test:infra`) phải cấu hình token, thiếu thì service dừng lúc khởi động (chủ ý).
- Lỗi cấu hình token giữa hai service hiện ra cho người dùng là `503`; chẩn đoán qua log `error` của bên gọi.

**Cần theo dõi**

- Deploy Render: chỉ gateway là Web Service; các service còn lại là Private Service (lớp mạng, ngoài ADR này).
- Notification (chưa tạo): nếu có API nội bộ thì gắn `@InternalApi` và thêm biến khi tạo từ template.
- Nếu sau này cần token hết hạn hoặc không muốn gửi bí mật dài hạn: chuyển sang JWT service, giữ nguyên header và mã lỗi.
