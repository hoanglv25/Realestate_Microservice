# Hướng dẫn thí nghiệm lỗi

> Đề yêu cầu tối thiểu 2 tình huống lỗi có số liệu. E1, E2, E3 là bắt buộc (Báo cáo v2 §5.4.3); E4–E10 bổ sung (Bảng 5.4).
>
> **Mọi ô trống điền bằng số đo thật.** Cột "Kỳ vọng" là giả thuyết. Kết quả khác kỳ vọng thì ghi đúng và giải thích. Ô "Chưa đo" chỉ được thay khi có bằng chứng.

| | |
|---|---|
| **Chủ sở hữu / Cập nhật** | hoang.lv — 2026-12-01 (T6.1: công cụ đo thật ở `infra/k6/`, §1–2) |

## 1. Chuẩn bị

| Việc | Ghi chú |
|---|---|
| Thống nhất `HTTP_TIMEOUT_MS` | `van-de-can-quyet-dinh.md` A2. Đổi giữa các lần đo thì số liệu không so được |
| Rút ngắn hạn | `HOLD_TTL_SECONDS=60`, `AUTO_RELEASE` vài chục giây (đơn vị: A3) |
| Seed | 30 tin (`seed:listings`); người thuê cho k6: `seed:users` với `SEED_LOAD_TENANTS=50` (C41) — `infra/k6/README.md §1` |
| Ghi môi trường | `pnpm exp:run` tự ghi `meta.json`: commit, máy, số VU, giờ chạy, phiên bản k6, biến timeout/retry/TTL/rate limit **đang chạy** trong từng container |
| Reset giữa các lần | `down -v` rồi dựng lại để dữ liệu sạch |

Báo cáo v2 không định nghĩa chế độ "trước/sau xử lý" như các đề tài có cờ tắt cơ chế chịu lỗi. Nếu muốn có cột "trước" thì cần cờ tắt timeout/retry/bù trừ `[cần xác nhận]`; nếu không, mỗi thí nghiệm so **trước, trong, sau** sự cố.

## 2. Công cụ (T6.1)

Mọi thứ ở `infra/k6/` — cách chạy chi tiết: `infra/k6/README.md`. Tóm tắt:

```powershell
$env:SEED_USER_PASSWORD='<mật khẩu seed>'
pnpm exp:run e1 --trial                 # chạy thử, lưu ở infra/k6/results/_trial/
pnpm exp:run e1 --label lan1            # lần đo thật, lưu ở infra/k6/results/e1/<giờ>-gateway-lan1/
pnpm exp:run e1 --target rental         # cùng E1 nhưng gọi thẳng rental (so độ trễ gateway)
pnpm exp:snapshot                       # chỉ chụp dữ liệu, in ra màn hình
```

| Thành phần | Vai trò |
|---|---|
| `run.mjs` | Ảnh chụp trước → k6 (image `grafana/k6:1.8.2`, network `realestate-net` — tên cố định trong compose) → chờ `--settle` giây → ảnh chụp sau → `result.json` đếm lại từ file thô → `meta.json` |
| `e1-concurrent-deposit.js` | E1: `VUS` người thuê tải, mỗi người 1 `POST /deposits` cùng lúc vào một tin; đếm theo status + `error.code` |
| `lib/common.js` | Đăng nhập nhiều người (trong `setup`, không tính vào số đo), chọn tin `RENT` `AVAILABLE`, `Idempotency-Key` |
| `snapshot.mjs` | 6 chỉ số dưới đây, đọc qua `docker exec re-postgres psql` (superuser trong container, không cần mật khẩu) |

Mỗi lần chạy một thư mục: `raw.json` (mọi điểm đo của k6, file thô), `summary.json`, `k6.log`, `snapshot-before.json`, `snapshot-after.json`, `result.json`, `meta.json`. Commit cả thư mục (C41).

**Ảnh chụp dữ liệu** (`snapshot.mjs`):

| Chỉ số | Truy vấn |
|---|---|
| Đơn hoạt động mỗi BĐS | `rental_db`: tin có `count(*) > 1` đơn `PENDING_PAYMENT`/`PAID`/`REFUND_REQUESTED` (đúng: rỗng) |
| Trạng thái đơn | `rental_db`: `status, count(*)` của `deposits` |
| Trạng thái BĐS | `listing_db`: `status, count(*)` của `listings` chưa xóa |
| Outbox tồn | identity, listing, rental, payment: `outbox_events` có `published_at IS NULL` |
| Số dư ví vs giao dịch | `payment_db`: `admin_wallet.balance_vnd` so với Σ(`DEPOSIT_IN`, `LATE_PAYMENT_IN`) − Σ(`WITHDRAW_OUT`, `REFUND_OUT`) → `consistent` |
| Sự kiện đã xử lý | listing, rental, payment, notification: `count(*)` của `processed_events` |

Có `--listing <id>` (run.mjs luôn truyền): thêm trạng thái tin đang đo và số đơn hoạt động trên tin đó.

**Lưu ý khi đo:** chạy một lần làm nóng (`--trial`) trước 3 lần đo — lần đầu sau lúc nghỉ chậm hơn rõ (thử T6.1: p50 442 ms so với 72 ms). Route đăng nhập công khai bị rate limit theo IP (`RATE_LIMIT_IP` 100/60 s) — chờ ≥ 60 s giữa hai lần E1 50 người. Mỗi lần E1 tự chọn một tin còn `AVAILABLE` khác (tin của lần trước đã `HELD`). Đơn thành công gọi payOS thật (môi trường thử) nên độ trễ có phần internet tới payOS.

## 3. E1 — 50 yêu cầu đặt cọc đồng thời một BĐS (bắt buộc)

**Câu hỏi:** chỉ một người giữ được chỗ không? Gateway tốn bao nhiêu thời gian?

| Chỉ số | Kỳ vọng | Lần 1 | Lần 2 | Lần 3 |
|---|---|---|---|---|
| Số `201` | 1 | | | |
| Số `409` | 49 | | | |
| Số `5xx` | 0 | | | |
| Đơn hoạt động trên BĐS | 1 | | | |
| p50, p95 qua gateway (ms) | | | | |
| p50, p95 gọi thẳng rental (ms) | | | | |

## 4. E2 — Tắt listing khi có người đặt cọc (bắt buộc)

```powershell
# tải nền: đặt cọc nhiều BĐS khác nhau + xem đơn, hoàn, thông báo
docker compose ... stop listing      # sau 15 giây
docker compose ... start listing     # sau 25 giây
```

| Chỉ số | Kỳ vọng | Trước | Trong | Sau |
|---|---|---|---|---|
| Tỉ lệ `201/409/503/504` của `POST /deposits` | Trong: `503` có mã rõ | | | |
| Đơn được tạo khi listing tắt | 0 | | | |
| `GET /deposits/mine`, thông báo | `200` | | | |
| p95 (ms) | | | | |
| Thời gian hồi phục sau khi bật (giây) | | | | |

## 5. E3 — Tắt RabbitMQ rồi bật lại (bắt buộc)

```powershell
docker compose ... stop rabbitmq
# đặt cọc, gửi webhook hợp lệ
docker compose ... start rabbitmq
```

| Chỉ số | Kỳ vọng | Kết quả |
|---|---|---|
| `POST /deposits` khi RabbitMQ tắt | `201` | |
| Webhook khi RabbitMQ tắt | `200`, payment commit, outbox tăng | |
| Outbox tồn lúc bật lại | > 0 | |
| Thời gian tới khi outbox rỗng (giây) | | |
| Đơn chuyển `PAID` sau khi bật | Có | |
| `processed_events` = số sự kiện duy nhất | Có | |

## 6. Bảng tổng hợp cho báo cáo (Bảng 5.3)

| Chỉ số | E1 | E2 | E3 |
|---|---|---|---|
| Số mẫu, số lần lặp | | | |
| p50, p95 (ms) | | | |
| Tỉ lệ `201/409/503/504` | | | |
| Đơn hoạt động trên một BĐS | | | Không áp dụng |
| Sự kiện gửi bù, xử lý trùng | Không áp dụng | Không áp dụng | |
| Thời gian hội tụ (giây) | Không áp dụng | | |

## 7. E4–E10 (Bảng 5.4)

| Mã | Kịch bản | Tiêu chí | Kết quả |
|---|---|---|---|
| E4 | `HOLD_TTL_SECONDS=60`, không thanh toán | Link hủy trước; `EXPIRED` ≤ 70 giây; BĐS `AVAILABLE` | |
| E5 | Webhook hợp lệ sau khi `EXPIRED` | `late_payments`, `LATE_PAYMENT_IN`, yêu cầu hoàn 100% `SYSTEM`; đơn giữ `EXPIRED` | |
| E6 | Rút ngắn tự giải ngân | Có nhắc; `RELEASED` đúng hạn; BĐS `RENTED` | |
| E7 | Yêu cầu hoàn đúng lúc `AutoReleaseJob` | Một trạng thái cuối | |
| E8 | Payment dừng ngay sau khi giữ chỗ | BĐS về `AVAILABLE`; không đơn treo | |
| E9 | Message hỏng vào queue | Vào `<queue>.dlq`; consumer xử lý tiếp | |
| E10 | Sau mỗi kịch bản | Số dư ví = Σ vào − Σ ra | |

E7 cần chỉnh `auto_release_at` trong DB hoặc biến thời gian để hai việc trùng nhau; ghi cách làm.

## 8. Trình bày

- Lấy trung vị 3 lần, ghi cả 3 giá trị vào phụ lục.
- Lưu kết quả thô k6, log theo `correlationId`, ảnh chụp dữ liệu trước/sau, kèm commit.
- Mỗi kịch bản viết: hiện tượng, số liệu, nguyên nhân, kết luận.
