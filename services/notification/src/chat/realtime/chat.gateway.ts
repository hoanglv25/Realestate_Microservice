import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import { PinoLogger } from 'nestjs-pino';
import type { Socket } from 'socket.io';
import type { AuthUser } from '../../common/auth/authenticated-user';
import { RealtimeGateway, userRoom } from '../../notification/realtime/realtime.gateway';
import { allowTyping, messageRooms, parseTyping } from '../domain/chat-rules';
import { ConversationService } from '../services/conversation.service';
import { PresenceService } from '../services/presence.service';

type ChatSocketData = { user?: AuthUser; typingAt?: Map<string, number> };

/**
 * Phần socket của chat (`RE.CHAT/API_Spec.md §3`, v1.3): đang nhập và online/offline.
 *
 * Cùng `path: '/ws'`, cùng cổng với `RealtimeGateway` (T4.4a) → NestJS dùng CHUNG một server Socket.IO: vẫn một kết
 * nối mỗi tab, token đã kiểm ở middleware bắt tay của T4.4a (`socket.data.user`), phòng `user:`/`role:ADMIN` do
 * T4.4a join. Gateway này chỉ thêm việc của chat, không sửa `RealtimeGateway`.
 *
 * Tin nhắn và đã đọc vẫn ghi qua REST (một đường ghi). `typing` là tín hiệu tạm: chỉ chuyển tiếp, không ghi DB.
 * Online đếm trong bộ nhớ, đúng khi chạy MỘT instance.
 */
@WebSocketGateway({ path: '/ws', transports: ['websocket'] })
export class ChatGateway implements OnGatewayConnection, OnGatewayDisconnect {
  constructor(
    private readonly conversations: ConversationService,
    private readonly presence: PresenceService,
    private readonly realtime: RealtimeGateway,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(ChatGateway.name);
  }

  handleConnection(socket: Socket): void {
    const user = (socket.data as ChatSocketData).user;
    if (user && this.presence.connect(user.sub)) void this.announce(user.sub, true);
  }

  handleDisconnect(socket: Socket): void {
    const user = (socket.data as ChatSocketData).user;
    if (user && this.presence.disconnect(user.sub, new Date())) void this.announce(user.sub, false);
  }

  /**
   * `typing` `{ conversationId, isTyping }` → `{ conversationId, userId, isTyping }` tới người còn lại.
   * Dữ liệu sai, bị chặn spam, hội thoại không có hoặc không đọc được → bỏ qua lặng lẽ (không trả lỗi cho client).
   */
  @SubscribeMessage('typing')
  async onTyping(@ConnectedSocket() socket: Socket, @MessageBody() body: unknown): Promise<void> {
    const data = socket.data as ChatSocketData;
    const input = parseTyping(body);
    if (!data.user || !input) return;
    data.typingAt ??= new Map();
    if (!allowTyping(data.typingAt, input.conversationId, input.isTyping, Date.now())) return;
    try {
      const c = await this.conversations.assertCanRead(data.user, input.conversationId);
      const others = c.participantIds.filter((id) => id !== data.user!.sub);
      const rooms = messageRooms(c.type, others);
      // socket.to: không gửi lại socket đang gõ (tab khác của chính người gõ trong role:ADMIN tự bỏ qua theo userId)
      if (rooms.length > 0) {
        socket.to(rooms).emit('typing', { ...input, userId: data.user.sub });
      }
    } catch {
      // 404/403: người gửi không có quyền với hội thoại này → bỏ qua
    }
  }

  /** Báo online/offline cho người cùng hội thoại (1 truy vấn, chỉ khi chuyển 0 ↔ 1 socket). Lỗi chỉ log. */
  private async announce(userId: string, online: boolean): Promise<void> {
    try {
      const payload = { userId, online, lastSeenAt: this.presence.lastSeenAt(userId) };
      for (const partner of await this.conversations.partnersOf(userId)) {
        this.realtime.emitToRoom(userRoom(partner), 'presence', payload);
      }
    } catch (err) {
      this.logger.warn({ err, userId }, 'Báo online/offline lỗi, bỏ qua');
    }
  }
}
