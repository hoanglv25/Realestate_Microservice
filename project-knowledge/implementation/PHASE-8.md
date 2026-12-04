# Phase 8 — Deploy bản demo lên cloud gói miễn phí

| | |
|---|---|
| **Chủ sở hữu / Cập nhật** | hoang.lv — 2026-12-01 |
| **Trạng thái** | **A duyệt 2026-12-01** (task ngoài kế hoạch, `CLAUDE.md` §8). C42–C47 đã chốt 2026-12-01 (`van-de-can-quyet-dinh.md` mục D): C42 (a), C43 (a), C44 (a), C45 (b), C46 thử (a) dự phòng (b), C47 (a) |
| **Nguồn** | Đề xuất. Căn cứ: C34 (A chốt 2026-11-30: chỉ deploy để demo), ADR-0016 (R2), ADR-0017 (token nội bộ), `infra/compose/docker-compose.yml`, **code nhánh `origin/develop` `43d066c` (PR #51, đọc và chạy thử 2026-12-01, §2a)**, tài liệu gói miễn phí của Render, Neon, Upstash, CloudAMQP, Brevo (xem 2026-12-01) |

**Mục tiêu:** backend (api-gateway + 5 service) chạy công khai trên Internet trong cửa sổ **2026-12-05 → 2026-12-26**, phục vụ:

- Môn Lập trình Web nâng cao: link triển khai là điểm cộng; frontend Next.js (repo riêng) gọi gateway.
- Môn Phát triển phần mềm hướng dịch vụ: **chỉ là bản phụ**. Đề bắt buộc chạy bằng `docker compose up` trên máy nhóm khi bảo vệ (yêu cầu 7, mục 6 Quy định), nên demo chấm điểm và số liệu E1–E10 vẫn làm trên compose (C34).

**Hạn (A chốt 2026-12-01):** deploy xong và hoàn thiện trước **2026-12-07**; **báo cáo môn Lập trình Web nâng cao ngày 2026-12-10** trên bản deploy. Môn Phát triển phần mềm hướng dịch vụ báo cáo **2026-12-22**, demo trên compose (bản deploy chỉ dự phòng). Sau 12-10 service để ngủ, vẫn mở được link (chờ thức ~1 phút) tới 2026-12-26.

**Điều kiện xong:** §6 T8.6 đạt trên bản deploy; `guides/RE_Render_Deploy_Guide.md` viết xong; hạn chế deploy đã ghi vào cả hai báo cáo.

---

## 1. Bố trí

| Thành phần | Nơi chạy | Gói | Ghi chú |
|---|---|---|---|
| api-gateway, identity, listing, rental, payment, notification | Render, region Singapore, 6 Web Service chạy Docker | Free | Build context là gốc repo, Dockerfile `services/<service>/Dockerfile` (cùng file với compose). Web Service Free **không nhận traffic mạng riêng**, nên cả 6 đều có URL công khai (xem D2) |
| PostgreSQL 16 + PostGIS | Neon, region Singapore (`ap-southeast-1`), **1 project, 5 database, 5 role** | Free | Giữ nguyên "mỗi service một database, một user" (ADR-0002) |
| Redis | Upstash, region Singapore | Free | identity, rental, payment dùng; URL `rediss://` |
| RabbitMQ | CloudAMQP Little Lemur (RabbitMQ thật, cùng họ 3.x) | Free | identity, rental, payment phát; rental, notification nghe |
| Lưu tệp | Cloudflare R2 (đã có, ADR-0016) | Free | Thêm origin của frontend production vào CORS bucket `listing-images` |
| Email OTP, đặt lại mật khẩu | Brevo SMTP relay **cổng 2525** | Free (300 email/ngày) | Render chặn cổng gửi 25, 465, 587 (D1) |
| Thanh toán | payOS, **kênh thanh toán riêng cho bản deploy** `[cần xác nhận]` có tạo được kênh thứ hai không | — | Webhook trỏ thẳng gateway Render, không cần đường hầm |
| Frontend | Vercel `[cần xác nhận]` (repo riêng) | Hobby | Ngoài phạm vi repo này; cần URL production để điền CORS, `PAYOS_RETURN_URL`, `PASSWORD_RESET_URL` |
| ELK | Không deploy | — | Dùng log của Render; Filebeat, Elasticsearch, Kibana chỉ chạy ở profile `demo` trên máy |

---

## 2. Vấn đề phát hiện và hướng xử lý

Cột "Đổi code" = phải sửa mã trong `services/` (theo quy trình `developer`, sửa thiết kế trước). "Không" = chỉ cấu hình hoặc file hạ tầng mới.

| # | Vấn đề | Bằng chứng | Hướng xử lý | Đổi code | Quyết định |
|---|---|---|---|---|---|
| D1 | **Không gửi được email OTP.** Render Free chặn gửi ra cổng 25, 465, 587; identity đang dùng Gmail `smtp.gmail.com:465` | `services/identity/.env.example` dòng 74–75; `identity.module.ts`: `secure: port === 465` | Brevo SMTP `smtp-relay.brevo.com:2525`: nodemailer kết nối thường rồi nâng STARTTLS. Chỉ đổi env của identity trên Render; máy dev giữ Gmail. Người gửi phải được xác minh trong Brevo; thư từ địa chỉ `@gmail.com` qua Brevo dễ vào Spam | Không | C43 |
| D2 | **Gateway không còn là điểm vào duy nhất.** Web Service Free không nhận traffic mạng riêng → 6 service đều công khai; `INTERNAL_*_URL` trỏ `https://<service>.onrender.com`. ADR-0017 §Hệ quả ghi "chỉ gateway là Web Service" | ADR-0017 dòng 63; `security-policy.md` §6; đề môn hướng dịch vụ, yêu cầu 4 | `/internal/*` đã có token theo bên gọi (T1.6), không lộ dữ liệu nội bộ. Phần công khai: gọi thẳng service bỏ qua rate limit, `X-Request-ID` của gateway (JWT vẫn bị service kiểm). Phương án ở C42 | Tùy C42 | C42 |
| D3 | **Service ngủ sau 15 phút không có request, thức lại mất khoảng 1 phút.** Job nền dừng khi ngủ; lượt gọi đầu chạm timeout (rental → listing 2 s, → payment 3 s, gateway 10 s) | C34; `docker-compose.yml` (`LISTING_CALL_TIMEOUT_MS`, `PAYMENT_CALL_TIMEOUT_MS`, `GATEWAY_PROXY_TIMEOUT_MS`) | (a) Script đánh thức gọi `/health` cả 6 service, chờ tới khi đều `200`, chạy trước mọi buổi demo/test. (b) Giữ thức gateway + listing trong khung giờ (C45) để link chấm Lập trình Web nâng cao mở được. (c) Frontend hiện trạng thái "máy chủ đang khởi động" và thử lại khi nhận `503`/`504` (việc của repo frontend) | Không | C45 |
| D4 | **Quỹ 750 giờ Free/tháng cho cả workspace;** hết thì mọi service Free bị đình chỉ tới tháng sau. 6 service chạy liên tục 22 ngày cần ~3.170 giờ | Tài liệu Render (Free instance hours) | Ngân sách §3; không ping giữ thức cả 6 service | Không | C45 |
| D5 | **Rate limit dồn mọi người dùng vào một IP.** Gateway đặt `trust proxy = false` nên `request.ip` là IP proxy của Render; giới hạn `RATE_LIMIT_IP` = 100 request/60 s áp cho **cả hệ thống** với request ẩn danh. Trang render ở server của Vercel cũng đi chung IP | `api-gateway/src/app.setup.ts:32`; `gateway-throttler.guard.ts:13` | Ngắn hạn: nâng `RATE_LIMIT_IP` qua env trên Render (ví dụ 1000). Dài hạn: biến `TRUST_PROXY` (số hop) ở gateway, phải đo số hop thật của Render trước để tránh giả mạo `X-Forwarded-For` | Ngắn hạn không | C44 |
| D6 | **Neon bắt buộc SSL,** `DatabaseModule` không cấu hình `ssl` | `services/*/src/database/database.module.ts` (chỉ `url`) | **Đã kiểm 2026-12-01 (§2a):** thêm `?sslmode=verify-full` vào `DATABASE_URL`; pg bật TLS có kiểm chứng chỉ, TypeORM truyền `connectionString` nên giá trị trong URL thắng. Dùng `verify-full` thay `require` để tránh cảnh báo của `pg-connection-string` 2.14 | Không | — |
| D7 | **Không có script khởi tạo DB trên Neon.** Compose tạo 5 database, 5 role, `REVOKE`, extension bằng `infra/compose/postgres/init/01-create-databases.sh` | file init | `infra/neon/init.sql` chép logic từ script init: tạo role `NOSUPERUSER`, database, `REVOKE ALL ... FROM PUBLIC`, `GRANT CONNECT`; extension `postgis`, `pgcrypto`, `uuid-ossp` cho `listing_db` chạy bằng role chủ của project. Ứng dụng và migration dùng chuỗi **direct** (pool mỗi service tối đa 10 kết nối, `database.module.ts`); chỉ chuyển ứng dụng sang chuỗi **pooled** nếu gặp lỗi `too many connections` | Không | — |
| D8 | **Migration không tự chạy** (`migrationsRun: false`), seed chạy bằng `ts-node`. **Cập nhật 2026-12-03 (C52):** service tự chạy migration khi `DB_MIGRATIONS_RUN=true` (compose đặt sẵn), bỏ bước `migration:run` từ laptop; seed vẫn chạy tay | `database.module.ts`; `package.json` từng service; `data-source.ts`, `seed-listings.ts` gọi `process.loadEnvFile('.env')` | Chạy từ laptop, đặt `DATABASE_URL` của Neon trong biến môi trường của phiên terminal (**đã kiểm:** `loadEnvFile` không ghi đè biến có sẵn, nên `.env` máy dev không bị dùng nhầm): `migration:run` cho 5 service, rồi `seed:admin`, `seed:users`, `seed:listings`. Ghi lệnh vào hướng dẫn deploy | Không | — |
| D9 | **Topology RabbitMQ phải có sẵn:** code chỉ `checkExchange`/`checkQueue`, không tự khai báo. Compose nạp `definitions.json` qua Management API vào vhost `/`. CloudAMQP gói chung: một vhost duy nhất, tên vhost khác `/`; có import definitions hay không `[cần xác nhận]` | `messaging/rabbitmq.connection.ts:47`, `event.consumer.ts:71`; `docker-compose.yml` (`rabbitmq-init`) | Thử import qua giao diện quản trị. Dự phòng: `infra/scripts/declare-topology.mjs` đọc `definitions.json` (2 exchange, 4 queue, 9 binding) và khai báo qua AMQP bằng `RABBITMQ_URL`. Queue `.dlq` không có consumer: CloudAMQP xóa queue nhàn rỗi sau 28 ngày, cửa sổ demo 22 ngày nên chưa chạm | Không | C46 |
| D10 | **Upstash tính quota theo lệnh** (500K/tháng); `/health` của identity, rental, payment gửi `PING` Redis mỗi lần gọi. Render health check gọi "vài giây một lần" khi service thức | `health.controller.ts`; tài liệu Render health checks | Để trống Health Check Path trên Render (Render chỉ kiểm cổng), script đánh thức tự gọi `/health`. Theo dõi số lệnh trên dashboard Upstash | Không | — |
| D11 | **Health check của Render trả 503 khi một phụ thuộc chết** (ví dụ R2 chậm lúc khởi động, giới hạn 2 s) → deploy không qua, Render hủy sau 15 phút | `health.controller.ts` (503 khi có `down`) | Như D10: không đặt Health Check Path | Không | — |
| D12 | **Khóa JWT đọc từ file** `/run/secrets/...` trong compose | `docker-compose.yml` `secrets:`; `jwt.config.ts` hỗ trợ cả `JWT_PUBLIC_KEY` (PEM, `\n`) | Sinh **cặp khóa mới cho bản deploy**, nạp qua biến `JWT_PRIVATE_KEY` (chỉ identity), `JWT_PUBLIC_KEY` (6 service), hoặc Secret File của Render + `*_PATH` | Không | — |
| D13 | **Bí mật riêng cho bản deploy:** `INTERNAL_TOKEN_RENTAL`, `INTERNAL_TOKEN_PAYMENT`, `BANK_ACCOUNT_ENCRYPTION_KEY`, khóa payOS, R2, Brevo | `security-policy.md` §1; `RE_Docker_Local_Guide.md` §3.1 | Sinh mới, không dùng lại giá trị `.env` máy dev; lưu trong trình quản lý mật khẩu của A. `BANK_ACCOUNT_ENCRYPTION_KEY` mất là không giải mã được số tài khoản đã lưu | Không | — |
| D14 | **payOS một kênh chỉ có một URL webhook;** kênh hiện tại trỏ đường hầm cloudflared cho dev. payOS là tiền thật; tiền cọc = 10% giá thuê (C33), giá thuê tối thiểu 500.000đ (`MinRentPrice`) nên mỗi lần đặt cọc thật tối thiểu 50.000đ | `RE_Docker_Local_Guide.md` §6; C33; `create-listing.dto.ts` | Kênh thanh toán thứ hai cho bản deploy (bộ khóa riêng). Tạo một tin demo giá 500.000đ (cọc 50.000đ). Tiền vào tài khoản ngân hàng của nhóm đã liên kết payOS, nên chỉ trả thật cho luồng thành công; các nhánh khác (sai chữ ký, trùng, tiền đến muộn) dùng `webhook:fake` | Không | C47 |
| D15 | **Webhook payOS tới lúc payment đang ngủ:** gateway chờ 10 s, payment cần ~1 phút để thức → payOS nhận lỗi. Code không có job tra trạng thái link trên payOS (đối soát saga chỉ hỏi payment nội bộ) | `payment/services/*.ts` (`payos.client` chỉ tạo, hủy, kiểm chữ ký) | Bước bắt buộc trước khi trả tiền: đánh thức payment. Ghi vào hạn chế | Không | — |
| D16 | **URL phụ thuộc frontend production:** `CORS_ORIGINS`, `PAYOS_RETURN_URL`, `PAYOS_CANCEL_URL`, `PASSWORD_RESET_URL`, CORS bucket R2, origin Google Sign-In | `docker-compose.yml` | Điền khi có domain frontend; trước đó để `http://localhost:3000` | Không | — |
| D17 | **WebSocket `/ws` qua gateway** proxy tới `https://notification...` (C39) | `proxy.middleware.ts` (`changeOrigin: true`, upgrade tường minh) | Kiểm chứng `wss://` ở T8.6; Render hỗ trợ WebSocket | Không | — |
| D18 | **Build trên Render:** Dockerfile dùng `RUN --mount=type=cache` (BuildKit). Render build bằng BuildKit nhưng không giữ cache mount giữa các lần build. Service Docker không đọc được file ngoài Root Directory | `services/*/Dockerfile`; tài liệu Render (Docker, monorepo) | Root Directory để trống (gốc repo). Build filter theo `services/<service>/**`, `pnpm-lock.yaml`, `package.json` để một commit không build lại cả 6 service. Auto-deploy chỉ từ `main` | Không | — |
| D19 | **Test không được chạm hạ tầng deploy.** `test:infra` dùng `.env` gốc và vhost `realestate_test` (C38); CloudAMQP gói free chỉ một vhost | C38 | Không bao giờ chép `RABBITMQ_URL`, `DATABASE_URL` của bản deploy vào `.env` máy dev | Không | — |
| D21 | **Nhánh `main` cũ:** `origin/main` dừng ở `36f4024` (2026-11-18), sau `origin/develop` 210 commit; `main` được bảo vệ (`git-workflow.md`) | `git rev-list --count origin/main..origin/develop` | Render deploy từ `main`: mở PR `develop` → `main` sau khi T8.2 merge (12-04), CI xanh rồi merge. Từ đó mỗi lần sửa bản deploy đi qua PR | Không | — |
| D22 | **Máy A chưa có `develop` mới nhất.** T6.1 đã merge lên GitHub (PR #52, `04505e1`, A báo 2026-12-01) nhưng `develop` trên máy vẫn ở `d74dbe0`; thư mục làm việc (đang ở nhánh T6.1) có thay đổi tài liệu chưa commit: `PHASE-8.md`, `implementation/README.md`, `van-de-can-quyet-dinh.md`, `progress.md`, `RE_Report_Defense_Guide.md`, `.claude/skills/debug/SKILL.md` | `git log`, `git status` (2026-12-01) | `git fetch`, chuyển sang `develop` và `pull`, tạo nhánh tài liệu (ví dụ `docs/T8-deploy-plan`) mang theo các thay đổi đó, PR vào `develop`; nhánh T8.2 tạo từ `develop` sau PR này | Không | — |
| D20 | **R2 dùng chung giữa dev và bản deploy** (ADR-0016) | ADR-0016 §Quyết định 6 | Chấp nhận trong cửa sổ demo (key ảnh là UUID, không đụng nhau). Sau 2026-12-26 quyết định làm rỗng bucket cùng lúc với DB | Không | — |

---

## 2a. Kiểm chứng trên `origin/develop` `43d066c` (2026-12-01)

Đọc bằng `git show`/`git grep` trên `origin/develop` (không đổi nhánh đang làm); chạy thử bằng Node 22 với thư viện trong `node_modules` của repo. **T6.1 (PR #52) merge sau đó không ảnh hưởng các điểm dưới:** so `43d066c` với nhánh T6.1, phần không phải test chỉ có công cụ k6 (`infra/k6/`), `seed:users` của identity và 2 script `exp:*` ở `package.json` gốc; `pnpm-lock.yaml` không đổi.

| Điểm | Kết quả | Cách kiểm |
|---|---|---|
| 6 service có Dockerfile | Có: api-gateway, identity, listing, rental, payment, notification | `git ls-tree` |
| D1 SMTP | `secure: port === 465`; gửi mail chạy nền, lỗi chỉ ghi `warn`, không làm sập identity hay trả lỗi cho người dùng | `identity.module.ts:118`, `mail.service.ts` |
| D5 trust proxy | `set('trust proxy', false)` cứng trong code, không có biến môi trường | `api-gateway/src/app.setup.ts:32` |
| D6 SSL | `sslmode=require` và `verify-full` đều cho `ssl: {}` (TLS, kiểm chứng chỉ); TypeORM 0.3.31 truyền `connectionString`, pg 8.23 ghép kết quả parse đè lên cấu hình | Chạy `pg-connection-string@2.14.1` `parse()`; đọc `PostgresDriver.js:1196`, `pg/lib/connection-parameters.js:59` |
| D8 ghi đè env | `process.loadEnvFile('.env')` không ghi đè biến đã đặt | Chạy thử Node 22 |
| D9 topology | Mọi service chỉ `checkExchange`/`checkQueue` | `messaging/rabbitmq.connection.ts`, `event.consumer.ts` |
| D12 khóa JWT | Nhận `JWT_PUBLIC_KEY` (6 service) và `JWT_PRIVATE_KEY` (identity) dạng PEM có `\n` | `jwt.config.ts`, `identity/.../token.service.ts:21` |
| Cổng | `app.listen(PORT, '0.0.0.0')` | `identity/src/main.ts:25` |
| Redis, RabbitMQ qua TLS | `new Redis(REDIS_URL)` (ioredis nhận `rediss://`); `amqp.connect([RABBITMQ_URL])` (nhận `amqps://`) | `redis.module.ts:18`, `rabbitmq.connection.ts:29` |
| Neon thức theo service | Outbox relay của identity, rental, payment đọc DB mỗi 1 giây (`OUTBOX_POLL_INTERVAL_MS` 1000) → DB không ngủ khi một trong ba service này thức | `rental/src/config/env.validation.ts:127` |
| `webhook:fake` dùng được với Render | Nhận `PAYOS_CHECKSUM_KEY` từ môi trường và `--url` | `payment/src/scripts/send-fake-webhook.ts` |
| D21, D22 | Xem bảng §2 | `git log` |

**Kết luận:** mọi điểm D1–D22 xử lý được **không sửa code trong `services/`**; chỉ thêm file hạ tầng (T8.2) và cấu hình. Các sửa code ở C42 (b), C43 (b), C44 (b) là tùy chọn.

---

## 3. Ngân sách gói miễn phí (2026-12-05 → 2026-12-26, 22 ngày)

| Dịch vụ | Hạn mức | Tiêu thụ dự kiến | Biện pháp |
|---|---|---|---|
| Render | 750 giờ/tháng/workspace; hết là đình chỉ | Giữ thức gateway + listing 08:00–20:00 chỉ 12-05 → 12-10: 2 × 12 × 6 = 144 giờ. Phần còn lại (~600 giờ) đủ cho 4 service kia, các lần deploy thử và lần đánh thức trước 12-22 | Không ping 4 service còn lại; kiểm giờ đã dùng mỗi tối (T8.7) |
| Neon | 100 CU-giờ/project/tháng; ngủ sau 5 phút | `HoldReleaseJob` của listing quét mỗi 60 s → DB thức suốt khung giữ thức: 72 giờ × 0,25 CU = 18 CU-giờ, cộng các buổi dùng khác | **Đặt compute tối đa 0,25 CU** (tắt autoscale lên cao) |
| Upstash | 500K lệnh/tháng, 256 MB | Thấp nếu không đặt Health Check Path (D10) | Theo dõi dashboard |
| CloudAMQP | 1 triệu message/tháng, 20 kết nối, 100 queue | Vài nghìn message; ~4–8 kết nối | — |
| Brevo | 300 email/ngày | Vài chục | — |
| Cloudflare R2 | 10 GB, mức miễn phí theo thao tác | Ảnh demo | Giữ Budget alert (ADR-0016) |

---

## 4. Lịch

| Ngày | Việc | Task |
|---|---|---|
| 12-01 (T3, tối) | ~~A chốt C42–C47~~ (xong); cập nhật `develop` (đã có T6.1, PR #52); đưa thay đổi tài liệu đang dở sang nhánh `docs/T8-deploy-plan` rồi PR (D22) | T8.1 |
| 12-02 (T4) | Tạo tài khoản Render, Neon, Upstash, CloudAMQP, Brevo; kênh payOS thứ hai (~2 giờ). Nhánh `feature/T8.2-deploy-infra` từ `develop`: `render.yaml`, `infra/neon/init.sql`, `infra/scripts/declare-topology.mjs`, script đánh thức (~3 giờ) | T8.1, T8.2 |
| 12-03 (T5) | PR T8.2 → `develop`. Neon: `init.sql`, migration 5 service, seed; CloudAMQP: topology. Chạy identity ở laptop trỏ Neon + Upstash + CloudAMQP để kiểm trước khi deploy | T8.2, T8.3 |
| 12-04 (T6) | PR `develop` → `main` (D21). Tạo 6 service trên Render từ `render.yaml`, nạp bí mật, chạy script đánh thức; kiểm luồng lần 1 qua gateway bằng curl/Postman | T8.4, T8.6 (lần 1) |
| 12-05 (T7) | Brevo OTP; khai webhook payOS; đặt cọc thật 50.000đ; sửa lỗi lần 1; **chốt domain frontend**; bật giữ thức | T8.5, T8.7 |
| 12-06 (CN) | Frontend nối gateway: CORS, CORS bucket R2, `PAYOS_RETURN_URL`, `PAYOS_CANCEL_URL`, `PASSWORD_RESET_URL`, origin Google | T8.5 (phần frontend) |
| **12-07 (T2)** | **Hạn hoàn thiện:** kiểm luồng lần 2 qua giao diện thật; sau mốc này chỉ sửa lỗi, không đổi tính năng trên bản deploy | T8.6 (lần 2) |
| 12-08 (T3) | Hướng dẫn deploy; ghi hạn chế vào báo cáo | T8.8 |
| 12-09 (T4) | Tập demo trên bản deploy theo đúng kịch bản 12-10; quay video dự phòng | T8.7 |
| **12-10 (T5)** | **Báo cáo môn Lập trình Web nâng cao.** Tắt giữ thức sau buổi. 30 phút trước: chạy script đánh thức cả 6 service; giữ tương tác trong buổi (C34) | T8.7 |
| 12-11 → 12-21 | Service ngủ khi không dùng; C42 (b), C44 (b) chỉ khi còn giờ | T8.7 |
| **12-22 (T3)** | **Báo cáo môn hướng dịch vụ** trên compose; bản deploy dự phòng (đánh thức trước buổi nếu cần dùng) | — |
| 12-26 | Tắt giữ thức, tạm dừng (suspend) 6 service; quyết định giữ hay xóa dữ liệu (D20) | T8.7 |

**Xung đột thời gian:** Phase 8 tốn khoảng 20 giờ của A, rơi đúng tuần M2–M4, khi còn T4.4b, T5.1, T5.2, T6.2 và báo cáo môn hướng dịch vụ (báo cáo 12-22; `README.md` vẫn ghi M4 12-11, M5 12-18, chờ A chỉnh) là phần **bắt buộc**. Hạn 12-07 không dời được (báo cáo 12-10), nên nếu thiếu giờ thì **cắt phạm vi deploy** chứ không cắt việc bắt buộc: bỏ C42 (b), C44 (b); kiểm lần 2 chỉ chạy luồng chính (đăng ký, tìm tin, đặt cọc, thông báo); hoàn/rút trình bày bằng `webhook:fake` và tài khoản seed.

---

## 5. Rủi ro

| Rủi ro | Dấu hiệu | Ứng phó |
|---|---|---|
| CloudAMQP gói chung không cho import definitions | Lỗi quyền khi import | Dùng `declare-topology.mjs` (D9) |
| Neon từ chối kết nối dù `sslmode=verify-full` (đã kiểm phần parse ở §2a, chưa kết nối thật) | Lỗi TLS lúc migration | Thêm `ssl` vào `DatabaseModule` (đổi code template + 5 service, ADR-0014) |
| Brevo cổng 2525 không kết nối được từ Render | Log identity `Gửi email thất bại` | Brevo HTTP API (đổi code identity, C43 b) hoặc demo bằng tài khoản seed |
| Hết 750 giờ trước 12-26 | Render báo đình chỉ | Rút khung giữ thức; trường hợp xấu nhất chuyển gateway + listing sang gói trả phí |
| Không tạo được kênh payOS thứ hai | — | Đổi URL webhook sang Render trong cửa sổ demo, đổi lại tunnel khi dev (C47 b) |
| Người chấm mở link lúc service đang ngủ | Trang lỗi hoặc treo ~1 phút | Khung giữ thức C45; frontend hiện trạng thái khởi động |

---

## 6. Task

### T8.1 Chốt quyết định, tạo tài khoản

| | |
|---|---|
| **Người làm** | A |
| **Thời lượng** | ~2 giờ (ước 2026-12-01) |
| **Hạn** | 2026-12-02 |
| **Đọc trước** | §1–3; `van-de-can-quyet-dinh.md` C42–C47 |

**Các bước:** chốt C42–C47; tạo Render (region Singapore), Neon (project region Singapore, compute tối đa 0,25 CU), Upstash (Singapore), CloudAMQP Little Lemur (vùng gần nhất có sẵn), Brevo (xác minh người gửi, tạo SMTP key); payOS kênh thứ hai (C47). Không thêm thẻ thanh toán vào Render để không phát sinh phí ngoài ý muốn.

**DoD:** đủ 6 tài khoản; bí mật nằm trong trình quản lý mật khẩu, không nằm trong repo hay chat.

### T8.2 File hạ tầng cho deploy

| | |
|---|---|
| **Người làm** | A |
| **Thời lượng** | ~4 giờ |
| **Hạn** | 2026-12-03 |
| **Đọc trước** | D7, D9, D18; `infra/compose/docker-compose.yml`; `infra/compose/postgres/init/01-create-databases.sh` |
| **Quy trình** | `task-state-init` → `developer` (kế hoạch duyệt một lần) → `code-review` trước commit |

**Các bước:**

1. `render.yaml` (Blueprint): 6 web service `runtime: docker`, `region: singapore`, `plan: free`, `dockerfilePath: ./services/<service>/Dockerfile`, `dockerContext: .`, `buildFilter.paths` theo D18, `autoDeploy` từ `main`. Biến không bí mật ghi thẳng; biến bí mật để `sync: false`. Không đặt `healthCheckPath` (D10, D11).
2. `infra/neon/init.sql` theo D7 (tham số hóa tên, mật khẩu bằng biến `psql -v`).
3. `infra/scripts/declare-topology.mjs` theo D9: đọc `definitions.json`, `assertExchange`, `assertQueue` (giữ nguyên `arguments`), `bindQueue`; chạy lại an toàn.
4. `infra/scripts/warmup.ps1` (và `.sh`): gọi `/health` 6 URL, lặp tới khi tất cả `200` hoặc quá 3 phút, in thời gian thức của từng service.

**DoD:** `declare-topology.mjs` chạy hai lần trên RabbitMQ local không lỗi, `checkQueue` 4 queue đạt; `init.sql` chạy trên một Postgres trống tạo đúng 5 role/database; CI xanh.

### T8.3 Dựng dữ liệu

| | |
|---|---|
| **Người làm** | A |
| **Thời lượng** | ~2 giờ |
| **Hạn** | 2026-12-03 |
| **Phụ thuộc** | T8.1, T8.2 |

**Các bước:** chạy `init.sql` trên Neon; từ laptop, với `DATABASE_URL` direct + `?sslmode=verify-full` đặt trong biến môi trường của terminal, chạy `migration:run` cho identity, listing, rental, payment, notification; `seed:admin`, `seed:users` (không đặt `SEED_LOAD_TENANTS`), `seed:listings`; tạo tin demo giá thuê 500.000đ (D14). Nạp topology CloudAMQP (import hoặc script).

**DoD:** 5 database có bảng `migrations` đủ; đăng nhập được bằng tài khoản seed khi chạy identity ở laptop trỏ Neon + Upstash + CloudAMQP; RabbitMQ có đủ 2 exchange, 4 queue.

### T8.4 Deploy 6 service

| | |
|---|---|
| **Người làm** | A |
| **Thời lượng** | ~3 giờ |
| **Hạn** | 2026-12-04 |
| **Phụ thuộc** | T8.3; PR `develop` → `main` (D21) |

**Các bước:** tạo service từ `render.yaml`; nạp bí mật (D12, D13); `INTERNAL_*_URL` = URL `https://…onrender.com` của service đích; `RATE_LIMIT_IP` theo C44; deploy theo thứ tự identity, listing, payment, rental, notification, api-gateway.

**DoD:** script đánh thức trả `200` cho cả 6; `GET <gateway>/internal/users/x` → `404`; `GET <identity>/internal/users/x` không token → `401 INTERNAL_AUTH_INVALID`.

### T8.5 Tích hợp dịch vụ ngoài

| | |
|---|---|
| **Người làm** | A |
| **Thời lượng** | ~2 giờ (+ phần frontend khi có domain) |
| **Hạn** | 2026-12-05; phần frontend 2026-12-06 |

**Các bước:** env Brevo cho identity (C43); payOS kênh deploy: khai Webhook URL `https://<gateway>/api/v1/payments/payos/webhook` **sau khi đánh thức gateway và payment**; khi có domain frontend: `CORS_ORIGINS`, `PAYOS_RETURN_URL`, `PAYOS_CANCEL_URL`, `PASSWORD_RESET_URL`, CORS bucket `listing-images`, origin Google Sign-In.

**DoD:** OTP về hộp thư thật (kể cả Spam); payOS chấp nhận URL webhook (`payos_webhook_events` có dòng `IGNORED`).

### T8.6 Kiểm luồng trên bản deploy

| | |
|---|---|
| **Người làm** | A (lần 2: người được giao T5.2) |
| **Thời lượng** | ~2 giờ mỗi lần |
| **Hạn** | Lần 1: 2026-12-04; lần 2: **2026-12-07** |

**Các bước:** chạy script đánh thức, rồi kiểm qua gateway: đăng ký + OTP; đăng nhập; tìm theo bán kính; chủ trọ đăng tin + tải ảnh R2; admin duyệt; đặt cọc tin demo, trả 50.000đ thật → `PAID`, ví `DEPOSIT_IN`; thông báo đẩy qua `wss://<gateway>/ws`; hết hạn giữ chỗ (`HOLD_TTL_SECONDS` = 60 trong lúc kiểm, xong trả về 600); hoàn hoặc rút có chứng từ. Lần 2 chạy collection Postman (T5.2) với environment `render`.

**DoD:** mọi bước đạt; ghi thời gian thức của từng service và thời gian phản hồi lần đầu vào hướng dẫn deploy (số đo thật, không ước lượng).

### T8.7 Vận hành cửa sổ demo

| | |
|---|---|
| **Người làm** | A |
| **Thời lượng** | ~10 phút/ngày |
| **Hạn** | 2026-12-05 → 2026-12-26 |

**Các bước:** bật giữ thức theo C45 từ 12-05 tới hết buổi báo cáo 12-10 (cron ngoài gọi `/health` gateway và listing mỗi 10 phút trong khung giờ), sau đó tắt; mỗi tối xem giờ Render đã dùng, CU-giờ Neon, số lệnh Upstash, message CloudAMQP; ngày 12-26 tắt giữ thức, suspend 6 service, xử lý dữ liệu theo D20.

**DoD:** không dịch vụ nào bị đình chỉ vì hết quota trong cửa sổ.

### T8.8 Tài liệu và báo cáo

| | |
|---|---|
| **Người làm** | A |
| **Thời lượng** | ~2 giờ |
| **Hạn** | 2026-12-08 |

**Các bước:** viết `guides/RE_Render_Deploy_Guide.md` (bố trí §1, biến môi trường từng service, lệnh T8.3, script đánh thức, xử lý sự cố); thêm vào bảng hạn chế của hai báo cáo: service ngủ và job nền dừng (C34), gateway không phải điểm vào duy nhất trên bản deploy (C42), webhook có thể lỡ khi payment ngủ (D15), dev và bản deploy chung bucket R2 (D20). Báo cáo môn hướng dịch vụ nói rõ demo chấm điểm chạy trên compose.

**DoD:** dòng trỏ tới hướng dẫn ở `project-knowledge/CLAUDE.md`; `RE_Report_Defense_Guide.md` §2 cập nhật hạn chế.

---

## 7. Điểm [cần xác nhận]

1. ~~Hạn~~ Đã chốt 2026-12-01: hoàn thiện 12-07; báo cáo Lập trình Web nâng cao 12-10; báo cáo môn hướng dịch vụ 12-22. Còn: hạn **nộp** báo cáo môn hướng dịch vụ (cùng 12-22 hay sớm hơn) để chỉnh M4, M5 trong `README.md`.
2. Frontend deploy ở đâu (Vercel?) và domain production.
3. payOS có cho tạo kênh thanh toán thứ hai không (C47).
4. CloudAMQP Little Lemur có cho import definitions không (C46).
5. Số hop proxy của Render nếu chọn C44 (b).
