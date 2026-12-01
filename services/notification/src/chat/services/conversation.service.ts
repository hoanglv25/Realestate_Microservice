import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import type { AuthUser } from '../../common/auth/authenticated-user';
import { Paginated } from '../../common/response/response-meta';
import { canRead, openLockKey } from '../domain/chat-rules';
import {
  ConversationDto,
  ListChatQuery,
  OpenConversationDto,
  ParticipantDto,
  UNKNOWN_USER_NAME,
} from '../dto/chat.dto';
import type { ConversationType } from '../entities/conversation.entity';
import {
  conversationForbidden,
  conversationNotFound,
  selfConversation,
} from '../errors/chat.errors';

interface ConversationRow {
  id: string;
  type: ConversationType;
  listing_id: string | null;
  last_message_at: Date | null;
  last_message_preview: string | null;
  created_at: Date;
}

/** Hội thoại người gọi được phép đọc (kết quả `assertCanRead`). */
export interface ReadableConversation {
  id: string;
  type: ConversationType;
  participantIds: string[];
  isParticipant: boolean;
}

const COLUMNS = `c.id, c.type, c.listing_id, c.last_message_at, c.last_message_preview, c.created_at`;

/**
 * Mở hội thoại, danh sách của tôi, kiểm quyền đọc (`RE.CHAT/API_Spec.md §1` route 1–2, `Component_Class_Design §2`).
 * Truy vấn SQL viết tay (không qua repository) để đếm được số truy vấn mỗi route (`Processing_Flow.md §5`).
 */
@Injectable()
export class ConversationService {
  constructor(private readonly ds: DataSource) {}

  /**
   * Route 1. `TENANT_LANDLORD`: cùng cặp + cùng tin đã có → hội thoại cũ (`created = false`, controller trả `200`).
   * `SUPPORT`: người không phải quản trị viên đã có hội thoại `SUPPORT` → dùng lại; quản trị viên luôn mở mới.
   * Khóa advisory trong transaction làm hai lời mở đồng thời chạy nối tiếp (test 2).
   */
  async open(
    user: AuthUser,
    dto: OpenConversationDto,
  ): Promise<{ created: boolean; conversation: ConversationDto }> {
    const me = user.sub;
    if (dto.type === 'TENANT_LANDLORD' && dto.participantId === me) throw selfConversation();
    const isAdmin = user.roles.includes('ADMIN');

    const { row, created } = await this.ds.transaction(async (m) => {
      if (dto.type === 'TENANT_LANDLORD') {
        const other = dto.participantId as string;
        const listingId = dto.listingId ?? null;
        await this.lock(m, openLockKey({ type: 'TENANT_LANDLORD', me, other, listingId }));
        const [found]: ConversationRow[] = await m.query(
          `SELECT ${COLUMNS} FROM conversations c
             JOIN conversation_participants a ON a.conversation_id = c.id AND a.user_id = $1
             JOIN conversation_participants b ON b.conversation_id = c.id AND b.user_id = $2
            WHERE c.type = 'TENANT_LANDLORD' AND c.listing_id IS NOT DISTINCT FROM $3
            LIMIT 1`,
          [me, other, listingId],
        );
        if (found) return { row: found, created: false };
        return {
          row: await this.insert(m, 'TENANT_LANDLORD', listingId, [me, other]),
          created: true,
        };
      }
      if (!isAdmin) {
        await this.lock(m, openLockKey({ type: 'SUPPORT', me }));
        const [found]: ConversationRow[] = await m.query(
          `SELECT ${COLUMNS} FROM conversations c
             JOIN conversation_participants p ON p.conversation_id = c.id AND p.user_id = $1
            WHERE c.type = 'SUPPORT'
            ORDER BY c.created_at
            LIMIT 1`,
          [me],
        );
        if (found) return { row: found, created: false };
      }
      return { row: await this.insert(m, 'SUPPORT', null, [me]), created: true };
    });

    const participants = await this.participantsOf([row.id]);
    return { created, conversation: toDto(row, participants.get(row.id) ?? []) };
  }

  /**
   * Route 2. Hội thoại tôi tham gia; quản trị viên thấy thêm mọi `SUPPORT`. Mới nhất trước theo tin cuối, hội thoại
   * chưa có tin xếp sau. 3 truy vấn: đếm, trang, người tham gia.
   */
  async listMine(user: AuthUser, q: ListChatQuery): Promise<Paginated<ConversationDto>> {
    const isAdmin = user.roles.includes('ADMIN');
    const where = `c.id IN (SELECT conversation_id FROM conversation_participants WHERE user_id = $1)
                   ${isAdmin ? `OR c.type = 'SUPPORT'` : ''}`;
    const [{ total }]: Array<{ total: number }> = await this.ds.query(
      `SELECT COUNT(*)::int AS total FROM conversations c WHERE ${where}`,
      [user.sub],
    );
    const rows: ConversationRow[] = await this.ds.query(
      `SELECT ${COLUMNS} FROM conversations c WHERE ${where}
        ORDER BY c.last_message_at DESC NULLS LAST, c.created_at DESC, c.id
        LIMIT $2 OFFSET $3`,
      [user.sub, q.pageSize, q.skip],
    );
    const participants = rows.length ? await this.participantsOf(rows.map((r) => r.id)) : new Map();
    return new Paginated(
      rows.map((r) => toDto(r, participants.get(r.id) ?? [])),
      q.page,
      q.pageSize,
      total,
    );
  }

  /**
   * Không có → `404`; không được đọc → `403` (test 1). 1 truy vấn, lấy luôn danh sách người tham gia để route 4 biết
   * gửi `message` tới ai mà không thêm truy vấn (`Processing_Flow.md §5`).
   */
  async assertCanRead(user: AuthUser, conversationId: string): Promise<ReadableConversation> {
    const [row]: Array<{ id: string; type: ConversationType; participant_ids: string[] }> =
      await this.ds.query(
        `SELECT c.id, c.type,
                ARRAY(SELECT p.user_id::text FROM conversation_participants p
                       WHERE p.conversation_id = c.id) AS participant_ids
           FROM conversations c WHERE c.id = $1`,
        [conversationId],
      );
    if (!row) throw conversationNotFound();
    const c = {
      id: row.id,
      type: row.type,
      participantIds: row.participant_ids,
      isParticipant: row.participant_ids.includes(user.sub),
    };
    if (!canRead(c, user.roles)) throw conversationForbidden();
    return c;
  }

  private async lock(m: EntityManager, key: string): Promise<void> {
    await m.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [key]);
  }

  private async insert(
    m: EntityManager,
    type: ConversationType,
    listingId: string | null,
    members: string[],
  ): Promise<ConversationRow> {
    const [row]: ConversationRow[] = await m.query(
      `INSERT INTO conversations (type, listing_id) VALUES ($1, $2)
       RETURNING id, type, listing_id, last_message_at, last_message_preview, created_at`,
      [type, listingId],
    );
    await m.query(
      `INSERT INTO conversation_participants (conversation_id, user_id)
       SELECT $1, unnest($2::uuid[])`,
      [row.id, members],
    );
    return row;
  }

  /** Người tham gia kèm tên từ bản chụp; thiếu bản chụp → "Người dùng" (`API_Spec.md §5` mục 3). 1 truy vấn. */
  private async participantsOf(ids: string[]): Promise<Map<string, ParticipantDto[]>> {
    const rows: Array<{ conversation_id: string; user_id: string; full_name: string | null }> =
      await this.ds.query(
        `SELECT p.conversation_id, p.user_id, s.full_name
         FROM conversation_participants p
         LEFT JOIN user_snapshots s ON s.user_id = p.user_id
        WHERE p.conversation_id = ANY($1::uuid[])
        ORDER BY p.user_id`,
        [ids],
      );
    const map = new Map<string, ParticipantDto[]>();
    for (const r of rows) {
      const list = map.get(r.conversation_id) ?? [];
      list.push({ userId: r.user_id, fullName: r.full_name ?? UNKNOWN_USER_NAME });
      map.set(r.conversation_id, list);
    }
    return map;
  }
}

function toDto(r: ConversationRow, participants: ParticipantDto[]): ConversationDto {
  return {
    id: r.id,
    type: r.type,
    listingId: r.listing_id,
    lastMessageAt: r.last_message_at ? new Date(r.last_message_at).toISOString() : null,
    lastMessagePreview: r.last_message_preview,
    createdAt: new Date(r.created_at).toISOString(),
    participants,
  };
}
