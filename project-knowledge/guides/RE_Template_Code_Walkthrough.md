# Giải thích code — `_template-nest` (khung kỹ thuật dùng chung)

> Đọc khi: tạo service mới từ template, sửa phần dùng chung (`src/common`, `src/messaging`, `src/storage`, `src/health`), review hoặc chuẩn bị vấn đáp về phần kỹ thuật chung. Viết ở T1.6 (2026-11-28); phần xác thực API nội bộ (§1.2, §4, §5) là phần mới của T1.6, các phần khác mô tả code đã có.

| | |
|---|---|
| **Chủ sở hữu / Cập nhật** | hoang.lv — 2026-12-03 (BUG-009: `DB_MIGRATIONS_RUN`, `buildTypeOrmOptions`); 2026-12-01 (T4.4a: móc `AfterCommit` cho `EventConsumer`); 2026-11-30 (T1.8: vân tay idempotency gồm đường dẫn thật, C29) |
| **Thành phần** | `services/_template-nest/` (mọi service chép `src/common`, `src/messaging`, `src/storage`, `src/health`, `src/redis`, `src/database` từ đây, ADR-0014) |
| **Task** | T1.6, T1.8 (`implementation/PHASE-1.md`), T4.4a (`PHASE-4.md`, phần messaging); các task trước: T1.1, T1.2, T1.4 |
| **Thiết kế** | `design/SHARED/RE.SERVICE_TEMPLATE/` (v2.4), `design/SHARED/RE.MESSAGING/` (v1.3), ADR-0011, ADR-0013, ADR-0014, ADR-0016, ADR-0017 |
| **Commit / PR** | T1.6: PR #36. T1.8: nhánh `feature/T1.8-idempotency-fingerprint`. T4.4a: nhánh `feature/T4.4a-realtime-gateway` |

## 1. Luồng chung

### 1.1 Một request

`main.ts` nạp và kiểm env (`config/env.bootstrap.ts`) **trước** khi import `AppModule` (module DB/Redis/RabbitMQ/S3 bật theo env lúc import). `app.setup.ts` gắn middleware bằng `app.use` (correlation ID, access log) để phủ cả `/health`, `/internal/*` và 404. Guard toàn cục chạy theo thứ tự `InternalServiceGuard` → `JwtAuthGuard` → `RolesGuard`; sau đó `ValidationPipe`, handler, `ResponseEnvelopeInterceptor` bọc `{ data, meta }`; mọi lỗi qua `AllExceptionsFilter` thành `{ error, meta }`.

```mermaid
sequenceDiagram
    participant C as Gateway / service khác
    participant M as Middleware (app.use)
    participant I as InternalServiceGuard
    participant J as JwtAuthGuard + RolesGuard
    participant H as Controller → Service
    participant E as ResponseEnvelopeInterceptor
    participant F as AllExceptionsFilter
    C->>M: request (+ X-Request-ID, Authorization hoặc X-Internal-Token)
    M->>I: correlationId, access log
    alt /internal/*: thiếu/sai token, sai bên gọi, chưa cấu hình
        I-->>F: 401 / 403 / 503 INTERNAL_*
    end
    I->>J: route công khai hoặc nội bộ hợp lệ
    alt JWT thiếu/sai/hết hạn, thiếu vai trò (route không @Public)
        J-->>F: 401 / 403
    end
    J->>H: xử lý
    H-->>E: dữ liệu thuần
    E-->>C: { data, meta }
    F-->>C: { error, meta } + X-Request-ID
```

### 1.2 Gọi service khác (T1.6)

Service A gọi B qua `InternalHttpService` (chỉ trong `clients/`). Wrapper gắn `X-Request-ID` và `X-Internal-Token` (= `INTERNAL_AUTH_TOKEN` của A), đặt timeout, thử lại lệnh idempotent khi timeout/mất kết nối/502–504. B chạy `InternalServiceGuard`: tìm bên gọi có token khớp trong `INTERNAL_CALLER_TOKENS`, so với `@InternalApi(...)` của route. B từ chối xác thực → A không thử lại, log `error`, ném `503 UPSTREAM_UNAVAILABLE` `NOT_EXECUTED`.

```mermaid
sequenceDiagram
    participant A as Service A (InternalHttpService)
    participant B as Service B (InternalServiceGuard)
    A->>B: + X-Request-ID, X-Internal-Token
    alt token khớp, bên gọi được phép
        B-->>A: { data, meta }
    else 401 INTERNAL_AUTH_INVALID / 403 INTERNAL_CALLER_FORBIDDEN / 503 INTERNAL_AUTH_NOT_CONFIGURED
        B-->>A: { error: INTERNAL_* }
        A->>A: log error, không thử lại
        A-->>A: 503 UPSTREAM_UNAVAILABLE, outcome NOT_EXECUTED
    else 4xx khác
        B-->>A: { error } (giữ nguyên status, code)
    else timeout / 502–504
        A->>A: thử lại nếu idempotent, rồi 503/504 (outcome theo C14)
    end
```

## 2. Cây thư mục

```text
services/_template-nest/
├─ src/
│  ├─ main.ts, app.module.ts, app.setup.ts, swagger.setup.ts
│  ├─ config/          # env.bootstrap, env.validation (Joi), feature-flags, service-info
│  ├─ common/
│  │  ├─ auth/         # JWT + InternalServiceGuard, @InternalApi, internal-auth.config (T1.6)
│  │  ├─ errors/       # AppException, error-codes, AllExceptionsFilter, pipes
│  │  ├─ http/         # InternalHttpService
│  │  ├─ idempotency/  # @Idempotent, interceptor, fingerprint
│  │  ├─ lifecycle/    # ShutdownLoggerService
│  │  ├─ logging/      # pino, correlation ID, access log
│  │  └─ response/     # envelope, phân trang
│  ├─ database/        # TypeORM (bật khi có DATABASE_URL), migration mẫu + outbox/inbox
│  ├─ health/          # /health + HealthRegistry
│  ├─ messaging/       # RabbitMQ, outbox relay, consumer + inbox
│  ├─ redis/           # ioredis (bật khi có REDIS_URL)
│  ├─ storage/         # S3 (Cloudflare R2), bật khi có S3_ENDPOINT
│  ├─ example/         # MẪU — xóa khi tạo service thật
│  └─ scripts/export-openapi.ts
├─ test/               # *.e2e-spec.ts, *.infra-spec.ts, helpers/
├─ scripts/ensure-env.mjs
├─ Dockerfile, Dockerfile.dockerignore
├─ .env.example, nest-cli.json, package.json, tsconfig*.json, openapi.json, README.md
```

## 3. Chức năng từng file

### 3.1 Khởi động, cấu hình

| File | Làm gì | Gọi tới / được gọi bởi | Ghi chú |
|---|---|---|---|
| `src/main.ts` | Tạo app, gắn pino, Swagger (nếu bật), shutdown hooks, listen | `env.bootstrap` (import đầu tiên), `configureApp` | `abortOnError=false`, `bufferLogs` |
| `src/app.module.ts` | Ghép module; DB/Redis/RabbitMQ/S3 chỉ nạp khi có env | `feature-flags.ts` | Filter, pipe, interceptor qua `APP_*` để test giống thật |
| `src/app.setup.ts` | Middleware `app.use`, prefix `/api/v1` (trừ `/health`, `/internal/*`) | `main.ts`, `test/helpers/create-test-app.ts` | Dùng chung cho chạy thật và test |
| `src/swagger.setup.ts` | Swagger UI `/api/docs` | `main.ts` | Ảnh Docker tắt (`SWAGGER_ENABLED=false`) |
| `src/config/env.bootstrap.ts` | Nạp `.env`, kiểm bằng `envSchema`, sai thì in gọn và thoát 1 | `main.ts` | Service thật thêm `check<Miền>Env` (biến bắt buộc riêng) |
| `src/config/env.validation.ts` | Joi cho mọi biến chung, mặc định, `formatEnvErrors` | `ConfigModule`, `env.bootstrap` | T1.6: `INTERNAL_AUTH_TOKEN` (pattern), `INTERNAL_CALLER_TOKENS` (custom gọi `parseInternalCallerTokens`) |
| `src/config/config.module.ts` | `ConfigModule.forRoot({ validate })` toàn cục | `AppModule` | Giá trị chốt lúc import `AppModule` |
| `src/config/feature-flags.ts` | `isDatabaseEnabled()`… theo env | `AppModule` | |
| `src/config/service-info.ts` | Phiên bản service (`SERVICE_VERSION` hoặc `package.json`) | `/health`, Swagger | |
| `src/config/env.bootstrap.spec.ts` | Chạy `env.bootstrap.ts` thành tiến trình riêng: thiếu/sai → mã 1, không stack | | Cần `ts-node`; máy có `NODE_PATH` lạ có thể nạp nhầm `typescript` |
| `src/config/env.validation.spec.ts` | Mặc định, biến trống, URL, S3, API nội bộ (T1.6) | | |

### 3.2 `common/auth`

| File | Làm gì | Gọi tới / được gọi bởi | Ghi chú |
|---|---|---|---|
| `auth.module.ts` | Toàn cục: `JwtTokenVerifier`, cấu hình JWT, `INTERNAL_AUTH_CONFIG`, ba `APP_GUARD` theo thứ tự `InternalServiceGuard` → `JwtAuthGuard` → `RolesGuard` | `AppModule` | T1.6 thêm guard đầu và provider cấu hình |
| `internal-auth.config.ts` | `parseInternalCallerTokens` (`tên:token,...` → `{ name, digest }`), hằng `INTERNAL_TOKEN_HEADER`, pattern, token DI | `auth.module.ts`, `env.validation.ts`, guard, `InternalHttpService` | T1.6. Chỉ giữ sha256, không giữ token gốc; lỗi không chứa token |
| `internal-api.decorator.ts` | `@InternalApi(...callers)` = `@Public()` + metadata danh sách bên gọi | Controller nội bộ của service | T1.6. Không có bên gọi → ném lúc khai báo |
| `internal-service.guard.ts` | 6 dòng của `API_Spec §3a`: công khai cho qua; `/internal` thiếu decorator → 403; chưa cấu hình → 503; sai/thiếu token → 401; sai bên gọi → 403; đạt → `request.internalCaller` | `AuthModule` (APP_GUARD) | T1.6. `timingSafeEqual` trên sha256, duyệt hết danh sách |
| `jwt.config.ts` | Chọn nguồn khóa JWT (PEM, file, HS256 dev) và chốt thuật toán | `auth.module.ts` | |
| `jwt-token.verifier.ts` | Kiểm chữ ký, hạn, `iss`, claims `sub/roles/exp` | `JwtAuthGuard`, `AccessGuard` (gateway) | |
| `jwt.guard.ts` | Route không `@Public()` cần `Authorization: Bearer` hợp lệ | APP_GUARD | |
| `roles.guard.ts`, `roles.decorator.ts` | `@Roles(...)`: cần một trong các vai trò | APP_GUARD | |
| `public.decorator.ts` | `@Public()`: bỏ `JwtAuthGuard` | Controller, `@InternalApi` | Route nội bộ dùng `@InternalApi`, không dùng `@Public()` trần |
| `current-user.decorator.ts`, `authenticated-user.ts` | `@CurrentUser('sub')`, kiểu `AuthUser` | Controller | |
| `*.spec.ts` (3 file) | Verifier JWT; parser token; 6 dòng của guard, header mảng, message cố định | | T1.6 thêm 2 file |

### 3.3 `common/http`, `errors`, `logging`, `response`, `idempotency`, `lifecycle`

| File | Làm gì | Gọi tới / được gọi bởi | Ghi chú |
|---|---|---|---|
| `http/internal-http.service.ts` | Gọi service khác: timeout, retry lệnh idempotent, `X-Request-ID`, `X-Internal-Token`, đổi lỗi thành `AppException` kèm `outcome` | `clients/` của service | T1.6: header không ghi đè được; lỗi xác thực nội bộ → `503 NOT_EXECUTED`, không retry, log `error` |
| `http/internal-http.module.ts` | Đăng ký `HttpModule` + service | `AppModule` | |
| `http/internal-http.service.spec.ts` | `outcome` qua nhiều lần thử (C14), lỗi xác thực nội bộ (T1.6) | | |
| `errors/error-codes.ts` | Mã lỗi dùng chung | Toàn bộ | T1.6: `INTERNAL_AUTH_INVALID`, `INTERNAL_CALLER_FORBIDDEN`, `INTERNAL_AUTH_NOT_CONFIGURED` |
| `errors/app.exception.ts` | Lỗi chuẩn `{ code, message, details }` | Toàn bộ | |
| `errors/all-exceptions.filter.ts` | Mọi lỗi → `{ error, meta }`; hạ tầng → 503/504; 5xx không lộ chi tiết | APP_FILTER | |
| `errors/validation-pipe.factory.ts` | `ValidationPipe` whitelist, `forbidNonWhitelisted`, `400 VALIDATION_FAILED` | APP_PIPE | |
| `errors/uuid-param.pipe.ts` (+ spec) | Tham số đường dẫn UUID → `400 VALIDATION_FAILED` | Controller | C19 |
| `errors/error-response.dto.ts` | Kiểu Swagger cho response lỗi | Decorator Swagger | |
| `logging/logger.module.ts` | pino JSON, `correlationId` mọi dòng, redact tới độ sâu 3, serializer lỗi axios | `AppModule` | T1.6: redact `x-internal-token`, `X-Internal-Token` (dạng `["..."]` vì có gạch ngang) |
| `logging/correlation-id.middleware.ts` (+ spec) | Đọc/sinh `X-Request-ID`, mở CLS, gắn header response | `app.setup.ts` | |
| `logging/access-log.middleware.ts` | Một dòng tổng kết mỗi request (bỏ `/health`) | `app.setup.ts` | Không log header |
| `response/*.ts` | Envelope `{ data, meta }`, `@RawResponse`, `@ApiEnvelope`, `Paginated`, `PageQueryDto` (+ spec) | APP_INTERCEPTOR, controller | |
| `idempotency/*.ts` | `@Idempotent()`, interceptor Redis `SET NX`; khóa Redis `idem:<service>:<method>:<mẫu route>:<sub>:<key>`; vân tay `fingerprintRequest(req.path, body)` — đường dẫn thật + body chuẩn hóa (T1.8, C29); `fingerprintBody` giữ cho spec cũ (+ spec) | Route ghi quan trọng (rental: yêu cầu hoàn; payment: rút, admin hoàn tất rút/hoàn) | Cùng key khác `:id` → `422 IDEMPOTENCY_KEY_REUSED` |
| `lifecycle/shutdown-logger.service.ts` | Log khi nhận tín hiệu tắt | `AppModule` | |

### 3.4 `database`, `messaging`, `redis`, `storage`, `health`, `example`, `scripts`

| File | Làm gì | Gọi tới / được gọi bởi | Ghi chú |
|---|---|---|---|
| `database/database.module.ts`, `data-source.ts`, `database.health.ts`, `transformers.ts` | TypeORM (không `synchronize`), data source cho CLI migration, health `db`, transformer `bigint`. `buildTypeOrmOptions` (v2.5): `migrationsRun` lấy từ `DB_MIGRATIONS_RUN` | `AppModule`, CLI | Vì sao mặc định `false`: test e2e và `pnpm dev` không tự đổi schema; compose đặt `true` (C52). `true` thì TypeORM chạy migration còn thiếu khi mở kết nối, một transaction cho cả lô, xong mới tới `app.listen`; lỗi thì rollback, `retryAttempts` 5 lần rồi service dừng. Hạn chế: không khóa giữa tiến trình, nhiều bản sao cùng khởi động có thể cùng chạy migration |
| `database/database.module.spec.ts` | v2.5: `migrationsRun` theo biến, `synchronize`, đường dẫn migrations không đổi | Jest | Tách factory thành hàm xuất để test không cần DB |
| `database/entities/example-item.entity.ts`, `migrations/1730000000000-create-example-item.ts` | Mẫu, xóa khi tạo service | `example/` | |
| `database/migrations/1730000000001-create-messaging-tables.ts` | `outbox_events`, `processed_events` | Messaging | Giữ khi service phát/nghe sự kiện |
| `messaging/*.ts` (+ spec) | Kết nối RabbitMQ (confirm channel), `OutboxService.add` trong transaction, `OutboxRelay` (`SKIP LOCKED`), `EventConsumer` (inbox, retry, DLQ), envelope. T4.4a: `EventHandler` trả `Promise<void \| AfterCommit>`; transaction trả `{ duplicate, after }`, consumer gọi `after` qua `runAfterCommit` **sau** commit, chỉ khi không trùng; lỗi trong `after` → `warn` "Việc sau commit lỗi", kết quả vẫn `processed` (ack) | `RE.MESSAGING` (v1.3 §3) | Handler cũ trả `void` chạy như trước. `event.consumer.spec.ts` +6 ca: chạy sau commit đúng một lần, trùng không chạy, lỗi tạm thời rồi thành công chỉ chạy hàm của lần thành công, lỗi đến cùng không chạy, hàm lỗi vẫn `processed`, handler trả `void` |
| `redis/redis.module.ts`, `redis.service.ts` | ioredis + health `redis` | Idempotency, service | |
| `storage/storage.module.ts`, `storage.service.ts` (+ spec) | S3: presign PUT/GET, put/head/delete, health `s3`; không tạo bucket | listing, payment | ADR-0016 |
| `health/health.controller.ts`, `health.module.ts`, `health.registry.ts` | `GET /health`, `/api/v1/health`; 200/503 theo phụ thuộc đã đăng ký | Docker HEALTHCHECK | |
| `example/*.ts` | Module mẫu: route công khai, route nội bộ `@InternalApi('example-caller')` (T1.6), lỗi nghiệp vụ | `test/example.e2e-spec.ts` | Xóa khi tạo service |
| `scripts/export-openapi.ts` | Sinh `openapi.json` công khai | `pnpm openapi:export` | Route nội bộ bị `@ApiExcludeController` |

### 3.5 Test

| File | Kiểm tra |
|---|---|
| `test/setup-env.ts` | Env cố định trước khi import `AppModule`; T1.6 đặt `INTERNAL_AUTH_TOKEN`, `INTERNAL_CALLER_TOKENS` mẫu |
| `test/setup-infra-env.ts`, `helpers/infra.ts` | Env cho `test:infra` từ `.env` gốc (chỉ đọc), schema riêng |
| `test/helpers/create-test-app.ts` | App test giống thật, log vào bộ nhớ, `overrides` provider |
| `test/helpers/http-upstream.ts` | Service đích giả; T1.6 thêm `/internal-auth-401/403/503`, `/user-auth-401`, route thử ghi đè header |
| `test/helpers/internal-auth.ts` | Token và tên bên gọi dùng trong test, `internalAuth()` tạo header (T1.6) |
| `test/helpers/contracts.ts` | `expectEventMatchesContract`, `expectResponseMatchesOpenApi` |
| `test/internal-auth.e2e-spec.ts` | Qua HTTP: không/sai token 401, bên khác 403 `{ caller }`, đúng 200, hai bên gọi, `/internal` thiếu decorator 403 + log, `/health` không cần token, token không nằm trong log (T1.6) |
| `test/internal-auth-unconfigured.e2e-spec.ts` | Bỏ `INTERNAL_CALLER_TOKENS` trước khi import app → 503, route công khai vẫn chạy (T1.6) |
| `test/http-client.e2e-spec.ts`, `http-client-defaults.e2e-spec.ts` | Retry, timeout, giữ 4xx, `X-Request-ID`; T1.6: gắn `X-Internal-Token`, không ghi đè được, đích từ chối → 503 `NOT_EXECUTED` không retry + log `error`, 401 khác đi nguyên văn |
| `test/logging.e2e-spec.ts` | Log JSON, `correlationId`, redact (T1.6: `x-internal-token`) |
| `test/example.e2e-spec.ts` | Tiêu chí XONG của template; route nội bộ gửi `internalAuth()` (T1.6) |
| `test/auth.e2e-spec.ts`, `errors.e2e-spec.ts`, `response-envelope.e2e-spec.ts`, `idempotency.e2e-spec.ts`, `health.e2e-spec.ts`, `optional-modules.e2e-spec.ts`, `swagger.e2e-spec.ts`, `contracts-helper.e2e-spec.ts` | Như bảng test bắt buộc `RE.SERVICE_TEMPLATE/Component_Class_Design.md §5` |
| `test/messaging.infra-spec.ts`, `storage.infra-spec.ts` | RabbitMQ thật; S3 thật (bỏ qua khi `.env` thiếu cấu hình R2) |
| `test/jest-e2e.json`, `jest-infra.json` | Cấu hình Jest e2e, infra (`maxWorkers: 1`) |

### 3.6 Cấu hình, triển khai

| File | Làm gì | Ghi chú |
|---|---|---|
| `Dockerfile`, `Dockerfile.dockerignore` | Multi-stage, `pnpm deploy --prod`, chạy user `node`, HEALTHCHECK `/health` | Build từ gốc repo |
| `.env.example` | Mẫu biến; T1.6 thêm mục API nội bộ (để trống ở template) | Service thật có giá trị local |
| `scripts/ensure-env.mjs` | Tạo `.env` từ `.env.example` nếu chưa có | Chạy trước `pnpm dev` |
| `package.json`, `nest-cli.json`, `tsconfig.json`, `tsconfig.build.json` | Script, phụ thuộc ghim, cấu hình build | |
| `openapi.json` | Spec công khai đã sinh | Không có route nội bộ |
| `README.md` | Hướng dẫn copy template, quy ước, hạn chế | T1.6 cập nhật dòng API nội bộ và hạn chế |

## 4. Quyết định không hiển nhiên

| Quyết định | Lý do | Phương án đã loại | Căn cứ |
|---|---|---|---|
| Token theo **bên gọi**, bên nhận nhận diện bên gọi bằng token khớp (không có header tên bên gọi) | Allowlist theo route; một header ít chỗ sai hơn; tên không thể khai gian vì gắn với token | Một token chung (không phân biệt bên gọi); thêm header `X-Internal-Caller` (thừa) | ADR-0017 |
| So sha256 rồi `timingSafeEqual`, duyệt **hết** danh sách | Hai bên cùng 32 byte nên không ném vì lệch độ dài, không lộ độ dài token; không dừng sớm để thời gian không phụ thuộc vị trí khớp | So chuỗi `===`; `timingSafeEqual` trực tiếp (ném khi độ dài khác) | `internal-service.guard.ts` |
| `InternalServiceGuard` toàn cục, chạy **trước** `JwtAuthGuard`; `/internal` thiếu decorator → 403 | Quên gắn decorator không được thành lỗ hổng (fail closed) | Guard gắn theo controller (`@UseGuards`): quên là mở | `API_Spec §3a` dòng 2 |
| `@InternalApi` gồm `@Public()` | Route nội bộ không có JWT người dùng; một decorator thay cho hai | Bắt khai cả hai | |
| Chưa cấu hình `INTERNAL_CALLER_TOKENS` → 503, không cho qua | Như `AUTH_NOT_CONFIGURED`: không bao giờ để hở khi thiếu cấu hình | Cho qua khi chưa cấu hình (giữ tương thích) | `security-policy.md §2` |
| Bên gọi đổi lỗi xác thực của đích thành `503 NOT_EXECUTED`, không retry | Người dùng cuối không thấy `401` lớp nội bộ (tưởng hết phiên); guard từ chối trước handler nên chắc chắn chưa chạy → saga bù trừ ngay; cấu hình sai không tự hết nên retry vô ích | Chuyển nguyên `401`/`403` (rental phân loại `BUSINESS_ERROR`, đúng nhưng người dùng thấy sai lỗi) | C14, `API_Spec §3` |
| Chỉ đổi khi **cặp** status + `error.code` khớp (401 + `INTERNAL_AUTH_INVALID`…) | Không nuốt nhầm 401/403 nghiệp vụ của đích | Chỉ xét status | `internal-http.service.ts#internalAuthRejection` |
| `outcome` vẫn `UNKNOWN` nếu lần thử trước có thể đã chạy | Giữ đúng C14: một lần timeout trước đó vẫn có thể đã thực hiện | Luôn `NOT_EXECUTED` | spec "lần 1 timeout, lần 2 bị từ chối" |
| Template chỉ có cơ chế; tên bên gọi và việc bắt buộc biến ở service | Template không chứa client hay luật của service cụ thể | Đặt danh sách bên gọi trong template | `RE.SERVICE_TEMPLATE §4` |
| Test "chưa cấu hình" nằm ở file riêng, bỏ env trước khi import | `ConfigModule` chốt env lúc import; `createTestApp` của listing, payment, gateway không có `overrides` | Override provider (chỉ template, identity có) | `http-client-defaults.e2e-spec.ts` (cùng cách) |
| T4.4a: việc sau commit là **giá trị trả về** của handler, consumer gọi sau `dataSource.transaction` | Handler biết cần làm gì (đẩy WebSocket), consumer biết khi nào đã commit; trả hàm giữ cả hai tách biệt, không cần sự kiện TypeORM. Lần thử lỗi bị rollback nên hàm của nó bị bỏ, không có đẩy "ma". Lỗi trong hàm không retry: dữ liệu đã commit, retry sẽ bị coi là trùng | `afterTransactionCommit` subscriber của TypeORM (gắn `QueryRunner`, khó test); handler tự `emit` (trước commit) | `RE.MESSAGING` v1.3 §3 |
| T1.8: đường dẫn thật vào vân tay, không vào khóa Redis | Khóa giữ theo mẫu route để mọi request cùng thao tác chung một không gian khóa; vân tay khác thì trả `422` rõ ràng thay vì chạy lại hai lần với một key (key là "một thao tác") | Đưa `req.path` vào khóa Redis (dùng lại key cho tài nguyên khác sẽ chạy cả hai, khó phát hiện client sai) | C29, `RE.SERVICE_TEMPLATE` v2.4 |

## 5. Câu hỏi vấn đáp

| Câu hỏi | Trả lời ngắn | Xem thêm |
|---|---|---|
| Gateway đã chặn `/internal/*`, sao service còn kiểm token? | Gateway chỉ chặn request đi qua nó. Service con có URL công khai (Render Web Service) hoặc ai đó vào được mạng nội bộ là gọi thẳng; số tài khoản, giữ chỗ, hủy link payOS sẽ lộ. Không tin mạng | ADR-0017, `security-policy.md §3` |
| Làm sao biết ai đang gọi? | Mỗi service gọi có token riêng; bên nhận so token với `INTERNAL_CALLER_TOKENS` (`rental:<token>`), khớp tên nào là bên đó; route khai `@InternalApi('rental')` | `internal-service.guard.ts` |
| Vì sao không so chuỗi bằng `===`? | `===` dừng ở ký tự sai đầu tiên, thời gian lộ độ dài phần đúng. So sha256 cùng độ dài bằng `timingSafeEqual` | §4 |
| Quên gắn `@InternalApi` thì sao? | Guard thấy đường dẫn dưới `/internal` mà không có metadata → 403 và log `error`, không bao giờ mở | `internal-auth.e2e-spec.ts` |
| Token hai đầu lệch nhau, người dùng thấy gì? | `503 UPSTREAM_UNAVAILABLE`; log bên gọi có `code` (`INTERNAL_AUTH_INVALID`, `INTERNAL_CALLER_FORBIDDEN`, `INTERNAL_AUTH_NOT_CONFIGURED`) để biết sửa đầu nào | `RE_Docker_Local_Guide.md §9` |
| Token có lọt vào log không? | Không: logger redact `x-internal-token`; serializer lỗi axios bỏ `config` (chứa header); message lỗi parser không chứa token. Có test | `logging.e2e-spec.ts` |
| Handler muốn làm gì đó chỉ khi dữ liệu đã lưu chắc chắn (đẩy WebSocket, gọi cache) thì viết thế nào? | Trả về một hàm: `return () => this.realtime.emitNotifications(rows)`. Consumer gọi sau commit, bỏ qua nếu sự kiện trùng hoặc transaction lỗi; không ghi DB trong hàm đó (lỗi chỉ được log) | `RE.MESSAGING` v1.3 §3, `event.consumer.spec.ts` |
| Dùng lại một Idempotency-Key cho hai đơn khác nhau thì sao? | Khóa Redis theo mẫu route nên trùng nhau, nhưng vân tay có đường dẫn thật (`/deposits/A/...` khác `/deposits/B/...`) nên khác → `422 IDEMPOTENCY_KEY_REUSED`; đơn thứ hai không bị trả nhầm kết quả của đơn đầu | T1.8, C29, `test/idempotency.e2e-spec.ts` |
| Migration chạy lúc nào? | Compose đặt `DB_MIGRATIONS_RUN=true`: lúc service mở kết nối DB, TypeORM chạy các migration chưa có trong bảng `migrations`, một transaction cho cả lô, xong mới mở cổng. Lỗi thì rollback, service không lên — không có DB nửa cũ nửa mới. Laptop và test để `false`, chạy tay `migration:run` (C52, QA BUG-009) | `database.module.spec.ts` |

## 6. Hạn chế đã biết

| Hạn chế | Ảnh hưởng | Hướng xử lý |
|---|---|---|
| `DB_MIGRATIONS_RUN=true` không khóa giữa tiến trình | Nhiều bản sao một service cùng khởi động có thể cùng chạy một migration, bản thua lỗi rồi thử lại | Compose và VM deploy chạy một bản sao mỗi service; nhiều bản sao thì chạy migration bằng một job riêng trước khi bật service (C52) |
| Token tĩnh, không hết hạn | Lộ `.env` là lộ token tới khi đổi | Xoay tay (đổi `.env` hai đầu, khởi động lại); sau này JWT service ngắn hạn (ADR-0017) |
| Không mTLS, không mã hóa trong mạng nội bộ | Ai nghe được mạng nội bộ thấy token | Deploy: service con là mạng riêng (Render Private Service) |
| `createTestApp` của các service lệch nhau (có/không `overrides`) | Test dùng chung phải tránh `overrides` | Đồng bộ helper test từ template (ADR-0014) |
| `env.bootstrap.spec.ts` phụ thuộc `ts-node` | Máy có `NODE_PATH` trỏ thư mục module toàn cục nạp nhầm `typescript`, cả file đỏ | Bỏ `NODE_PATH` khi chạy test |
| ~~Idempotency key gắn theo mẫu route (C29)~~ | Hết từ T1.8: đường dẫn thật nằm trong vân tay, dùng lại key cho tài nguyên khác → `422` | — |
| T1.8: bản ghi idempotency lưu trước khi triển khai | Gửi lại cùng key trong `IDEMPOTENCY_TTL_SECONDS` nhận `422` (vân tay đổi cách tính) | Chỉ dữ liệu dev; client sinh key mới |
