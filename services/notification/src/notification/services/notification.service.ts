import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, FindOptionsWhere, IsNull, Repository } from 'typeorm';
import type { AuthUser } from '../../common/auth/authenticated-user';
import { Paginated } from '../../common/response/response-meta';
import { ListNotificationsQuery, NotificationDto } from '../dto/notification.dto';
import { Notification } from '../entities/notification.entity';
import { notificationNotFound } from '../errors/notification.errors';
import type { NotificationDraft } from '../events/message-templates';

type Caller = Pick<AuthUser, 'sub' | 'roles'>;
type Row = Record<string, unknown>;

/** Dòng thô của `INSERT/UPDATE … RETURNING` / `SELECT` (tên cột snake_case) → entity. */
const fromRow = (r: Row): Notification =>
  Object.assign(new Notification(), {
    id: r.id,
    userId: r.user_id,
    recipientRole: r.recipient_role,
    type: r.type,
    title: r.title,
    body: r.body,
    data: r.data,
    sourceEventId: r.source_event_id,
    readAt: r.read_at,
    createdAt: r.created_at,
  });

/**
 * Thông báo (`RE.NOTIFICATION`). Người gọi thấy thông báo của mình; ADMIN thấy thêm thông báo `recipient_role = 'ADMIN'`.
 * Số truy vấn (`Processing_Flow.md §3`): danh sách 2, đánh dấu 1 (+1 khi `UPDATE` được 0 dòng), ghi từ sự kiện 1.
 */
@Injectable()
export class NotificationService {
  constructor(@InjectRepository(Notification) private readonly repo: Repository<Notification>) {}

  /**
   * Ghi các thông báo của một sự kiện bằng `manager` của consumer (cùng transaction với `processed_events`).
   * Một `INSERT` nhiều dòng, `ON CONFLICT DO NOTHING … RETURNING *`: giao lại khi `processed_events` mất dòng
   * không tạo trùng. Trả các dòng MỚI chèn (dòng trùng không có) để đẩy WebSocket sau commit (T4.4a).
   */
  async createMany(
    manager: EntityManager,
    drafts: NotificationDraft[],
    sourceEventId: string,
  ): Promise<Notification[]> {
    if (drafts.length === 0) return [];
    const result = await manager
      .createQueryBuilder()
      .insert()
      .into(Notification)
      .values(drafts.map((d) => ({ ...d, sourceEventId })))
      .orIgnore()
      .returning('*')
      .execute();
    // Dùng raw (cột snake_case), không dùng identifiers: identifiers ghép theo vị trí, lệch khi có dòng bị bỏ qua
    return (result.raw as Row[]).map(fromRow);
  }

  /** Route 1: mới nhất trước, phân trang, lọc `unread`. */
  async list(user: Caller, query: ListNotificationsQuery): Promise<Paginated<NotificationDto>> {
    const unread: FindOptionsWhere<Notification> = query.unread ? { readAt: IsNull() } : {};
    const where: FindOptionsWhere<Notification>[] = [{ userId: user.sub, ...unread }];
    if (user.roles.includes('ADMIN')) where.push({ recipientRole: 'ADMIN', ...unread });
    const [rows, total] = await this.repo.findAndCount({
      where,
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: query.skip,
      take: query.pageSize,
    });
    return new Paginated(rows.map(NotificationDto.from), query.page, query.pageSize, total);
  }

  /**
   * Route 2: đặt `read_at` lần đầu; đánh dấu lại trả 200 với `read_at` cũ (idempotent).
   * Không có hoặc không thuộc người gọi → `404 NOTIFICATION_NOT_FOUND` (BR-19).
   */
  async markRead(user: Caller, id: string): Promise<NotificationDto> {
    const isAdmin = user.roles.includes('ADMIN');
    const mine = `id = $1 AND (user_id = $2 OR ($3::boolean AND recipient_role = 'ADMIN'))`;
    const params = [id, user.sub, isAdmin];
    const [updated] = (await this.repo.query(
      `UPDATE notifications SET read_at = now() WHERE ${mine} AND read_at IS NULL RETURNING *`,
      params,
    )) as [Row[], number];
    if (updated.length === 1) return NotificationDto.from(fromRow(updated[0]));
    const existing = (await this.repo.query(
      `SELECT * FROM notifications WHERE ${mine}`,
      params,
    )) as Row[];
    if (existing.length === 0) throw notificationNotFound();
    return NotificationDto.from(fromRow(existing[0]));
  }
}
