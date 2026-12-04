import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import type { AuthUser } from '../../common/auth/authenticated-user';
import { Paginated } from '../../common/response/response-meta';
import { OutboxService } from '../../messaging/outbox.service';
import { ListingClient } from '../clients/listing.client';
import {
  CreateViewingDto,
  ListViewingsQuery,
  RespondViewingDto,
  ViewingDto,
} from '../dto/viewing.dto';
import { Viewing } from '../entities/viewing.entity';
import type { ViewingCancelReason, ViewingStatus } from '../entities/viewing.entity';
import {
  invalidTransition,
  isUniqueViolation,
  listingNotFound,
  notRelated,
  viewingDuplicate,
  viewingNotFound,
  viewingOwnListing,
} from '../errors/rental.errors';

type Caller = Pick<AuthUser, 'sub' | 'roles'>;

/** Dòng `viewings` đọc bằng SQL thô (`RETURNING *`). */
interface ViewingRow {
  id: string;
  listing_id: string;
  tenant_id: string;
  owner_id: string;
  listing_title: string;
  status: ViewingStatus;
  cancel_reason: ViewingCancelReason | null;
  note: string | null;
  response_note: string | null;
  confirmed_at: Date | null;
  cancel_requested_at: Date | null;
  created_at: Date;
}

const toDto = (r: ViewingRow): ViewingDto => ({
  id: r.id,
  listingId: r.listing_id,
  listingTitle: r.listing_title,
  tenantId: r.tenant_id,
  ownerId: r.owner_id,
  status: r.status,
  cancelReason: r.cancel_reason,
  note: r.note,
  responseNote: r.response_note ?? null,
  confirmedAt: r.confirmed_at ? new Date(r.confirmed_at).toISOString() : null,
  cancelRequestedAt: r.cancel_requested_at ? new Date(r.cancel_requested_at).toISOString() : null,
  createdAt: new Date(r.created_at).toISOString(),
});

const basePayload = (r: ViewingRow) => ({
  viewingId: r.id,
  listingId: r.listing_id,
  tenantId: r.tenant_id,
  ownerId: r.owner_id,
});

const updatedRows = (result: unknown): ViewingRow[] =>
  (Array.isArray(result) && Array.isArray(result[0]) ? result[0] : []) as ViewingRow[];

const UNIQUE_OPEN = 'ux_viewings_open_per_tenant';

/**
 * Lịch hẹn xem nhà:
 * 1. User đặt lịch → `REQUESTED` (Đợi chủ trọ xác nhận).
 * 2. Chủ trọ xác nhận (`ACCEPT`) → `CONFIRMED` (User thấy: Đã đặt lịch hẹn).
 *    Chủ trọ từ chối (`DECLINE` + lý do `note`) → `DECLINED` (hiển thị lý do từ chối cho user).
 * 3. User bấm Hủy lịch:
 *    - Nếu đang `REQUESTED` → hủy luôn (`CANCELLED`, `cancel_reason = 'TENANT'`).
 *    - Nếu đang `CONFIRMED` → chuyển `CANCEL_REQUESTED` (Chờ chủ trọ xác nhận hủy).
 * 4. Chủ trọ xác nhận hủy (`APPROVE_CANCEL`) từ `CANCEL_REQUESTED` → `CANCELLED`.
 */
@Injectable()
export class ViewingService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(Viewing) private readonly viewings: Repository<Viewing>,
    private readonly listing: ListingClient,
    private readonly outbox: OutboxService,
  ) {}

  async request(tenantId: string, dto: CreateViewingDto): Promise<ViewingDto> {
    const snap = await this.listing.getSnapshot(dto.listingId);
    if (snap.approvalStatus !== 'APPROVED') throw listingNotFound();
    if (snap.ownerId === tenantId) throw viewingOwnListing();

    try {
      return await this.dataSource.transaction(async (m) => {
        const [r] = (await m.query(
          `INSERT INTO viewings (listing_id, tenant_id, owner_id, listing_title, note)
           VALUES ($1, $2, $3, $4, $5) RETURNING *`,
          [dto.listingId, tenantId, snap.ownerId, snap.title, dto.note ?? null],
        )) as ViewingRow[];
        await this.outbox.add(m, 'rental.viewing-requested', basePayload(r));
        return toDto(r);
      });
    } catch (err) {
      if (isUniqueViolation(err, UNIQUE_OPEN)) throw viewingDuplicate();
      throw err;
    }
  }

  /** Chủ trọ phản hồi: ACCEPT (xác nhận lịch), DECLINE (từ chối + lý do), APPROVE_CANCEL (xác nhận hủy). */
  async respond(ownerId: string, id: string, dto: RespondViewingDto): Promise<ViewingDto> {
    const note = dto.note?.trim() || null;

    if (dto.decision === 'ACCEPT') {
      return this.transition(
        id,
        { column: 'owner_id', userId: ownerId },
        'REQUESTED',
        `status = 'CONFIRMED', confirmed_at = now(), response_note = $3`,
        [note],
        (r) => ({
          type: 'rental.viewing-responded',
          payload: { ...basePayload(r), decision: 'ACCEPTED' },
        }),
      );
    }

    if (dto.decision === 'DECLINE') {
      return this.transition(
        id,
        { column: 'owner_id', userId: ownerId },
        'REQUESTED',
        `status = 'DECLINED', declined_at = now(), response_note = $3`,
        [note],
        (r) => ({
          type: 'rental.viewing-responded',
          payload: {
            ...basePayload(r),
            decision: 'DECLINED',
            ...(note ? { reason: note } : {}),
          },
        }),
      );
    }

    // APPROVE_CANCEL: chủ trọ xác nhận hủy lịch đã hẹn
    return this.transition(
      id,
      { column: 'owner_id', userId: ownerId },
      'CANCEL_REQUESTED',
      `status = 'CANCELLED', cancel_reason = 'TENANT', cancelled_at = now(), response_note = COALESCE($3, response_note)`,
      [note],
      (r) => ({
        type: 'rental.viewing-responded',
        payload: { ...basePayload(r), decision: 'CANCEL_APPROVED' },
      }),
    );
  }

  /** Giữ tương thích nội bộ nếu có caller cũ gọi decline(). */
  decline(
    ownerId: string,
    id: string,
    note = 'Chủ trọ từ chối yêu cầu xem nhà',
  ): Promise<ViewingDto> {
    return this.respond(ownerId, id, { decision: 'DECLINE', note });
  }

  /**
   * Người thuê hủy lịch:
   * - Đang `REQUESTED` (chủ trọ chưa xác nhận) → hủy ngay (`CANCELLED`).
   * - Đang `CONFIRMED` (chủ trọ đã xác nhận) → chuyển `CANCEL_REQUESTED` chờ chủ trọ xác nhận hủy.
   */
  async cancelByTenant(tenantId: string, id: string): Promise<ViewingDto> {
    return this.dataSource.transaction(async (m) => {
      // Thử hủy ngay nếu đang REQUESTED
      const [cancelled] = updatedRows(
        await m.query(
          `UPDATE viewings
              SET status = 'CANCELLED', cancel_reason = 'TENANT', cancelled_at = now(), updated_at = now()
            WHERE id = $1 AND tenant_id = $2 AND status = 'REQUESTED'
            RETURNING *`,
          [id, tenantId],
        ),
      );
      if (cancelled) {
        await this.outbox.add(m, 'rental.viewing-cancelled', {
          ...basePayload(cancelled),
          reason: 'TENANT',
        });
        return toDto(cancelled);
      }

      // Nếu đã CONFIRMED → gửi yêu cầu hủy chờ chủ trọ xác nhận
      const [cancelReq] = updatedRows(
        await m.query(
          `UPDATE viewings
              SET status = 'CANCEL_REQUESTED', cancel_requested_at = now(), updated_at = now()
            WHERE id = $1 AND tenant_id = $2 AND status = 'CONFIRMED'
            RETURNING *`,
          [id, tenantId],
        ),
      );
      if (cancelReq) {
        await this.outbox.add(m, 'rental.viewing-cancel-requested', basePayload(cancelReq));
        return toDto(cancelReq);
      }

      const found = await m.findOneBy(Viewing, { id });
      if (!found) throw viewingNotFound();
      if (found.tenantId !== tenantId) throw notRelated();
      throw invalidTransition();
    });
  }

  /**
   * Chạy TRONG transaction của handler `payment.deposited`: hủy mọi lịch hẹn đang hoạt động
   * (`REQUESTED`, `CONFIRMED`, `CANCEL_REQUESTED`) của NGƯỜI KHÁC trên tin đã được đặt cọc.
   */
  async cancelOthersOnDeposit(
    m: EntityManager,
    listingId: string,
    depositTenantId: string,
  ): Promise<number> {
    const rows = updatedRows(
      await m.query(
        `UPDATE viewings
            SET status = 'CANCELLED', cancel_reason = 'LISTING_DEPOSITED', cancelled_at = now(), updated_at = now()
          WHERE listing_id = $1 AND status IN ('REQUESTED','CONFIRMED','CANCEL_REQUESTED') AND tenant_id <> $2
          RETURNING *`,
        [listingId, depositTenantId],
      ),
    );
    for (const r of rows) {
      await this.outbox.add(m, 'rental.viewing-cancelled', {
        ...basePayload(r),
        reason: 'LISTING_DEPOSITED',
      });
    }
    return rows.length;
  }

  async findMine(user: Caller, query: ListViewingsQuery): Promise<Paginated<ViewingDto>> {
    const isOwner = user.roles.includes('LANDLORD');
    const [rows, total] = await this.viewings.findAndCount({
      where: {
        ...(isOwner ? { ownerId: user.sub } : { tenantId: user.sub }),
        ...(query.listingId ? { listingId: query.listingId } : {}),
        ...(query.status ? { status: query.status } : {}),
      },
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: query.skip,
      take: query.pageSize,
    });
    return new Paginated(rows.map(ViewingDto.from), query.page, query.pageSize, total);
  }

  private async transition(
    id: string,
    actor: { column: 'owner_id' | 'tenant_id'; userId: string },
    expectedStatus: ViewingStatus,
    setSql: string,
    extraParams: unknown[],
    event: (r: ViewingRow) => { type: string; payload: Record<string, unknown> },
  ): Promise<ViewingDto> {
    return this.dataSource.transaction(async (m) => {
      const [r] = updatedRows(
        await m.query(
          `UPDATE viewings SET ${setSql}, updated_at = now()
            WHERE id = $1 AND ${actor.column} = $2 AND status = '${expectedStatus}'
            RETURNING *`,
          [id, actor.userId, ...extraParams],
        ),
      );
      if (!r) {
        const found = await m.findOneBy(Viewing, { id });
        if (!found) throw viewingNotFound();
        const related = actor.column === 'owner_id' ? found.ownerId : found.tenantId;
        if (related !== actor.userId) throw notRelated();
        throw invalidTransition();
      }
      const e = event(r);
      await this.outbox.add(m, e.type, e.payload);
      return toDto(r);
    });
  }
}
