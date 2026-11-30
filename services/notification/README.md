# @realestate/notification

Notification-service: thông báo trong ứng dụng tạo từ sự kiện. Cổng **3005**, DB `notification_db`, RabbitMQ (nghe queue `notification.events`: `identity.*`, `rental.*`, `payment.*`). Không dùng Redis, S3, không có API nội bộ.
Dựng từ `services/_template-nest` nên dùng chung log JSON, correlation ID, định dạng lỗi, health check, outbox/consumer chống trùng (đọc README của template cho các phần đó).

Thiết kế: `project-knowledge/design/NOTIFICATION/RE.NOTIFICATION/` (v1.2). Giải thích code: `project-knowledge/guides/RE_Notification_Code_Walkthrough.md`.

## Chức năng (T4.2)

| Route (`/api/v1`)               | Quyền        | Mô tả                                                                                                               |
| ------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------- |
| `GET /notifications`            | đã đăng nhập | Thông báo của tôi, mới nhất trước, phân trang, lọc `unread=true`; ADMIN thấy thêm thông báo gửi quản trị viên       |
| `PATCH /notifications/:id/read` | đã đăng nhập | Đánh dấu đã đọc; gọi lại vẫn `200`, `readAt` không đổi; không có hoặc của người khác → `404 NOTIFICATION_NOT_FOUND` |

Sự kiện: nghe 18 loại (`RE.NOTIFICATION/API_Spec.md §2`), mỗi sự kiện → `message-templates.ts` → ghi `notifications` cùng transaction với `processed_events`. Payload thiếu người nhận → DLQ ngay.

Chưa có (theo kế hoạch): đẩy WebSocket `/ws` (T4.4a), chat `src/chat/` (T4.4b), kiểm chứng DLQ và dừng/bật lại (T4.3).

## Chạy

```powershell
pnpm infra:up                                                 # postgres, rabbitmq (ở gốc repo)
pnpm --filter @realestate/notification dev                    # tự tạo .env từ .env.example
pnpm --filter @realestate/notification migration:run          # lần đầu, và khi có migration mới
pnpm --filter @realestate/notification test                   # unit (mẫu thông báo 18 loại sự kiện)
pnpm --filter @realestate/notification test:e2e               # e2e trong tiến trình (không cần hạ tầng)
pnpm --filter @realestate/notification test:infra             # Postgres + RabbitMQ thật
```

Trong Docker: `docker compose --env-file .env -f infra/compose/docker-compose.yml --profile dev --profile apps up -d --build notification`
(chạy migration từ host trước). Notification không publish cổng ra host, gọi qua gateway `8080`.

## Biến môi trường riêng

Bắt buộc để bật thông báo: `DATABASE_URL`, `RABBITMQ_URL`, `RABBITMQ_QUEUE=notification.events`, `JWT_PUBLIC_KEY` hoặc `JWT_PUBLIC_KEY_PATH`, `JWT_ISSUER`. Thiếu `DATABASE_URL` hoặc `RABBITMQ_URL` thì module thông báo không nạp. Chi tiết ở `.env.example`.
