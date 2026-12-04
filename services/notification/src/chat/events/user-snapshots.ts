import type { EntityManager } from 'typeorm';

/** Phần payload `identity.registered` v1 mà chat dùng (`contracts/events/identity.registered.v1.schema.json`). */
export interface UserSnapshotInput {
  userId: string;
  fullName: string;
  role: string;
}

/**
 * Ghi bản chụp tên và vai trò vào `user_snapshots` để chat hiển thị tên (`RE.CHAT/API_Spec.md §5` mục 3).
 * Upsert: giao lại cùng người chỉ cập nhật.
 *
 * Hàm thuần nhận `manager` của consumer (cùng transaction với `processed_events`), được `DomainEventsHandler` gọi
 * khi gặp `identity.registered` (C36: mỗi loại sự kiện một handler). Không phải provider, nên không tạo vòng phụ
 * thuộc giữa `NotificationModule` và `ChatModule`. Payload đã được `payload-rules.ts` kiểm trước.
 */
export async function upsertUserSnapshot(m: EntityManager, p: UserSnapshotInput): Promise<void> {
  await m.query(
    `INSERT INTO user_snapshots (user_id, full_name, role) VALUES ($1, $2, $3)
     ON CONFLICT (user_id) DO UPDATE
       SET full_name = EXCLUDED.full_name, role = EXCLUDED.role, updated_at = now()`,
    [p.userId, p.fullName, p.role],
  );
}
