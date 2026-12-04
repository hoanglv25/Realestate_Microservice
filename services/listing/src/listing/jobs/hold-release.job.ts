import { Inject, Injectable } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { rowsOf } from '../services/listing.sql';
import { IntervalJob } from './interval-job';

export interface HoldReleaseConfig {
  /** `LISTING_HOLD_RELEASE_INTERVAL_MS`; `0` tắt (test gọi `runOnce`). */
  intervalMs: number;
  /** `LISTING_HOLD_RELEASE_GRACE_SECONDS`: chỉ nhả tin quá `held_until` hơn khoảng này. */
  graceSeconds: number;
}
export const HOLD_RELEASE_CONFIG = Symbol('HOLD_RELEASE_CONFIG');
export const HOLD_RELEASE_JOB_NAME = 'hold-release';

export interface HoldReleaseResult {
  /** Số tin vừa đưa về `AVAILABLE`. */
  released: number;
  ids: string[];
}

/**
 * Điều kiện lặp ở CTE và ở dòng đích: sau khi khóa dòng, Postgres đánh giá lại điều kiện trên `l`, nên lời giữ
 * chỗ hoặc đổi trạng thái của rental chen vào cùng lúc thì dòng đó bị loại (`API_Spec.md §2.3`).
 */
const RELEASE_SQL = `
  WITH o AS (
    SELECT id, held_by_deposit_id FROM listings
     WHERE status = 'HELD' AND deleted_at IS NULL
       AND held_until < now() - make_interval(secs => $1))
  UPDATE listings AS l
     SET status = 'AVAILABLE', held_until = NULL, held_by_deposit_id = NULL,
         version = l.version + 1, updated_at = now()
    FROM o
   WHERE l.id = o.id AND l.status = 'HELD'
     AND l.held_until < now() - make_interval(secs => $1)
     AND l.held_by_deposit_id IS NOT DISTINCT FROM o.held_by_deposit_id
  RETURNING l.id, o.held_by_deposit_id AS "oldDepositId"`;

/**
 * `HoldReleaseJob` — nhả tin `HELD` **mồ côi** (`RE.LISTING/API_Spec.md §2.3`, `Processing_Flow.md §7`, v2.3, C28).
 *
 * Tin mồ côi: listing đã giữ chỗ nhưng rental không có đơn trỏ tới (rental timeout ở lời giữ chỗ, ghi đơn lỗi rồi
 * nhả chỗ cũng lỗi, hoặc tắt giữa hai bước). `HoldExpiryJob` của rental không thấy tin này, saga chặn bản chụp
 * `HELD` nên A9 không chạy. Mỗi `intervalMs`, một câu `UPDATE` đưa tin `HELD` quá `held_until` hơn `graceSeconds`
 * về `AVAILABLE`. Khoảng đệm để rental tự xử lý đơn có thật trước (link payOS hết hạn đúng `held_until`).
 *
 * Truy vấn: 1 mỗi lượt (`ix_listings_held_until`). Có tin bị nhả → log `warn` (bất thường cần xem); 0 tin → im.
 * Không phát sự kiện (listing không phát sự kiện).
 */
@Injectable()
export class HoldReleaseJob extends IntervalJob {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(SchedulerRegistry) scheduler: SchedulerRegistry,
    @Inject(HOLD_RELEASE_CONFIG) private readonly config: HoldReleaseConfig,
  ) {
    super(scheduler, HOLD_RELEASE_JOB_NAME, config.intervalMs);
  }

  async runOnce(): Promise<HoldReleaseResult> {
    const rows = rowsOf<{ id: string; oldDepositId: string | null }>(
      await this.dataSource.query(RELEASE_SQL, [this.config.graceSeconds]),
    );
    if (rows.length > 0) {
      const detail = rows.map((r) => `${r.id} (đơn cũ ${r.oldDepositId ?? 'không có'})`).join(', ');
      this.logger.warn(
        `Nhả ${rows.length} tin HELD mồ côi quá held_until + ${this.config.graceSeconds} giây: ${detail}`,
      );
    }
    return { released: rows.length, ids: rows.map((r) => r.id) };
  }
}
