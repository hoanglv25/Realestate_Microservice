import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { AuthUser } from '../../common/auth/authenticated-user';
import { Paginated } from '../../common/response/response-meta';
import { RealtimeGateway } from '../../notification/realtime/realtime.gateway';
import { messageRooms, toPreview } from '../domain/chat-rules';
import { ListChatQuery, MessageDto, ReadReceiptDto } from '../dto/chat.dto';
import { ConversationService } from './conversation.service';

interface MessageRow {
  id: string;
  conversation_id: string;
  sender_id: string;
  text: string;
  created_at: Date;
}

/**
 * Đọc và gửi tin (`RE.CHAT/API_Spec.md §1` route 3–4, `Processing_Flow.md §1`).
 * Gửi: kiểm quyền → transaction (INSERT tin, UPDATE tin cuối) → commit → emit `message`. Emit lỗi chỉ log: tin đã
 * lưu, người nhận tải bù bằng route 3 (`Processing_Flow.md §4`).
 */
@Injectable()
export class MessageService {
  constructor(
    private readonly ds: DataSource,
    private readonly conversations: ConversationService,
    private readonly realtime: RealtimeGateway,
  ) {}

  /** Route 3. Mới nhất trước, phân trang. 2 truy vấn: kiểm quyền, trang kèm tổng (`COUNT(*) OVER ()`). */
  async list(
    user: AuthUser,
    conversationId: string,
    q: ListChatQuery,
  ): Promise<Paginated<MessageDto>> {
    await this.conversations.assertCanRead(user, conversationId);
    const rows: Array<MessageRow & { total: number }> = await this.ds.query(
      `SELECT id, conversation_id, sender_id, text, created_at, COUNT(*) OVER ()::int AS total
         FROM messages WHERE conversation_id = $1
        ORDER BY created_at DESC, id DESC
        LIMIT $2 OFFSET $3`,
      [conversationId, q.pageSize, q.skip],
    );
    let total = rows[0]?.total ?? 0;
    if (rows.length === 0 && q.page > 1) {
      // Trang vượt quá cuối: không có dòng nào mang tổng, đếm riêng (chỉ ở trường hợp này)
      const [{ n }]: Array<{ n: number }> = await this.ds.query(
        `SELECT COUNT(*)::int AS n FROM messages WHERE conversation_id = $1`,
        [conversationId],
      );
      total = n;
    }
    return new Paginated(rows.map(toDto), q.page, q.pageSize, total);
  }

  /**
   * Route 4. 3 truy vấn; quản trị viên trả lời `SUPPORT` lần đầu thêm 1 (vào `conversation_participants`,
   * `API_Spec.md §5` mục 2).
   */
  async send(user: AuthUser, conversationId: string, text: string): Promise<MessageDto> {
    const c = await this.conversations.assertCanRead(user, conversationId);
    const joining = !c.isParticipant; // chỉ có thể là quản trị viên với SUPPORT (canRead)
    const row = await this.ds.transaction(async (m) => {
      const [inserted]: MessageRow[] = await m.query(
        `INSERT INTO messages (conversation_id, sender_id, text) VALUES ($1, $2, $3)
         RETURNING id, conversation_id, sender_id, text, created_at`,
        [conversationId, user.sub, text],
      );
      await m.query(
        `UPDATE conversations SET last_message_at = $2, last_message_preview = $3 WHERE id = $1`,
        [conversationId, inserted.created_at, toPreview(text)],
      );
      if (joining) {
        await m.query(
          `INSERT INTO conversation_participants (conversation_id, user_id) VALUES ($1, $2)
           ON CONFLICT DO NOTHING`,
          [conversationId, user.sub],
        );
      }
      // v1.3: người gửi đã đọc tới tin của chính mình (tin của mình không thành "chưa đọc")
      await m.query(
        `UPDATE conversation_participants SET last_read_at = GREATEST(last_read_at, $3)
          WHERE conversation_id = $1 AND user_id = $2`,
        [conversationId, user.sub, inserted.created_at],
      );
      return inserted;
    });

    // Sau commit mới đẩy (bàn giao T4.4b). emitToRoom tự bắt lỗi và log: tin đã lưu, người nhận tải lại bằng route 3.
    const dto = toDto(row);
    const recipients = joining ? [...c.participantIds, user.sub] : c.participantIds;
    for (const room of messageRooms(c.type, recipients)) {
      this.realtime.emitToRoom(room, 'message', dto);
    }
    return dto;
  }

  /**
   * Route 5 (v1.3): đánh dấu đã đọc tới hiện tại, `GREATEST` để không lùi khi hai tab gọi lệch giờ. 2 truy vấn.
   * Admin chưa tham gia `SUPPORT` đọc được nhưng chưa có dòng người tham gia → không ghi, không đẩy.
   * Sau khi ghi: đẩy `read` tới người tham gia (+ `role:ADMIN` với `SUPPORT`) để bên kia hiện "Đã xem".
   */
  async markRead(user: AuthUser, conversationId: string): Promise<ReadReceiptDto> {
    const c = await this.conversations.assertCanRead(user, conversationId);
    if (!c.isParticipant) return { conversationId, userId: user.sub, lastReadAt: null };
    // TypeORM (postgres) trả `[dòng[], số dòng bị sửa]` cho UPDATE … RETURNING, khác SELECT
    const [[row]]: [Array<{ last_read_at: Date }>, number] = await this.ds.query(
      `UPDATE conversation_participants
          SET last_read_at = GREATEST(COALESCE(last_read_at, '-infinity'), now())
        WHERE conversation_id = $1 AND user_id = $2
        RETURNING last_read_at`,
      [conversationId, user.sub],
    );
    const receipt: ReadReceiptDto = {
      conversationId,
      userId: user.sub,
      lastReadAt: new Date(row.last_read_at).toISOString(),
    };
    for (const room of messageRooms(c.type, c.participantIds)) {
      this.realtime.emitToRoom(room, 'read', receipt);
    }
    return receipt;
  }
}

function toDto(r: MessageRow): MessageDto {
  return {
    id: r.id,
    conversationId: r.conversation_id,
    senderId: r.sender_id,
    text: r.text,
    createdAt: new Date(r.created_at).toISOString(),
  };
}
