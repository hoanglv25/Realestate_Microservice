# Phase 7 — Nộp bài

| | |
|---|---|
| **Chủ sở hữu / Cập nhật** | hoang.lv — 2026-11-18 |

**Mục tiêu:** báo cáo cuối kỳ, slide, demo tập dượt, video dự phòng.

**Hạn:** báo cáo cuối kỳ nộp M4 — 2026-12-11 (chốt 2026-11-16); slide, demo, tag M5 — 2026-12-18.

**Điều kiện xong:** tag `v1.0-submission`.

---

## T7.1 Báo cáo cuối kỳ

| | |
|---|---|
| **Người làm** | A — tự giao lại khi cần (trước 2026-11-18: A tổng hợp; A (gateway, identity, notification), B (listing, vòng đời đơn, kiểm thử), C (rental saga, payment)) |
| **Thời lượng** | ~16 giờ: A 6, B 4, C 6 (ước 2026-11-16) |
| **Hạn** | **M4 — 2026-12-11** (nộp báo cáo, chốt 2026-11-16) |
| **Mã WBS** | E8-4a, E8-4b, E8-4c, E7-6 |
| **Đọc trước** | `guides/RE_Report_Defense_Guide.md §1–2`, Báo cáo giữa kỳ v2 |
| **Phụ thuộc** | Phase 6 (cùng hạn M4): bắt đầu viết từ M3 (2026-12-04) các chương không cần số liệu; Bảng 5.3 điền khi E1–E3 có số |

**Các bước:** cập nhật Báo cáo v2: §5.5, Bảng 5.3, Chương 6 (ảnh, log, minh chứng), Phụ lục A (cột "Kết quả thực hiện"), Phụ lục C (khai báo AI theo thực tế); bỏ "dự kiến" ở các bảng API khi đã có `openapi.json`.

**DoD:** Checklist `RE_Report_Defense_Guide.md §2` đủ.

---

## T7.2 Slide

| | |
|---|---|
| **Người làm** | A |
| **Thời lượng** | ~4 giờ (ước 2026-11-16) |
| **Hạn** | M5 — 2026-12-18 |
| **Đọc trước** | `guides/RE_Report_Defense_Guide.md §3` |

**DoD:** ≤ 10 slide `[cần xác nhận]` số slide giảng viên cho phép.

---

## T7.3 Tập demo, video, vấn đáp

| | |
|---|---|
| **Người làm** | A — tự giao lại khi cần (trước 2026-11-18: Cả nhóm) |
| **Thời lượng** | ~3 giờ mỗi người (ước 2026-11-16) |
| **Hạn** | M5 — 2026-12-18 |
| **Mã WBS** | E8-2, E8-3, E8-5a–c |
| **Đọc trước** | `guides/RE_Report_Defense_Guide.md §4–6` |

**Nếu demo trên bản deploy Render gói miễn phí (C34, A chốt 2026-11-30):**

1. Trước demo 5–10 phút: gọi `/health` của gateway, identity, listing, rental, payment (và notification khi có) — mỗi service thức sau khoảng 1 phút; gọi lại tới khi tất cả trả `200`.
2. Đặt `HOLD_TTL_SECONDS` ngắn (ví dụ 60) nếu muốn trình diễn hết hạn giữ chỗ trong buổi demo.
3. Trong buổi demo không để khoảng lặng quá 15 phút; nếu có thì lặp lại bước 1 trước khi thao tác tiếp.
4. Thí nghiệm E1–E10 và số liệu báo cáo lấy trên compose, không lấy trên Render.

**DoD:** Tổng duyệt 2 lần có bấm giờ; video dự phòng ≤ 10 phút; mỗi người trả lời được câu hỏi phần mình.

---

## T7.4 Rà soát cuối

| | |
|---|---|
| **Người làm** | A |
| **Thời lượng** | ~3 giờ (ước 2026-11-16) |
| **Hạn** | M5 — 2026-12-18 |

**Các bước:** rà `requirements-traceability.md`, cột "Bằng chứng" đủ; không còn secret trong repo, collection; tag `v1.0-submission`.

**DoD:** Gói minh chứng (Báo cáo §6.3): commit, OpenAPI, collection, kết quả Newman, số liệu E1–E3, ảnh giao diện, video.
