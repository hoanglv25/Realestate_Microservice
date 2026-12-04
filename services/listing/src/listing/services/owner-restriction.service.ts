import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { listingOwnerRestricted } from '../errors/listing.errors';

/**
 * Cờ chặn đăng tin của chủ trọ (bảng `owner_restrictions`). Nguồn sự thật nằm ở rental (yêu cầu bảo trì bị cảnh
 * cáo chưa xong); rental đẩy cờ sang qua `PUT /internal/owners/:ownerId/restriction` sau mỗi lần cảnh cáo / hoàn tất.
 * Listing chỉ đọc cờ khi tạo tin, không gọi ngược rental (giữ hướng S1 rental → listing).
 */
@Injectable()
export class OwnerRestrictionService {
  constructor(private readonly dataSource: DataSource) {}

  /** Ghi đè cờ (upsert): gọi lại cùng giá trị không đổi gì thêm. */
  async set(
    ownerId: string,
    maintenanceBlocked: boolean,
  ): Promise<{ ownerId: string; maintenanceBlocked: boolean }> {
    await this.dataSource.query(
      `INSERT INTO owner_restrictions (owner_id, maintenance_blocked, updated_at)
       VALUES ($1, $2, now())
       ON CONFLICT (owner_id) DO UPDATE
         SET maintenance_blocked = EXCLUDED.maintenance_blocked, updated_at = now()`,
      [ownerId, maintenanceBlocked],
    );
    return { ownerId, maintenanceBlocked };
  }

  /** Chủ trọ đang bị chặn → `403 LISTING_OWNER_RESTRICTED`. 1 truy vấn theo khóa chính. */
  async assertCanPost(ownerId: string): Promise<void> {
    const rows: { maintenance_blocked: boolean }[] = await this.dataSource.query(
      `SELECT maintenance_blocked FROM owner_restrictions WHERE owner_id = $1`,
      [ownerId],
    );
    if (rows[0]?.maintenance_blocked) throw listingOwnerRestricted();
  }
}
