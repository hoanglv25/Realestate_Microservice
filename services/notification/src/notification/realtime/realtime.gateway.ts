import {
  OnGatewayConnection,
  OnGatewayInit,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { PinoLogger } from 'nestjs-pino';
import type { Server, Socket } from 'socket.io';
import type { AuthUser } from '../../common/auth/authenticated-user';
import { JwtTokenVerifier } from '../../common/auth/jwt-token.verifier';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { NotificationDto } from '../dto/notification.dto';
import type { Notification } from '../entities/notification.entity';

/** Phòng của một người dùng (thông báo cá nhân, `RE.CHAT §3`). */
export const userRoom = (userId: string): string => `user:${userId}`;
/** Phòng theo vai trò (thông báo `recipient_role`, hiện chỉ `ADMIN`). */
export const roleRoom = (role: string): string => `role:${role}`;

/** Lỗi trả cho client ở `connect_error`: `err.message` + `err.data.code` (mã AUTH_* có sẵn). */
const handshakeError = (code: string, message: string): Error =>
  Object.assign(new Error(message), { data: { code } });

/**
 * Socket.IO `/ws` của notification (`RE.CHAT/API_Spec.md §3`, T4.4a). Gateway chỉ chuyển tiếp upgrade, nên
 * xác thực nằm ở đây:
 * - Bắt tay (middleware): `handshake.auth.token` → `JwtTokenVerifier` → `socket.data.user`; sai → `connect_error`.
 * - `handleConnection`: vào phòng `user:<sub>` (+ `role:ADMIN`) ngay, đồng bộ, trước khi có emit nào tới được.
 * - Server không nhận sự kiện từ client (gửi tin đi qua REST). Chỉ transport `websocket`, không CORS (C39).
 *
 * Chỉ đúng khi chạy MỘT instance (phòng nằm trong bộ nhớ); nhiều instance cần adapter Redis.
 */
@WebSocketGateway({ path: '/ws', transports: ['websocket'] })
export class RealtimeGateway implements OnGatewayInit, OnGatewayConnection {
  @WebSocketServer() server!: Server;

  constructor(
    private readonly verifier: JwtTokenVerifier,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(RealtimeGateway.name);
  }

  afterInit(server: Server): void {
    server.use((socket, next) => void this.authenticate(socket, next));
  }

  private async authenticate(socket: Socket, next: (err?: Error) => void): Promise<void> {
    const token: unknown = (socket.handshake.auth as Record<string, unknown> | undefined)?.token;
    if (typeof token !== 'string' || token === '') {
      next(handshakeError(ErrorCode.AUTH_TOKEN_MISSING, 'Thiếu access token (auth.token)'));
      return;
    }
    try {
      (socket.data as { user?: AuthUser }).user = await this.verifier.verify(token);
      next();
    } catch (err) {
      const known = err instanceof AppException;
      this.logger.debug({ code: known ? err.code : undefined }, 'Từ chối kết nối WebSocket');
      next(
        known
          ? handshakeError(err.code, err.message)
          : handshakeError(ErrorCode.AUTH_TOKEN_INVALID, 'Token không hợp lệ'),
      );
    }
  }

  handleConnection(socket: Socket): void {
    const user = (socket.data as { user?: AuthUser }).user;
    if (!user) {
      socket.disconnect(true);
      return;
    }
    const rooms = [userRoom(user.sub)];
    if (user.roles.includes('ADMIN')) rooms.push(roleRoom('ADMIN'));
    void socket.join(rooms);
  }

  /** Đẩy sự kiện `notification` (dữ liệu `NotificationDto`) cho từng dòng vừa commit. */
  emitNotifications(rows: Notification[]): void {
    for (const row of rows) {
      const room = row.userId ? userRoom(row.userId) : roleRoom(row.recipientRole ?? 'ADMIN');
      this.emitToRoom(room, 'notification', NotificationDto.from(row));
    }
  }

  /** Gửi một sự kiện tới một phòng; lỗi chỉ log `warn` (client vẫn tải lại qua REST). Chat (T4.4b) dùng lại. */
  emitToRoom(room: string, event: string, data: unknown): void {
    try {
      this.server.to(room).emit(event, data);
    } catch (err) {
      this.logger.warn({ err, room, event }, 'Đẩy WebSocket lỗi, bỏ qua');
    }
  }
}
