# infra/k6 — công cụ đo thí nghiệm lỗi

Dùng cho T6.1 (hạ tầng đo), T6.2 (E1–E3), T6.3 (E4–E10). Thí nghiệm, kỳ vọng và bảng số liệu:
`project-knowledge/guides/RE_Failure_Experiment_Guide.md`. Đo trên compose, không đo trên Render (C34).

## 1. Chuẩn bị (một lần)

```powershell
# Hạ tầng + 6 service
docker compose --env-file .env -f infra/compose/docker-compose.yml --profile dev --profile apps up -d --build
# Người thuê cho k6 (C41): 50 tài khoản k6-tenant-001…050@seed.realestate.local, cùng mật khẩu seed
$env:SEED_USER_PASSWORD='<mật khẩu seed, ≥ 12 ký tự>'
$env:SEED_LOAD_TENANTS='50'
pnpm --filter @realestate/identity seed:users
pnpm --filter @realestate/listing seed:listings     # 30 tin, nếu chưa có
```

Không cần cài k6: `run.mjs` chạy image `grafana/k6:1.8.2` (đổi bằng biến `K6_IMAGE`) trên network
`realestate-net`, gọi service bằng tên container (`http://api-gateway:8080`, `http://rental:3003`).

## 2. Chạy

```powershell
$env:SEED_USER_PASSWORD='<mật khẩu seed>'           # k6 đăng nhập bằng mật khẩu này; không ghi vào file nào
pnpm exp:run e1 --trial                             # chạy thử → results/_trial/e1-<giờ>-gateway/
pnpm exp:run e1 --label lan1                        # lần đo thật → results/e1/<giờ>-gateway-lan1/
pnpm exp:run e1 --target rental --label lan1        # gọi thẳng rental (bỏ qua gateway) để so độ trễ
pnpm exp:snapshot                                   # chỉ chụp dữ liệu, in ra màn hình
```

| Tham số     | Mặc định  | Ý nghĩa                                                  |
| ----------- | --------- | -------------------------------------------------------- |
| `--target`  | `gateway` | `gateway` hoặc `rental`                                  |
| `--vus`     | `50`      | Số người thuê cùng gửi (≤ `SEED_LOAD_TENANTS` đã seed)   |
| `--listing` | tự chọn   | Id tin; không có thì lấy tin `RENT` `AVAILABLE` đầu tiên |
| `--settle`  | `5`       | Giây chờ trước ảnh chụp sau (cho outbox kịp gửi)         |
| `--label`   | —         | Nhãn thư mục (`a-z0-9-`)                                 |
| `--trial`   | —         | Lưu ở `results/_trial/`                                  |

**Lưu ý:** chạy `--trial` một lần làm nóng trước các lần đo thật (lần đầu sau lúc nghỉ chậm hơn nhiều: thử T6.1 p50 442 ms so với 72 ms). Đăng nhập là route công khai, gateway giới hạn theo IP 100 lần/60 giây → chờ ≥ 60 giây giữa hai
lần chạy 50 người. Tin của lần trước đã `HELD`, lần sau tự chọn tin khác; hết tin thì reset
(`RE_Docker_Local_Guide.md §7`).

## 3. Kết quả (commit vào repo, C41)

| File                                          | Nội dung                                                                                                                                                                           |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `raw.json`                                    | File thô: mọi điểm đo của k6 (NDJSON, `--out json`)                                                                                                                                |
| `summary.json`                                | Tóm tắt của k6 (`--summary-export`)                                                                                                                                                |
| `k6.log`                                      | Đầu ra của k6                                                                                                                                                                      |
| `snapshot-before.json`, `snapshot-after.json` | Ảnh chụp dữ liệu trước/sau (`snapshot.mjs`)                                                                                                                                        |
| `result.json`                                 | Đếm lại từ `raw.json`: số response theo status và `error.code`, độ trễ min/p50/p90/p95/max (ms) của request đo                                                                     |
| `meta.json`                                   | Commit, nhánh, có sửa chưa commit không, máy, phiên bản Docker/k6, số VU, tin, biến timeout/retry/TTL/rate limit **đang chạy** trong từng container (lọc bỏ mọi biến giống bí mật) |

## 4. Thêm thí nghiệm

Viết kịch bản `eN-<tên>.js` (dùng `lib/common.js`), thêm một dòng vào `EXPERIMENTS` trong `run.mjs`
(`script`, tên request đo, tên metric đếm status).
