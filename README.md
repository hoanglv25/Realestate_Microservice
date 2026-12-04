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

Web và API dùng chung một origin: Caddy chuyển `/api/*`, `/ws`, `/health` vào `api-gateway`, phần còn lại vào container web. `www.realestate-home.store` chuyển hướng về tên miền chính. `/internal/*` gọi từ ngoài vào luôn nhận `404`.

| Giao diện sáng                                                       | Giao diện tối                                                      |
| -------------------------------------------------------------------- | ------------------------------------------------------------------ |
| ![Trang đăng nhập, giao diện sáng](docs/images/demo-login-light.png) | ![Trang đăng nhập, giao diện tối](docs/images/demo-login-dark.png) |

## Mục lục

- [Bản demo](#bản-demo)
- [Kiến trúc](#kiến-trúc)
- [Các service](#các-service)
- [Công nghệ](#công-nghệ)
- [Cấu trúc thư mục](#cấu-trúc-thư-mục)
- [Chạy trên máy local](#chạy-trên-máy-local)
- [Lệnh thường dùng](#lệnh-thường-dùng)
- [Hạ tầng](#hạ-tầng)
- [Kiểm thử và CI](#kiểm-thử-và-ci)
- [Nhánh, release và deploy](#nhánh-release-và-deploy)
- [Tài liệu](#tài-liệu)

## Kiến trúc

```text
        Web (Next.js), app mobile
                   │ HTTPS
         ┌─────────▼─────────┐
         │  Caddy (chỉ prod) │  tự xin chứng chỉ Let's Encrypt
         └─────────┬─────────┘
                   │ /api/*, /ws, /health
         ┌─────────▼─────────┐
         │    api-gateway    │  kiểm JWT, phân quyền theo route, rate limit,
         │       :8080       │  correlation ID, chặn /internal/*
         └─────────┬─────────┘
   ┌──────────┬────┴─────┬───────────┬──────────────┐
   ▼          ▼          ▼           ▼              ▼
identity   listing    rental      payment     notification
 :3001      :3002      :3003       :3004          :3005
   │          │          │           │              │
   └──────────┴────┬─────┴───────────┴──────────────┘
                   │
  PostgreSQL 16 (5 DB riêng, listing_db có PostGIS) · Redis · RabbitMQ (domain.events + DLQ)
  Cloudflare R2 (ảnh tin đăng, chứng từ) · payOS (thanh toán) · SMTP (email)
```

Một số nguyên tắc:

- **Database riêng cho từng service.** Postgres chạy một instance chứa 5 DB, mỗi DB có user riêng và đã `REVOKE CONNECT` khỏi PUBLIC, nên không service nào đọc được DB của service khác (ADR-0002).
- **Gọi đồng bộ** qua REST `/internal/*`, xác thực bằng token riêng cho từng service gọi (ADR-0017). Gateway trả `404` cho mọi `/internal/*` gọi từ ngoài vào.
- **Gọi bất đồng bộ** qua RabbitMQ: service phát sự kiện bằng outbox, bên nhận chống xử lý trùng bằng bảng `processed_events`, message lỗi đi vào DLQ. Schema sự kiện nằm ở `contracts/events/`.
- **Saga đặt cọc** do rental điều phối: giữ chỗ trên listing, tạo payment order trên payment, rồi chờ sự kiện `payment.deposited`.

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
services/                 # 6 service NestJS + _template-nest
contracts/
  openapi/                # Hợp đồng REST nội bộ (OpenAPI 3.1)
  events/                 # JSON Schema của domain event, kèm ví dụ
  scripts/                # pnpm contracts:check
infra/
  compose/                # docker-compose.yml (dev, demo, apps), docker-compose.prod.yml, script init Postgres
  caddy/                  # Caddyfile cho máy chủ
  rabbitmq/               # definitions.json (topology), rabbitmq.conf
  elk/                    # Elasticsearch, Kibana, Filebeat
  k6/                     # Kịch bản đo tải (pnpm exp:run)
  postman/                # Collection Postman
  scripts/                # check-infra.ps1, check-infra.sh
scripts/
  generate-jwt-keys.mjs   # pnpm keys:generate
  release/                # build-release-tree.sh: sinh nhánh main
docs/images/              # Ảnh minh họa cho README
.github/workflows/        # ci, release-main, deploy, deploy-check
secrets/                  # Khóa JWT sinh ra trên máy (không commit)
```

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

### Object storage (Cloudflare R2)

Cả dev lẫn production đều dùng R2 qua API S3 và không có container chạy local (ADR-0016). Cần chuẩn bị:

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
- **Trên VPS cần có sẵn** `.env` (thêm `DOMAIN`, `CORS_ORIGINS`, `PAYOS_RETURN_URL`, `PAYOS_CANCEL_URL`, `PASSWORD_RESET_URL`) và `secrets/jwt-*.pem`.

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
