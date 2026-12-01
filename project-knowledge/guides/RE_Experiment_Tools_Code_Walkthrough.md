# Giải thích code — công cụ đo thí nghiệm (`infra/k6`)

> Viết khi task có code đã PASS test và lệnh kiểm chứng, trước `code-review` và commit (`CLAUDE.md` gốc §8).
> Đọc khi: chạy hoặc thêm thí nghiệm E1–E10 (T6.2, T6.3), đọc file kết quả để điền Bảng 5.3, hoặc chuẩn bị vấn đáp về cách đo.

| | |
|---|---|
| **Chủ sở hữu / Cập nhật** | hoang.lv — 2026-12-01 (T6.1) |
| **Thành phần** | `infra/k6/` (kịch bản k6, ảnh chụp dữ liệu, script chạy, kết quả thô); phần seed người thuê tải ở `services/identity` giải thích trong `RE_Identity_Code_Walkthrough.md` |
| **Task** | `T6.1` (`implementation/PHASE-6.md`); C41 (`van-de-can-quyet-dinh.md`) |
| **Thiết kế** | Không có `design/` cho công cụ đo; căn cứ `guides/RE_Failure_Experiment_Guide.md` §1–3, §8; `RE.IDENTITY` v2.8 (seed); C34 (đo trên compose) |
| **Commit / PR** | Nhánh `feature/T6.1-measurement-infra` (A cùng Claude, 2026-12-01) |

## 1. Luồng chung

`pnpm exp:run e1` (Node, chạy trên máy) chọn một tin `RENT` còn `AVAILABLE` qua gateway đã publish (`localhost:8080`), chụp dữ liệu các DB (`snapshot.mjs` → `docker exec re-postgres psql`), rồi chạy image `grafana/k6:1.8.2` **trên network `realestate-net`** để k6 gọi service bằng tên container như một client trong mạng. Kịch bản E1: `setup()` đăng nhập 50 người thuê tải (không tính vào số đo), rồi 50 VU mỗi người gửi đúng một `POST /api/v1/deposits` cùng lúc vào cùng một tin. k6 ghi **mọi điểm đo** ra `raw.json`; `run.mjs` chờ vài giây (outbox kịp gửi), chụp dữ liệu lần hai, **xóa token** khỏi kết quả, đếm lại từ `raw.json` ra `result.json` và ghi `meta.json` (commit, máy, cấu hình đang chạy trong container).

```mermaid
sequenceDiagram
    participant R as run.mjs (máy A)
    participant PG as re-postgres
    participant K as k6 (container, realestate-net)
    participant G as api-gateway
    participant T as rental → listing, payment
    R->>G: GET /api/v1/listings?listingType=RENT&available=true (chọn tin)
    R->>PG: snapshot-before (psql, chỉ đọc)
    R->>K: docker run grafana/k6 … e1-concurrent-deposit.js
    K->>G: setup: 50 × POST /auth/login
    par 50 VU cùng lúc
        K->>G: POST /deposits {listingId}, Idempotency-Key
        G->>T: chuyển tiếp
        T-->>K: 201 (1 người) / 409 (49 người)
    end
    K-->>R: raw.json, summary.json, k6.log
    R->>R: chờ --settle giây; xóa token (sanitizeResults)
    R->>PG: snapshot-after
    R->>R: result.json (đếm từ raw.json), meta.json
```

## 2. Cây thư mục

```text
infra/k6/
├─ README.md                    # cách chạy, tham số, cấu trúc kết quả
├─ run.mjs                      # pnpm exp:run — điều phối một lần đo
├─ snapshot.mjs                 # pnpm exp:snapshot — 6 chỉ số dữ liệu
├─ e1-concurrent-deposit.js     # kịch bản k6 E1
├─ lib/common.js                # đăng nhập nhiều người, chọn tin, UUID, đọc JSON an toàn
└─ results/                     # kết quả thô, commit (C41)
   ├─ _trial/<exp>-<giờ>-<đích>/          # chạy thử
   └─ <exp>/<giờ>-<đích>[-nhãn]/          # lần đo thật (T6.2, T6.3)
      ├─ raw.json  summary.json  k6.log
      ├─ snapshot-before.json  snapshot-after.json
      └─ result.json  meta.json
```

Ngoài thư mục: `package.json` (gốc: `exp:run`, `exp:snapshot`), `eslint.config.mjs` (2 khối cho `infra/k6`), `.prettierignore` (`infra/k6/results`), `.gitignore` (ngoại lệ `!infra/k6/results/**/k6.log` vì có luật `*.log`), `guides/RE_Failure_Experiment_Guide.md` §1–2.

## 3. Chức năng từng file

| File | Làm gì | Gọi tới / được gọi bởi | Ghi chú |
|---|---|---|---|
| `run.mjs` | Đọc tham số (`--target`, `--vus`, `--listing`, `--label`, `--trial`, `--settle`); kiểm `SEED_USER_PASSWORD`, network; chọn tin; tạo thư mục; snapshot trước → `docker run` k6 (`--out json`, `--summary-export`) → chờ → `sanitizeResults` → snapshot sau → `aggregate` → `result.json`, `meta.json` | `pnpm exp:run`; gọi `snapshot.mjs#takeSnapshot`, Docker, git | `EXPERIMENTS` là bảng thí nghiệm (T6.2 thêm E2, E3). `aggregate`, `sanitizeResults` export để kiểm riêng; `main` chỉ chạy khi gọi trực tiếp |
| `run.mjs#aggregate` | Đọc NDJSON của k6: đếm metric `deposit_status` theo tag `status` + `code`; lấy `http_req_duration` có tag `name = deposit`; phân vị nội suy tuyến tính (như k6) | `main` | Số trong báo cáo lấy từ đây, không lấy từ màn hình |
| `run.mjs#sanitizeResults` | Thay `setup_data` của `summary.json` bằng `{ listingId }`; quét mọi file kết quả, chuỗi dạng JWT → `[đã che token]` | `main` (ngay sau k6) | Lỗi phát hiện ở lần chạy thử: k6 chép dữ liệu `setup()` (50 access token) vào summary |
| `run.mjs#runningConfig` | `docker inspect` 6 container, chỉ giữ biến khớp `TIMEOUT\|RETR\|TTL\|RATE_LIMIT\|PREFETCH\|_SECONDS\|_MS`, bỏ mọi tên có `KEY\|SECRET\|PASSWORD\|TOKEN\|URL\|DSN` | `main` → `meta.config` | Ghi cấu hình **đang chạy thật**, không phải `.env.example` |
| `snapshot.mjs` | `takeSnapshot({ listingId })`: tin có > 1 đơn hoạt động, đơn theo trạng thái, tin theo trạng thái, outbox tồn (4 DB phát), ví so với Σ giao dịch (`consistent`), `processed_events` (4 DB consume), số thông báo; có `listingId` thì thêm trạng thái tin và số đơn hoạt động trên tin | `run.mjs`; `pnpm exp:snapshot` | `psql` bọc kết quả bằng `json_agg` (không tách cột); truy vấn lỗi → `{ error }` cho đúng chỉ số đó; `listingId` chỉ nhận UUID (ghép vào SQL) |
| `snapshot.mjs#readRootEnv` | Đọc tên DB, tên superuser, cổng gateway từ `.env` gốc | `run.mjs`, `takeSnapshot` | Không đọc mật khẩu: `psql` trong container xác thực qua socket |
| `e1-concurrent-deposit.js` | `options`: `per-vu-iterations` (VUS người × 1 lần), `setupTimeout`, `summaryTrendStats`, ngưỡng luôn đạt cho `http_req_duration{name:deposit}`; `setup` đăng nhập + chọn tin; mỗi VU `POST /deposits` với token của mình và `Idempotency-Key` mới; `deposit_status` gắn tag `status`, `code` | k6 trong container | `TARGET=rental` gọi `http://rental:3003` (bỏ gateway) để so độ trễ (§3 dòng p50/p95 "gọi thẳng") |
| `lib/common.js` | `BASE_URL`, `RENTAL_URL`, `requireEnv`, `tenantEmails(n)`, `loginMany` (tuần tự, dừng ngay nếu một người lỗi), `pickListing`, `uuid`, `safeJson` | Kịch bản k6 | Không import từ internet (jslib) |
| `README.md` | Chuẩn bị (compose, seed 50 người thuê), lệnh chạy, tham số, ý nghĩa từng file kết quả, cách thêm thí nghiệm | Người đo | |
| `package.json` (gốc) | `exp:run`, `exp:snapshot` | | |
| `eslint.config.mjs` | Khối `infra/k6/**/*.mjs` (Node: `process`, `fetch`, `setTimeout`) và `infra/k6/**/*.js` (k6: `__ENV`, `__VU`, `__ITER`) | `pnpm lint` | |
| `.prettierignore` | Bỏ `infra/k6/results`: giữ nguyên file k6 ghi; `raw.json` là NDJSON, Prettier không đọc được | `pnpm format:check` | |
| `.gitignore` | Ngoại lệ `!infra/k6/results/**/k6.log` sau luật `*.log` | git | Đầu ra k6 là một phần kết quả thô (C41) |
| `results/_trial/e1-20261201-074527-gateway/`, `e1-20261201-075132-gateway/` | Hai lần chạy thử T6.1 (máy A), cách nhau 6 phút | | Cả hai: 1×`201`, 49×`409 RENTAL_DEPOSIT_IN_PROGRESS`; tin `AVAILABLE` → `HELD`, 1 đơn hoạt động, ví khớp. Độ trễ: lần 1 (sau lúc nghỉ) p50 442 ms, p95 481 ms; lần 2 p50 72 ms, p95 111 ms; max ~0,9–1 s là request thành công (gồm gọi payOS). Lần 1 có token trong `summary.json` (trước khi có `sanitizeResults`, đã che); lần 2: 0 |

## 4. Quyết định không hiển nhiên

| Quyết định | Lý do | Phương án đã loại | Căn cứ |
|---|---|---|---|
| 50 người thuê thật (seed `SEED_LOAD_TENANTS`) | E1 hỏi "50 người cùng đặt cọc"; một người gửi 10 lần là thí nghiệm khác (idempotency, khóa theo người) | 5 người × 10 request; đăng ký qua API (cần OTP email thật) | C41 |
| k6 chạy trong Docker trên `realestate-net` | Không cần cài k6; gọi `api-gateway`, `rental` bằng tên container như client trong mạng; gọi thẳng rental được (cổng không publish) | k6 cài trên Windows gọi `localhost:8080` (không gọi thẳng rental được) | §2 hướng dẫn |
| Cố định image `grafana/k6:1.8.2` | Số đo phải lặp lại được; 2.x bỏ nhiều API cũ | `grafana/k6:latest` (đổi phiên bản giữa các lần đo) | `meta.k6.version` ghi lại |
| Đăng nhập trong `setup()`, đo riêng request `deposit` | Đo đúng đặt cọc, không lẫn đăng nhập; ngưỡng `{name:deposit}` cho summary có số riêng | Đăng nhập trong từng VU | §3 |
| Số báo cáo đếm lại từ `raw.json` | Thô, kiểm lại được; tách được `409` theo mã lỗi (khóa Redis hay tin không còn trống) | Đọc tay màn hình k6 | `CLAUDE.md` §8 "số liệu đo thật", §8 hướng dẫn |
| Ảnh chụp đọc DB bằng `psql` trong container (superuser, socket) | Không đưa mật khẩu DB vào script hay kết quả; chỉ đọc | Kết nối từ máy bằng `pg` (cần mật khẩu) | `security-policy.md` |
| Che token sau khi chạy, quét mọi file | Kết quả được commit vào repo công khai; k6 tự chép `setup_data` vào summary | Không dùng `--summary-export` (mất tóm tắt chuẩn của k6) | C41, `security-policy.md` |
| `meta.config` lấy từ `docker inspect`, lọc theo tên | Timeout, retry, TTL, rate limit đổi giữa các lần đo thì số không so được (§1) — phải ghi giá trị thật đang chạy | Chép `.env` (có bí mật) | §1 "Ghi môi trường" |
| Chờ `--settle` giây trước ảnh chụp sau | Outbox relay gửi theo chu kỳ; chụp ngay thì thấy outbox tồn giả | Không chờ | E3 dùng chuỗi ảnh chụp riêng (T6.2) |

## 5. Câu hỏi vấn đáp

| Câu hỏi | Trả lời ngắn | Xem thêm |
|---|---|---|
| Làm sao biết đúng một người giữ được phòng? | `result.json`: `201` = 1; `snapshot-after.json`: `listing.activeDeposits = 1`, `activeDepositConflicts = []` (không tin nào > 1 đơn hoạt động); tin `AVAILABLE` → `HELD` | Lần chạy thử |
| 49 người bị từ chối vì sao? | Lần chạy thử: cả 49 là `409 RENTAL_DEPOSIT_IN_PROGRESS` — khóa Redis theo tin (BR-06) chặn trước khi tới listing; người giữ khóa giữ tới khi saga xong (~0,9 s gồm gọi payOS). Nếu khóa hết hạn sớm, lớp sau là `ux_deposits_active_listing` và `409 LISTING_NOT_AVAILABLE` | `RE.DEPOSIT_SAGA` §1 |
| Số đo có lẫn thời gian đăng nhập không? | Không: đăng nhập ở `setup()`; chỉ request tag `deposit` được tính | `aggregate` |
| Đo lại có ra cùng điều kiện không? | `meta.json` ghi commit, máy, phiên bản k6, cấu hình đang chạy; mỗi lần dùng tin `AVAILABLE` mới; đo 3 lần lấy trung vị (§8) | `meta.json` |
| File kết quả có lộ bí mật không? | Mật khẩu chỉ truyền qua biến môi trường của lệnh; token trong summary bị thay; quét mọi file và che chuỗi dạng JWT; cấu hình lọc bỏ tên giống bí mật | `sanitizeResults`, `runningConfig` |
| Vì sao p50 của `409` vẫn vài trăm ms? | 50 request tới cùng lúc trên một máy: gateway kiểm JWT, rental kiểm idempotency (Redis), thử khóa — xếp hàng trong tiến trình Node. T6.2 so với `--target rental` để tách phần của gateway | §3 hướng dẫn |
| Vì sao ví vẫn "consistent" sau E1? | E1 chỉ tạo đơn `PENDING_PAYMENT`, chưa có tiền vào; ảnh chụp kiểm số dư = Σ vào − Σ ra mỗi lần (E10) | `snapshot.mjs#walletCheck` |

## 6. Hạn chế đã biết

| Hạn chế | Ảnh hưởng | Hướng xử lý |
|---|---|---|
| Đăng nhập là route công khai, rate limit theo IP 100/60 s | Hai lần E1 50 người trong một phút → `429` ở `setup` | Chờ ≥ 60 s giữa các lần (README); hoặc A chốt nâng `RATE_LIMIT_IP` khi đo (ghi vào `meta.config` tự động) |
| Đơn thành công gọi payOS thật (môi trường thử) | Độ trễ có phần internet tới payOS; payOS chậm/lỗi làm lệch p95, max | Ghi rõ khi phân tích T6.2; so `201` riêng với `409` |
| Lần chạy đầu sau lúc nghỉ chậm hơn nhiều (thử: p50 442 ms so với 72 ms) | Service "nguội": JIT của Node, pool kết nối DB/Redis chưa mở | T6.2: chạy một lần làm nóng (`--trial`) trước 3 lần đo, ghi rõ trong báo cáo |
| Kịch bản k6 không có test tự động | Sai kịch bản chỉ lộ khi chạy | Chạy thử `--trial` trước mỗi đợt đo; `aggregate`, `sanitizeResults`, SQL của `snapshot.mjs` đã kiểm riêng |
| `raw.json` ~300 KB mỗi lần | Repo lớn dần (3 lần × nhiều thí nghiệm) | Chấp nhận cho đồ án (C41); nén nếu vượt vài MB |
| Mỗi lần E1 "tiêu" một tin `AVAILABLE` | 30 tin seed hết sau nhiều lần | Reset (`RE_Docker_Local_Guide.md §7`) hoặc chờ `HoldExpiryJob` trả tin (`HOLD_TTL_SECONDS`) |
| Ảnh chụp E3 cần theo thời gian (outbox giảm dần) | Một ảnh trước/sau chưa đủ cho "thời gian tới khi outbox rỗng" | T6.2 thêm chụp lặp theo chu kỳ |
