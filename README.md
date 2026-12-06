# Real-estate — Backend microservices

Backend của nền tảng cho thuê nhà, căn hộ, chung cư. Hệ thống gồm 6 service NestJS (TypeScript strict) trong một pnpm workspace. Mỗi service có database riêng, các service giao tiếp với nhau qua REST nội bộ và sự kiện RabbitMQ. Client chỉ đi vào qua `api-gateway`.

Nghiệp vụ chính: đăng tin và duyệt tin, tìm phòng theo vị trí (PostGIS), đặt lịch xem nhà, đặt cọc qua ví trung gian (payOS), hoàn tiền và rút tiền, yêu cầu bảo trì, thông báo và chat thời gian thực.

> Đề tài: Thiết kế hệ thống cho thuê nhà, căn hộ, chung cư Real-estate theo kiến trúc microservices. Nhóm 5, môn Phát triển phần mềm hướng dịch vụ.

## Bản demo

Hệ thống đang chạy tại **https://realestate-home.store**.

| Thành phần                                                                                   | Địa chỉ                                                                                                           |
| -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Giao diện web (Next.js, repo [real-estate](https://github.com/dotrungthanhCC01/real-estate)) | https://realestate-home.store                                                                                     |
| Đăng nhập, đăng ký                                                                           | https://realestate-home.store/auth/login                                                                          |
| REST API qua gateway                                                                         | `https://realestate-home.store/api/v1/...`, ví dụ [`/api/v1/cities`](https://realestate-home.store/api/v1/cities) |
| Kiểm tra sức khỏe gateway                                                                    | [`/health`](https://realestate-home.store/health)                                                                 |
| WebSocket (Socket.IO, cần access token)                                                      | `wss://realestate-home.store/ws`                                                                                  |
| Giao diện quản trị RabbitMQ (cần tài khoản)                                                  | https://mq.realestate-home.store                                                                                  |

Web và API dùng chung một origin: Caddy chuyển `/api/*`, `/ws`, `/health` vào `api-gateway`, phần còn lại vào container web. `www.realestate-home.store` chuyển hướng về tên miền chính. `/internal/*` gọi từ ngoài vào luôn nhận `404`.

## Mục lục

- [Bản demo](#bản-demo)
- [Kiến trúc hệ thống](#kiến-trúc-hệ-thống)
- [Các service](#các-service)
- [Công nghệ](#công-nghệ)
- [Cấu trúc thư mục](#cấu-trúc-thư-mục)
- [Cơ sở dữ liệu](#cơ-sở-dữ-liệu)
- [Chạy trên máy local](#chạy-trên-máy-local)
- [Lệnh thường dùng](#lệnh-thường-dùng)
- [Hạ tầng](#hạ-tầng)
- [Kiểm thử và CI](#kiểm-thử-và-ci)
- [Nhánh, release và deploy](#nhánh-release-và-deploy)
- [Tài liệu](#tài-liệu)

## Kiến trúc hệ thống

Hệ thống chia thành ba tầng. Mỗi tầng chỉ nói chuyện với tầng kề nó, client không bao giờ gọi thẳng vào service hay database.

| Tầng                      | Thành phần                                                                   | Vai trò                                                                                                                                                                                                                       |
| ------------------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. Truy cập**           | Caddy, `api-gateway`                                                         | Caddy giữ HTTPS (chứng chỉ Let's Encrypt) và chia `/api/*`, `/ws`, `/health` vào gateway. Gateway định tuyến, kiểm JWT RS256, phân quyền theo route, rate limit, gắn `X-Request-ID`, chặn `/internal/*`. Không chứa nghiệp vụ |
| **B. Dịch vụ nghiệp vụ**  | `identity`, `listing`, `rental`, `payment`, `notification`                   | Mỗi service sở hữu một miền nghiệp vụ và một database. Gọi nhau đồng bộ qua REST `/internal/*` (có token riêng), bất đồng bộ qua sự kiện RabbitMQ                                                                             |
| **C. Dữ liệu và hạ tầng** | PostgreSQL 16 + PostGIS, Redis, RabbitMQ, Cloudflare R2, payOS, SMTP, Google | Lưu trữ, hàng đợi sự kiện, tệp, thanh toán và email. Chỉ mở cổng ở `127.0.0.1`, riêng payOS gọi vào qua webhook của gateway                                                                                                   |

```mermaid
flowchart TB
    subgraph A["A. Tầng truy cập"]
        direction LR
        WEB["Web Next.js"] -->|HTTPS| CADDY["Caddy"]
        CADDY -->|"/api/*, /ws, /health"| GW["api-gateway :8080<br/>JWT · phân quyền · rate limit"]
    end

    subgraph B["B. Tầng dịch vụ nghiệp vụ"]
        direction LR
        ID["identity :3001"]
        LI["listing :3002"]
        RE["rental :3003"]
        PA["payment :3004"]
        NO["notification :3005"]
    end

    subgraph C["C. Tầng dữ liệu và hạ tầng"]
        direction LR
        PG[("PostgreSQL 16<br/>5 database riêng")]
        RD[("Redis")]
        MQ{{"RabbitMQ<br/>domain.events + DLQ"}}
        R2[("Cloudflare R2")]
        EXT["payOS · SMTP · Google"]
    end

    GW --> ID & LI & RE & PA & NO
    RE -->|"S1: bản chụp, giữ chỗ, đổi trạng thái"| LI
    RE -->|"S2: tạo link, yêu cầu hoàn"| PA
    PA -->|"S3: tài khoản nhận tiền"| ID
    PA -->|"S4: điều kiện rút"| RE
    ID & RE & PA -.->|outbox| MQ
    MQ -.->|"payment.*"| RE
    MQ -.->|"identity.*, rental.*, payment.*"| NO
    ID & LI & RE & PA & NO --- PG
    ID & RE & PA --- RD
    LI & RE & PA --- R2
    ID --- EXT
    PA --- EXT
    EXT -.->|webhook payOS| CADDY
```

Mũi tên liền là lời gọi đồng bộ, mũi tên đứt là sự kiện. Nguyên tắc thiết kế:

- **Mỗi service một database.** Một instance PostgreSQL chứa 5 database; mỗi database có user riêng và đã `REVOKE CONNECT` khỏi `PUBLIC`, nên service không thể đọc database của service khác. Dữ liệu của service khác chỉ được giữ dưới dạng ID và bản chụp (xem [Cơ sở dữ liệu](#cơ-sở-dữ-liệu)).
- **Gọi đồng bộ** qua REST `/internal/*` với header `X-Internal-Token` riêng cho từng bên gọi; có timeout, thử lại cho lệnh idempotent và phân biệt lỗi "chưa chạy" với "không rõ đã chạy chưa". Gateway trả `404` cho mọi `/internal/*` gọi từ ngoài. Hợp đồng ở `contracts/openapi/`.
- **Gọi bất đồng bộ** qua RabbitMQ: bên phát ghi sự kiện vào bảng `outbox_events` cùng transaction với dữ liệu, bên nhận chống xử lý trùng bằng `processed_events`, message lỗi quá số lần thử đi vào DLQ. Schema ở `contracts/events/`.
- **Cô lập lỗi:** một service dừng chỉ làm hỏng chức năng của nó. Ví dụ notification dừng thì đặt cọc vẫn chạy, sự kiện nằm chờ trong hàng đợi.

### Luồng đặt cọc (saga do rental điều phối)

```mermaid
sequenceDiagram
    autonumber
    actor T as Người thuê
    participant GW as api-gateway
    participant RE as rental
    participant LI as listing
    participant PA as payment
    participant P as payOS
    participant MQ as RabbitMQ

    T->>GW: POST /api/v1/deposits (Idempotency-Key)
    GW->>RE: chuyển tiếp kèm JWT
    RE->>RE: khóa Redis theo tin đăng
    RE->>LI: lấy bản chụp tin (giá cọc, chủ trọ)
    RE->>LI: giữ chỗ AVAILABLE → HELD (UPDATE có điều kiện)
    RE->>RE: transaction: đơn PENDING_PAYMENT + saga_log + outbox
    RE->>PA: tạo payment order
    PA->>P: tạo link thanh toán, VietQR
    PA-->>RE: checkoutUrl, qrCode
    RE-->>T: 201 + link thanh toán
    P->>GW: webhook đã thanh toán
    GW->>PA: chuyển tiếp (giữ nguyên body)
    PA->>PA: kiểm chữ ký → order PAID, cộng ví trung gian, outbox
    PA-)MQ: payment.deposited
    MQ-)RE: đơn PAID, đặt các mốc thời gian, tin → DEPOSITED
```

Nếu tạo payment order lỗi, rental bù trừ: hủy đơn và trả tin về `AVAILABLE`. Nếu không rõ kết quả (timeout), đơn giữ nguyên và job đối soát xử lý sau dựa trên `saga_log`. Đơn quá 10 phút chưa thanh toán thì job hết hạn nhả chỗ.

## Các service

| Service      | Cổng | Database               | Phụ trách                                                                                                                                      | README                                    |
| ------------ | ---- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| api-gateway  | 8080 | —                      | Cổng vào duy nhất: định tuyến, kiểm JWT RS256, phân quyền, rate limit theo IP và theo user                                                     | [README](services/api-gateway/README.md)  |
| identity     | 3001 | `identity_db`          | Đăng ký (OTP qua email), đăng nhập bằng mật khẩu hoặc Google, refresh token, quên mật khẩu, tài khoản nhận tiền, khóa tài khoản, phát hành JWT | [README](services/identity/README.md)     |
| listing      | 3002 | `listing_db` (PostGIS) | Tin đăng, duyệt tin, ảnh (presigned URL lên R2), tìm kiếm theo bộ lọc và bán kính, danh mục tỉnh/quận, yêu thích, giữ chỗ cho rental           | [README](services/listing/README.md)      |
| rental       | 3003 | `rental_db` + Redis    | Lịch xem nhà, đơn đặt cọc và saga, vòng đời đơn (bàn giao, trả phòng), yêu cầu bảo trì                                                         | [README](services/rental/README.md)       |
| payment      | 3004 | `payment_db`           | Payment order, payOS (link, VietQR, webhook), ví trung gian, hoàn tiền, rút tiền, nhật ký kiểm toán                                            | [README](services/payment/README.md)      |
| notification | 3005 | `notification_db`      | Thông báo trong ứng dụng tạo từ sự kiện, chat, đẩy thời gian thực qua Socket.IO `/ws`                                                          | [README](services/notification/README.md) |

`services/_template-nest` là khuôn để tạo service mới, không được deploy. Nó đã có sẵn log JSON, correlation ID, định dạng lỗi thống nhất, health check, JWT và roles, idempotency, outbox/inbox, S3, Swagger và Dockerfile. Xem [README của template](services/_template-nest/README.md).

### Định tuyến qua gateway

API công khai có prefix `/api/v1`. Bảng định tuyến đầy đủ nằm ở [`services/api-gateway/src/gateway/routes.ts`](services/api-gateway/src/gateway/routes.ts).

| Đường dẫn                                                     | Service         | Quyền truy cập                                 |
| ------------------------------------------------------------- | --------------- | ---------------------------------------------- |
| `/auth/*`, `GET /users/:id/public`                            | identity        | công khai (riêng `GET /auth/me` cần đăng nhập) |
| `/users/me/*`                                                 | identity        | đã đăng nhập                                   |
| `GET /listings`, `GET /listings/:id`, `/cities`, `/districts` | listing         | công khai                                      |
| `/listings/*` (thêm, sửa, ẩn, xóa, ảnh)                       | listing         | LANDLORD                                       |
| `/favorites/*`                                                | listing         | đã đăng nhập                                   |
| `/viewings/*`, `/deposits/*`, `/maintenance/*`                | rental          | đã đăng nhập                                   |
| `/payments/payos/webhook`                                     | payment         | công khai (payOS gọi, kiểm chữ ký)             |
| `/payments/*`                                                 | payment         | đã đăng nhập                                   |
| `/withdrawals/*`                                              | payment         | LANDLORD                                       |
| `/notifications/*`, `/conversations/*`, `/ws`                 | notification    | đã đăng nhập                                   |
| `/admin/*`                                                    | theo tài nguyên | ADMIN                                          |

Khi chạy local, mỗi service có Swagger UI ở `/api/docs` của chính service đó (JSON ở `/api/docs-json`); tắt bằng biến `SWAGGER_ENABLED=false`. Bản demo không mở Swagger ra ngoài.

## Công nghệ

| Lớp                 | Công nghệ                                                                                        |
| ------------------- | ------------------------------------------------------------------------------------------------ |
| Ngôn ngữ, framework | Node.js 22 LTS, TypeScript strict, NestJS 11, TypeORM                                            |
| Dữ liệu             | PostgreSQL 16 + PostGIS 3.5 (`imresamu/postgis`, có bản `amd64` và `arm64`), Redis 7.4           |
| Messaging           | RabbitMQ 3.13, exchange topic `domain.events` và DLX `domain.events.dlx`                         |
| Realtime            | Socket.IO (notification, đường dẫn `/ws`)                                                        |
| Bên ngoài           | payOS (thanh toán), Cloudflare R2 (lưu trữ S3), SMTP (email), Google Sign-In                     |
| Quan sát            | Log JSON có correlation ID, Elasticsearch + Kibana 8.15 (profile `demo`), k6 (đo tải)            |
| Đóng gói, deploy    | Docker multi-stage (`node:22-alpine`, user non-root), Docker Compose, Caddy 2.10, GitHub Actions |

## Cấu trúc thư mục

```text
Realestate_Microservice/
├── services/
│   ├── api-gateway/          # Tầng A: định tuyến, JWT, rate limit, proxy WebSocket
│   ├── identity/             # Tầng B: tài khoản, đăng nhập, JWT, tài khoản nhận tiền
│   ├── listing/              # Tầng B: tin đăng, duyệt, ảnh, tìm kiếm PostGIS, giữ chỗ
│   ├── rental/               # Tầng B: lịch xem, saga đặt cọc, vòng đời đơn, bảo trì
│   ├── payment/              # Tầng B: payOS, ví trung gian, hoàn, rút, chứng từ
│   ├── notification/         # Tầng B: thông báo từ sự kiện, chat, Socket.IO
│   └── _template-nest/       # Khuôn chung để tạo service mới (không deploy)
├── contracts/
│   ├── openapi/              # Hợp đồng REST nội bộ giữa các service (OpenAPI 3.1)
│   ├── events/               # JSON Schema của domain event, kèm ví dụ
│   └── scripts/              # pnpm contracts:check (kiểm ví dụ khớp schema)
├── infra/                    # Tầng C
│   ├── compose/              # docker-compose.yml (dev, demo, apps), docker-compose.prod.yml, init Postgres
│   ├── caddy/                # Caddyfile cho máy chủ
│   ├── rabbitmq/             # definitions.json (exchange, queue, binding, DLQ), rabbitmq.conf
│   ├── elk/                  # Elasticsearch, Kibana, Filebeat
│   ├── k6/                   # Kịch bản đo tải và thí nghiệm lỗi (pnpm exp:run)
│   ├── postman/              # Collection Postman
│   └── scripts/              # check-infra.ps1, check-infra.sh
├── scripts/
│   ├── generate-jwt-keys.mjs # pnpm keys:generate
│   └── release/              # build-release-tree.sh: sinh nhánh main
├── .github/workflows/        # ci, release-main, deploy, deploy-check
└── secrets/                  # Khóa JWT sinh trên máy (không commit)
```

Mọi service dựng từ `_template-nest` nên có cùng bố cục. Ví dụ `services/rental/`:

```text
services/rental/
├── src/
│   ├── main.ts, app.module.ts, app.setup.ts
│   ├── common/               # Dùng chung: auth (JWT, roles, token nội bộ), errors, http (gọi service khác),
│   │                         #   idempotency, logging, response (envelope)
│   ├── config/               # Kiểm biến môi trường lúc khởi động
│   ├── database/migrations/  # Migration TypeORM (schema chỉ đổi qua migration)
│   ├── messaging/            # Outbox, consumer chống trùng, kết nối RabbitMQ
│   ├── health/               # GET /health kiểm DB, Redis, RabbitMQ
│   ├── redis/, storage/      # Kết nối Redis, S3 (Cloudflare R2)
│   └── rental/               # Module nghiệp vụ
│       ├── controllers/      # Route công khai, quản trị, nội bộ
│       ├── services/         # Saga đặt cọc, bù trừ, vòng đời đơn, lịch xem, bảo trì
│       ├── domain/           # Máy trạng thái đơn đặt cọc
│       ├── clients/          # Gọi listing, payment qua InternalHttpService
│       ├── jobs/             # Hết hạn giữ chỗ, tự giải ngân, đối soát saga, nhắc hạn
│       ├── events/           # Xử lý sự kiện payment.*
│       ├── entities/, dto/, errors/, locks/
├── test/                     # e2e và infra test (Postgres, RabbitMQ thật)
├── Dockerfile                # 3 stage, node:22-alpine, user non-root
└── .env.example
```

## Cơ sở dữ liệu

Mỗi service sở hữu một database trong cùng một instance PostgreSQL 16 và là nơi duy nhất được ghi vào database đó. Giữa các database **không có khóa ngoại**: service giữ ID của dữ liệu bên ngoài và một **bản chụp** những gì cần giữ nguyên tại thời điểm giao dịch (ví dụ tiền cọc và tiêu đề tin trong đơn đặt cọc).

Trong sơ đồ: đường liền là khóa ngoại thật, đường chấm là tham chiếu theo ID không có khóa ngoại. Mọi service còn có hai bảng kỹ thuật `outbox_events` (sự kiện chờ gửi) và `processed_events` (sự kiện đã xử lý, chống trùng), không vẽ ở đây.

### identity_db

```mermaid
erDiagram
    users ||--o{ user_identities : "đăng nhập ngoài"
    users ||--o| bank_accounts : "tài khoản nhận tiền"
    users {
        uuid id PK
        text email UK "duy nhất theo lower(email)"
        text password_hash "argon2id"
        varchar full_name
        varchar phone
        text role "TENANT, LANDLORD, ADMIN"
        text status "PENDING_VERIFICATION, ACTIVE, LOCKED, DELETED"
        timestamptz email_verified_at
        timestamptz locked_at
        boolean is_super_admin
        timestamptz deleted_at
    }
    user_identities {
        uuid id PK
        uuid user_id FK
        text provider "GOOGLE"
        text provider_user_id
    }
    bank_accounts {
        uuid id PK
        uuid user_id FK, UK
        varchar bank_name
        varchar account_holder
        bytea account_number_encrypted "AES-GCM"
        char account_last4
    }
```

### listing_db (PostGIS)

```mermaid
erDiagram
    cities ||--o{ districts : "gồm"
    cities ||--o{ listings : "thuộc tỉnh"
    districts ||--o{ listings : "thuộc quận"
    listings ||--o{ listing_images : "có ảnh"
    listings ||--o{ listing_favorites : "được yêu thích"
    cities {
        uuid id PK
        varchar name
        smallint sort_order
    }
    districts {
        uuid id PK
        uuid city_id FK
        varchar name
    }
    listings {
        uuid id PK
        uuid owner_id "identity.users"
        uuid city_id FK
        uuid district_id FK
        varchar title
        varchar listing_type "RENT, SALE"
        varchar property_type "ROOM, APARTMENT, HOUSE"
        bigint price_vnd
        bigint deposit_amount_vnd
        numeric area_m2
        smallint bedrooms
        smallint bathrooms
        geography location "PostGIS, tìm theo bán kính"
        varchar status "AVAILABLE, HELD, DEPOSITED, RENTED, HIDDEN"
        varchar approval_status "PENDING_REVIEW, APPROVED, REJECTED"
        timestamptz held_until
        uuid held_by_deposit_id "rental.deposits"
        int version
        timestamptz deleted_at
    }
    listing_images {
        uuid id PK
        uuid listing_id FK
        varchar object_key "key trên R2"
        smallint sort_order
    }
    listing_favorites {
        uuid user_id PK "identity.users"
        uuid listing_id PK, FK
    }
    owner_restrictions {
        uuid owner_id PK "identity.users"
        boolean maintenance_blocked
    }
```

### rental_db

```mermaid
erDiagram
    deposits ||--o{ saga_log : "các bước saga"
    deposits ||--o{ maintenance_requests : "yêu cầu bảo trì"
    maintenance_requests ||--o{ maintenance_reports : "báo cáo vi phạm"
    deposits {
        uuid id PK
        uuid listing_id "listing.listings"
        uuid tenant_id "identity.users"
        uuid owner_id "identity.users"
        varchar listing_title "bản chụp"
        bigint amount_vnd "bản chụp tiền cọc"
        varchar status "PENDING_PAYMENT, PAID, EXPIRED, REFUND_REQUESTED, REFUNDED, RELEASED, WITHDRAWN, CANCELLED"
        uuid payment_order_id "payment.payment_orders"
        timestamptz expires_at "hết hạn giữ chỗ"
        timestamptz paid_at
        timestamptz refund_deadline_at
        timestamptz auto_release_at
        timestamptz admin_confirmed_at "bàn giao"
        timestamptz released_at
        timestamptz moved_out_at
        int version
    }
    saga_log {
        uuid id PK
        uuid deposit_id FK
        varchar step
        varchar outcome "OK, BUSINESS_ERROR, NOT_EXECUTED, UNKNOWN"
        jsonb detail
        varchar correlation_id
    }
    viewings {
        uuid id PK
        uuid listing_id "listing.listings"
        uuid tenant_id "identity.users"
        uuid owner_id "identity.users"
        varchar status "REQUESTED, DECLINED, CONFIRMED, CANCELLED"
        varchar cancel_reason
    }
    maintenance_requests {
        uuid id PK
        uuid deposit_id FK
        uuid listing_id
        uuid tenant_id
        uuid landlord_id
        varchar category
        varchar status
        timestamptz scheduled_at
        smallint rating
    }
    maintenance_reports {
        uuid id PK
        uuid request_id FK
        varchar status
        varchar penalty_action
        text evidence_keys "ảnh trên R2"
    }
    audit_log {
        bigserial id PK
        uuid actor_id "quản trị viên"
        varchar action
        varchar target_type
        uuid target_id
        jsonb before
        jsonb after
    }
```

### payment_db

```mermaid
erDiagram
    payment_orders ||--o{ late_payments : "tiền đến muộn"
    payment_orders ||..o{ payos_webhook_events : "order_code"
    transfer_receipts |o..o{ refund_requests : "chứng từ"
    transfer_receipts |o..o{ withdrawal_requests : "chứng từ"
    refund_requests |o..o{ late_payments : "hoàn tiền muộn"
    payment_orders {
        uuid id PK
        uuid deposit_id UK "rental.deposits"
        bigint payos_order_code UK
        varchar status "PENDING, PAID, CANCELLED"
        bigint amount_vnd
        text checkout_url
        varchar payos_reference UK
        timestamptz expires_at
        timestamptz paid_at
    }
    payos_webhook_events {
        uuid id PK
        bigint order_code
        varchar reference
        boolean signature_valid
        varchar result
        jsonb raw "bản sao nguyên văn"
    }
    late_payments {
        uuid id PK
        uuid order_id FK
        uuid deposit_id
        bigint amount_vnd
        varchar payos_reference UK
        uuid refund_request_id
    }
    admin_wallet {
        smallint id PK "một dòng duy nhất"
        bigint balance_vnd
    }
    wallet_transactions {
        uuid id PK
        varchar type "DEPOSIT_IN, LATE_PAYMENT_IN, WITHDRAW_OUT, REFUND_OUT"
        bigint amount_vnd
        uuid deposit_id
        varchar ref_type "UK cùng ref_id"
        uuid ref_id
    }
    refund_requests {
        uuid id PK
        uuid deposit_id "rental.deposits"
        varchar requester_type "TENANT, SYSTEM"
        bigint amount_vnd
        varchar status "PENDING_ADMIN, COMPLETED, REJECTED, FAILED"
        uuid receipt_id
    }
    withdrawal_requests {
        uuid id PK
        uuid deposit_id "rental.deposits"
        uuid owner_id "identity.users"
        bigint amount_vnd
        jsonb bank_snapshot "bản chụp, che số tài khoản"
        varchar status "PENDING, COMPLETED, FAILED"
        uuid receipt_id
    }
    transfer_receipts {
        uuid id PK
        char sha256 UK
        varchar object_key "ảnh chứng từ trên R2"
    }
```

`payment_db` cũng có bảng `audit_log` giống `rental_db`.

### notification_db

```mermaid
erDiagram
    conversations ||--o{ conversation_participants : "thành viên"
    conversations ||--o{ messages : "tin nhắn"
    user_snapshots ||..o{ messages : "người gửi"
    notifications {
        uuid id PK
        uuid user_id "identity.users, null nếu gửi theo vai trò"
        varchar recipient_role "ADMIN"
        varchar type
        varchar title
        text body
        jsonb data
        uuid source_event_id "UK cùng user_id, chống trùng"
        timestamptz read_at
    }
    conversations {
        uuid id PK
        varchar type "TENANT_LANDLORD, SUPPORT"
        uuid listing_id "listing.listings"
        timestamptz last_message_at
        varchar last_message_preview
    }
    conversation_participants {
        uuid conversation_id PK, FK
        uuid user_id PK "identity.users"
        timestamptz last_read_at
    }
    messages {
        uuid id PK
        uuid conversation_id FK
        uuid sender_id
        text text
        timestamptz created_at
    }
    user_snapshots {
        uuid user_id PK "bản chụp từ sự kiện identity"
        varchar full_name
        varchar role
    }
```

### Tham chiếu giữa các database

| Cột                                                                                                                                                | Trỏ tới                     |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| `listings.owner_id`, `deposits.tenant_id/owner_id`, `viewings.*_id`, `withdrawal_requests.owner_id`, `notifications.user_id`, `messages.sender_id` | `identity.users.id`         |
| `deposits.listing_id`, `viewings.listing_id`, `maintenance_requests.listing_id`, `conversations.listing_id`                                        | `listing.listings.id`       |
| `listings.held_by_deposit_id`, `payment_orders.deposit_id`, `refund_requests.deposit_id`, `withdrawal_requests.deposit_id`                         | `rental.deposits.id`        |
| `deposits.payment_order_id`                                                                                                                        | `payment.payment_orders.id` |

Tính nhất quán giữa các database giữ bằng saga (rental điều phối), sự kiện qua outbox và các job đối soát, không bằng transaction phân tán.

## Chạy trên máy local

### Yêu cầu

- **Node.js 22 LTS** (xem `.nvmrc`). Trên Windows dùng nvm-windows thì phải chạy `nvm use 22` ở terminal có quyền Administrator (hoặc bật Developer Mode). Chạy ở terminal thường, lệnh sẽ treo và máy không còn `node` trên PATH.
- **pnpm >= 10**: chạy `corepack enable`.
- **Docker Desktop** kèm Docker Compose v2.
- PowerShell (Windows) hoặc bash.

### Lần đầu

```powershell
pnpm install
Copy-Item .env.example .env   # rồi điền khóa thật: R2 (S3_*), SMTP, payOS, Google
pnpm keys:generate            # tạo secrets/jwt-private.pem và jwt-public.pem
```

Không commit `.env` và `secrets/`. Mỗi service cũng có `.env.example` riêng: `pnpm --filter <service> dev` sẽ tự tạo `.env` từ file này nếu chưa có.

API nội bộ cần token theo service gọi. `.env` gốc phải có `INTERNAL_TOKEN_RENTAL` và `INTERNAL_TOKEN_PAYMENT`; `.env` của service cần `INTERNAL_AUTH_TOKEN` hoặc `INTERNAL_CALLER_TOKENS` như trong `.env.example`. Thiếu biến nào thì service dừng ngay lúc khởi động.

### Cách 1: chạy toàn bộ bằng Docker

```powershell
docker compose --env-file .env -f infra/compose/docker-compose.yml --profile dev --profile apps up -d --build
```

Lệnh này dựng hạ tầng và 6 service. Chỉ gateway mở cổng ra máy (`http://127.0.0.1:8080`), còn các service khác chỉ gọi được bên trong mạng Docker `realestate-net`. Khi khởi động, mỗi service tự chạy những migration còn thiếu (`DB_MIGRATIONS_RUN=true`). Nếu migration lỗi, service đó không lên.

Kiểm tra: `curl http://127.0.0.1:8080/health`.

### Cách 2: hạ tầng chạy bằng Docker, service chạy bằng pnpm (để dev)

```powershell
pnpm infra:up                                        # Postgres, Redis, RabbitMQ
pnpm infra:check                                     # in OK/FAIL từng thành phần
pnpm --filter @realestate/identity migration:run     # lần đầu, và mỗi khi có migration mới
pnpm --filter @realestate/identity dev               # chạy watch mode, làm tương tự cho các service khác
```

Khi chạy bằng pnpm, `DB_MIGRATIONS_RUN` mặc định là `false`, nên phải tự chạy `migration:run`.

## Lệnh thường dùng

| Lệnh                                           | Tác dụng                                                                                                                         |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm lint` / `pnpm lint:fix`                  | ESLint toàn repo                                                                                                                 |
| `pnpm format` / `pnpm format:check`            | Prettier                                                                                                                         |
| `pnpm contracts:check`                         | Kiểm schema sự kiện và spec OpenAPI có hợp lệ, có khớp topology RabbitMQ không                                                   |
| `pnpm build`                                   | Build mọi service                                                                                                                |
| `pnpm keys:generate`                           | Sinh cặp khóa JWT RS256 vào `secrets/`                                                                                           |
| `pnpm infra:up`                                | Profile `dev`: Postgres, Redis, RabbitMQ                                                                                         |
| `pnpm infra:demo`                              | Profile `demo`: `dev` + Elasticsearch + Kibana (`http://127.0.0.1:5601`)                                                         |
| `pnpm infra:check`                             | Kiểm toàn bộ hạ tầng (bản bash: `bash infra/scripts/check-infra.sh [--demo]`)                                                    |
| `pnpm infra:logs`                              | Theo dõi log                                                                                                                     |
| `pnpm infra:down`                              | Dừng và gỡ container, dữ liệu trong volume vẫn giữ                                                                               |
| `pnpm exp:run` / `pnpm exp:snapshot`           | Chạy kịch bản k6, chụp số liệu                                                                                                   |
| `pnpm --filter @realestate/<service> <script>` | Script riêng của service: `dev`, `test`, `test:e2e`, `migration:run`, `migration:generate`, `migration:revert`, `openapi:export` |

## Hạ tầng

### Cổng kết nối

Hạ tầng chỉ mở cổng ra `127.0.0.1`. Tiến trình chạy trên máy và service chạy trong Docker dùng địa chỉ khác nhau:

| Thành phần | Tiến trình trên máy                             | Service trong Docker |
| ---------- | ----------------------------------------------- | -------------------- |
| Postgres   | `localhost:5433` (`POSTGRES_PORT`)              | `postgres:5432`      |
| Redis      | `localhost:6379`                                | `redis:6379`         |
| RabbitMQ   | `localhost:5672`, UI ở `http://127.0.0.1:15672` | `rabbitmq:5672`      |
| S3 (R2)    | `S3_ENDPOINT` trong `.env`                      | như cột bên trái     |

Postgres dùng cổng 5433 trên máy vì PostgreSQL cài sẵn trên Windows thường đã chiếm 5432.

### PostgreSQL

- `infra/compose/postgres/init/01-create-databases.sh` tạo `identity_db`, `listing_db`, `rental_db`, `payment_db`, `notification_db`, mỗi DB một user riêng không phải superuser. `listing_db` bật thêm `postgis`, `pgcrypto`, `uuid-ossp`.
- Script init chỉ chạy **lần đầu**, khi volume còn trống. Muốn chạy lại thì xóa volume (mất dữ liệu dev): `pnpm infra:down`, rồi `docker volume rm realestate_postgres_data`, rồi `pnpm infra:up`.
- Volume tạo bằng image cũ `postgis/postgis` vẫn chạy được nhưng log báo `collation version mismatch`. Nâng cấp một lần, không mất dữ liệu: với từng database chạy `REINDEX DATABASE <db>;` và `ALTER DATABASE <db> REFRESH COLLATION VERSION;`, rồi trong `listing_db` chạy `SELECT postgis_extensions_upgrade();`.

### RabbitMQ

- Topology nằm ở `infra/rabbitmq/definitions.json`. Container `rabbitmq-init` chạy một lần để nạp topology qua Management API, nên trạng thái đúng của nó là `Exited (0)`. Muốn nạp lại: `docker start -a re-rabbitmq-init`.
- Exchange `domain.events` (topic) và `domain.events.dlx` (direct). Mỗi queue có DLQ `<queue>.dlq`:

  | Queue                   | Service đọc  | Routing key                                                                                        |
  | ----------------------- | ------------ | -------------------------------------------------------------------------------------------------- |
  | `rental.payment-events` | rental       | `payment.deposited`, `payment.refunded`, `payment.refund-rejected`, `payment.withdrawal-completed` |
  | `notification.events`   | notification | `identity.*`, `rental.*`, `payment.*`                                                              |

- Routing key có dạng `<miền>.<sự kiện>`, ví dụ `rental.deposit-created`. Khi đổi binding, phải sửa cả `definitions.json` lẫn danh sách mong đợi trong `infra/scripts/check-infra.*`.
- Sửa tham số của một queue đã tồn tại sẽ bị RabbitMQ từ chối (`PRECONDITION_FAILED`). Khi đó xóa queue trong Management UI, hoặc xóa volume `realestate_rabbitmq_data`.
- Management UI: local ở http://localhost:15672. Trên máy chủ, Caddy mở ở https://mq.realestate-home.store, có lớp basic auth trước trang đăng nhập; cả hai lớp dùng tài khoản RabbitMQ riêng `mqadmin` (tag `administrator`), không dùng tài khoản của service. Tài khoản này tạo bằng `rabbitmqctl` và nằm trong volume RabbitMQ, xóa volume thì phải tạo lại.

### Object storage (Cloudflare R2)

Cả dev lẫn production đều dùng R2 qua API S3 và không có container chạy local. Cần chuẩn bị:

1. Tạo tay các bucket riêng tư: `listing-images`, `payment-proofs`, `infra-test`. Service không tự tạo bucket.
2. Tạo token có quyền _Object Read & Write_, giới hạn trên đúng các bucket đó.
3. Cấu hình CORS cho `listing-images`: methods `GET`, `PUT`, `HEAD`; header `Content-Type`; origin là địa chỉ giao diện (local là `http://localhost:3000`, thêm domain production khi deploy).
4. Điền `S3_ENDPOINT`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_REGION=auto` vào `.env`.

### Reset toàn bộ dữ liệu dev

Thao tác này xóa mọi volume và không hoàn tác được. File trên R2 không bị xóa.

```powershell
docker compose --env-file .env -f infra/compose/docker-compose.yml --profile demo down -v
pnpm infra:up
pnpm infra:check
```

## Kiểm thử và CI

- Mỗi service có `test` (unit, Jest) và `test:e2e` (chạy trong tiến trình, không cần hạ tầng). Một số service có thêm `test:infra` để chạy với Postgres, RabbitMQ, S3 thật.
- Workflow `ci.yml` chạy trên PR và push vào `develop`. Job `check` chạy `lint`, `format:check`, `contracts:check`, `build`; job `test` chạy `test` và `test:e2e` cho từng service.

## Nhánh, release và deploy

```text
feature/* ──PR──▶ develop ──CI xanh──▶ release-main.yml ──PR release/main──▶ main ──▶ deploy.yml ──▶ VPS
```

- **`develop`** là nhánh làm việc, chứa đủ code, test, tài liệu và contracts. Mỗi tính năng làm trên `feature/<tên>` hoặc `fix/<tên>` tách từ `develop` và mở PR vào `develop`.
- **`main`** chỉ chứa mã nguồn để deploy và được sinh tự động: khi CI trên `develop` xanh, `release-main.yml` chạy `scripts/release/build-release-tree.sh` (lọc theo whitelist), build thử, rồi mở PR `release/main` → `main`. **Không commit hay merge `develop` trực tiếp vào `main`.** File mới cần lên `main` phải được thêm vào whitelist trong script đó.
- **Deploy**: merge PR vào `main` sẽ chạy `deploy.yml`. Workflow rsync code lên `VPS_DEPLOY_DIR` (rsync không đụng tới `.env*` và `secrets/` trên VPS), sau đó chạy:

  ```bash
  docker compose --env-file .env -f infra/compose/docker-compose.yml -f infra/compose/docker-compose.prod.yml \
    --profile dev --profile apps up -d --build --remove-orphans
  ```

  Cuối cùng workflow chờ tối đa khoảng 3 phút cho tới khi gateway trả `/health`.

- **Máy chủ**: VPS Linux `x86_64`, tên miền `realestate-home.store` (cấu hình ở `infra/caddy/Caddyfile`). `docker-compose.prod.yml` thêm Caddy (cổng 80, 443, chứng chỉ HTTPS tự động), giới hạn kích thước log và đặt `RATE_LIMIT_IP=1000`. Postgres, Redis, RabbitMQ vẫn chỉ mở ở `127.0.0.1`, muốn xem thì dùng SSH tunnel. Giao diện web (container `web`, repo riêng) phải nối vào mạng `realestate-net` thì Caddy mới chuyển tiếp được.
- **Secrets của GitHub Actions**: `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, `VPS_DEPLOY_DIR`, `VPS_PORT` (tùy chọn) cho deploy; `RELEASE_TOKEN` cho release.
- **Trên VPS cần có sẵn** `.env` (thêm `DOMAIN`, `CORS_ORIGINS`, `PAYOS_RETURN_URL`, `PAYOS_CANCEL_URL`, `PASSWORD_RESET_URL`, `RABBITMQ_UI_USER`, `RABBITMQ_UI_PASSWORD_HASH`) và `secrets/jwt-*.pem`.

### Quy ước commit

- Theo Conventional Commits, ví dụ `feat(listing): ...`, `fix(payment): ...`, `chore(infra): ...`, `docs: ...`.
- Không commit `.env` hay bí mật thật, chỉ commit `.env.example`.

## Tài liệu

| Cần gì                                                                     | Đọc ở đâu                                                                |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Chức năng, cấu hình, lệnh chạy, API của từng service                       | `services/<tên>/README.md`                                               |
| Phần kỹ thuật dùng chung (log, lỗi, health, idempotency, gọi service khác) | [`services/_template-nest/README.md`](services/_template-nest/README.md) |
| API nội bộ giữa các service (OpenAPI 3.1)                                  | [`contracts/openapi/`](contracts/openapi/README.md)                      |
| Danh mục và JSON Schema của sự kiện                                        | [`contracts/events/`](contracts/events/README.md)                        |
| Topology RabbitMQ (exchange, queue, DLQ)                                   | [`infra/rabbitmq/definitions.json`](infra/rabbitmq/definitions.json)     |
| Đo tải, thí nghiệm lỗi                                                     | [`infra/k6/`](infra/k6/README.md)                                        |
| Gọi thử API                                                                | [`infra/postman/`](infra/postman/)                                       |
