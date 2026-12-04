import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { PinoLogger } from 'nestjs-pino';
import type { Server, Socket } from 'socket.io';
import type { AuthUser } from '../../common/auth/authenticated-user';
import { userRoom } from '../../notification/realtime/realtime.gateway';
import {
  allowLookup,
  allowTyping,
  messageRooms,
  parseTyping,
  rememberReadable,
} from '../domain/chat-rules';
import { ConversationService } from '../services/conversation.service';
import { PresenceService } from '../services/presence.service';

type ChatSocketData = {
  user?: AuthUser;
  /** Mốc `typing = true` gần nhất theo hội thoại; chỉ có hội thoại đã qua kiểm quyền (v1.5). */
  typingAt?: Map<string, number>;
  /** Hội thoại đã kiểm được đọc → phòng nhận `typing`, tối đa `TYPING_READABLE_CACHE_MAX` (v1.5). */
  readable?: Map<string, string[]>;
  /** Mốc các lần tra DB kiểm quyền trong 1 giây gần nhất (v1.5). */
  lookups?: number[];
};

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
  /** Cùng server với `RealtimeGateway` (cùng cổng, cùng `/ws`). */
  @WebSocketServer() server!: Server;

  constructor(
    private readonly conversations: ConversationService,
    private readonly presence: PresenceService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(ChatGateway.name);
  }

  /**
   * Gửi một sự kiện chat tới NHIỀU phòng trong một lần: Socket.IO tự bỏ trùng, nên socket ở hai phòng (admin đã
   * tham gia `SUPPORT` vừa ở `user:<id>` vừa ở `role:ADMIN`) chỉ nhận một lần. `RealtimeGateway.emitToRoom`
   * nhận một phòng mỗi lần nên gọi nhiều lần thì trùng. Lỗi chỉ log `warn` (dữ liệu đã lưu, client tải lại qua REST).
   */
  emit(rooms: string[], event: string, data: unknown): void {
    if (rooms.length === 0) return;
    try {
      this.server.to(rooms).emit(event, data);
    } catch (err) {
      this.logger.warn({ err, rooms, event }, 'Đẩy WebSocket chat lỗi, bỏ qua');
    }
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
   * Dữ liệu sai, hết lượt tra quyền, bị chặn spam, hội thoại không có hoặc không đọc được → bỏ qua lặng lẽ.
   *
   * v1.5 (B2): kiểm quyền TRƯỚC khi ghi mốc chặn spam. Hội thoại đã kiểm được nhớ kèm phòng nhận trong
   * `socket.data.readable` (không tra DB lại; người tham gia không bị xóa, admin mới tham gia `SUPPORT` đã ở
   * `role:ADMIN`, nên phòng nhớ không lỗi thời); hội thoại chưa nhớ chỉ được tra tối đa `TYPING_LOOKUPS_PER_SECOND`
   * lần/giây mỗi socket, nên gửi UUID ngẫu nhiên liên tục không thành một truy vấn mỗi gói, và `typingAt` không phình
   * theo id rác.
   */
  @SubscribeMessage('typing')
  async onTyping(@ConnectedSocket() socket: Socket, @MessageBody() body: unknown): Promise<void> {
    const data = socket.data as ChatSocketData;
    const input = parseTyping(body);
    const user = data.user;
    if (!user || !input) return;
    const { conversationId, isTyping } = input;
    data.typingAt ??= new Map();
    data.readable ??= new Map();
    data.lookups ??= [];

    let rooms = data.readable.get(conversationId);
    if (rooms === undefined) {
      if (!allowLookup(data.lookups, Date.now())) return;
      try {
        const c = await this.conversations.assertCanRead(user, conversationId);
        rooms = messageRooms(
          c.type,
          c.participantIds.filter((id) => id !== user.sub),
        );
      } catch {
        return; // 404/403: người gửi không có quyền với hội thoại này → bỏ qua
      }
      const evicted = rememberReadable(data.readable, conversationId, rooms);
      if (evicted !== undefined) data.typingAt.delete(evicted);
    }
    if (!allowTyping(data.typingAt, conversationId, isTyping, Date.now())) return;
    // socket.to: không gửi lại socket đang gõ (tab khác của chính người gõ trong role:ADMIN tự bỏ qua theo userId)
    if (rooms.length > 0) socket.to(rooms).emit('typing', { ...input, userId: user.sub });
  }

  /** Báo online/offline cho người cùng hội thoại (1 truy vấn, chỉ khi chuyển 0 ↔ 1 socket). Lỗi chỉ log. */
  private async announce(userId: string, online: boolean): Promise<void> {
    try {
      const payload = { userId, online, lastSeenAt: this.presence.lastSeenAt(userId) };
      const partners = await this.conversations.partnersOf(userId);
      this.emit(partners.map(userRoom), 'presence', payload);
    } catch (err) {
      this.logger.warn({ err, userId }, 'Báo online/offline lỗi, bỏ qua');
    }
  }
}
