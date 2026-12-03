import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ListingSummaryDto } from '../dto/listing-summary.dto';
import { listingNotFound } from '../errors/listing.errors';
import { ListingPresenter } from './listing.presenter';
import { SearchRow } from './listing-search.sql';
import { locationColumns } from './listing.sql';

const COVER_JOIN = `LEFT JOIN LATERAL (SELECT i.object_key FROM listing_images i WHERE i.listing_id = l.id ORDER BY i.sort_order, i.created_at, i.id LIMIT 1) cover ON true`;

const SUMMARY_COLUMNS = `l.id, l.owner_id AS "ownerId", l.listing_type AS "listingType", l.title, l.property_type AS "propertyType", l.price_vnd::float8 AS "priceVnd", l.deposit_amount_vnd::float8 AS "depositAmountVnd", l.area_m2::float8 AS "areaM2", l.bedrooms, l.bathrooms, l.address, ${locationColumns('l')}, l.amenities, ST_Y(l.location::geometry) AS lat, ST_X(l.location::geometry) AS lng, l.status, l.created_at AS "createdAt", cover.object_key AS "coverKey"`;

/** Quản lý danh sách BĐS yêu thích của người dùng trên `listing_db`. */
@Injectable()
export class FavoritesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly presenter: ListingPresenter,
  ) {}

  /** Danh sách tin yêu thích của tôi (mới lưu nhất ở đầu), chỉ trả các tin đã duyệt, chưa xóa, chưa ẩn. */
  async listMine(userId: string): Promise<ListingSummaryDto[]> {
    const rows = await this.dataSource.query<SearchRow[]>(
      `SELECT ${SUMMARY_COLUMNS}
         FROM listing_favorites f
         JOIN listings l ON l.id = f.listing_id
         ${COVER_JOIN}
        WHERE f.user_id = $1
          AND l.approval_status = 'APPROVED'
          AND l.deleted_at IS NULL
          AND l.status <> 'HIDDEN'
        ORDER BY f.created_at DESC, l.id DESC`,
      [userId],
    );
    return this.presenter.presentSummaries(rows);
  }

  /** Lưu một tin vào danh sách yêu thích (idempotent). */
  async add(userId: string, listingId: string): Promise<{ listingId: string; favorited: true }> {
    const exists = await this.dataSource.query<{ id: string }[]>(
      `SELECT id FROM listings
        WHERE id = $1 AND approval_status = 'APPROVED' AND deleted_at IS NULL`,
      [listingId],
    );
    if (exists.length === 0) throw listingNotFound();

    await this.dataSource.query(
      `INSERT INTO listing_favorites (user_id, listing_id)
       VALUES ($1, $2)
       ON CONFLICT (user_id, listing_id) DO NOTHING`,
      [userId, listingId],
    );
    return { listingId, favorited: true };
  }

  /** Bỏ một tin khỏi danh sách yêu thích. */
  async remove(userId: string, listingId: string): Promise<void> {
    await this.dataSource.query(
      `DELETE FROM listing_favorites WHERE user_id = $1 AND listing_id = $2`,
      [userId, listingId],
    );
  }

  /** Xóa toàn bộ danh sách yêu thích của người dùng. */
  async clearAll(userId: string): Promise<void> {
    await this.dataSource.query(`DELETE FROM listing_favorites WHERE user_id = $1`, [userId]);
  }
}
