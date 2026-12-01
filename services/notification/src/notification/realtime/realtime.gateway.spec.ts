import type { PinoLogger } from 'nestjs-pino';
import type { Server, Socket } from 'socket.io';
import type { JwtTokenVerifier } from '../../common/auth/jwt-token.verifier';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { Notification } from '../entities/notification.entity';
import { RealtimeGateway } from './realtime.gateway';

const TENANT = '7c1e2d34-5b6a-4f70-9e81-2a3b4c5d6e7f';
const ADMIN = '0a9b8c7d-6e5f-4a3b-9c2d-1e0f9a8b7c6d';

type Middleware = (socket: Socket, next: (err?: Error) => void) => void | Promise<void>;

function setup(verify: jest.Mock = jest.fn()) {
  const emit = jest.fn();
  const to = jest.fn(() => ({ emit }));
  let middleware: Middleware | undefined;
  const server = {
    to,
    use: (fn: Middleware) => {
      middleware = fn;
    },
  } as unknown as Server;
  const warn = jest.fn();
  const logger = { setContext: jest.fn(), warn, debug: jest.fn(), info: jest.fn() };
  const gateway = new RealtimeGateway(
    { verify } as unknown as JwtTokenVerifier,
    logger as unknown as PinoLogger,
  );
  gateway.server = server;
  gateway.afterInit(server);
  /** Chạy middleware bắt tay với `auth` cho trước, trả lỗi (nếu có) và socket giả. */
  const handshake = async (auth: Record<string, unknown>) => {
    const socket = {
      handshake: { auth },
      data: {} as Record<string, unknown>,
      join: jest.fn(),
      disconnect: jest.fn(),
    };
    let error: (Error & { data?: { code?: string } }) | undefined;
    await middleware!(socket as unknown as Socket, (err) => {
      error = err;
    });
    return { socket, error };
  };
  return { gateway, handshake, to, emit, warn, verify };
}

const row = (over: Partial<Notification>): Notification =>
  Object.assign(new Notification(), {
    id: 'a1b2c3d4-0000-4000-8000-000000000001',
    userId: null,
    recipientRole: null,
    type: 'DEPOSIT_PAID',
    title: 'Đã thanh toán cọc',
    body: 'Khoản cọc đã thanh toán',
    data: { deepLink: '/deposits/x' },
    sourceEventId: 'e-1',
    readAt: null,
    createdAt: new Date('2026-12-01T00:00:00Z'),
    ...over,
  });

describe('RealtimeGateway', () => {
  describe('bắt tay (middleware)', () => {
    it('thiếu token -> connect_error AUTH_TOKEN_MISSING, không gọi verify', async () => {
      const { handshake, verify } = setup();
      const { error } = await handshake({});
      expect(error?.data?.code).toBe(ErrorCode.AUTH_TOKEN_MISSING);
      expect(verify).not.toHaveBeenCalled();
    });

    it('token sai -> connect_error mang đúng mã của JwtTokenVerifier', async () => {
      const verify = jest
        .fn()
        .mockRejectedValue(new AppException(ErrorCode.AUTH_TOKEN_EXPIRED, 'Token đã hết hạn', 401));
      const { handshake } = setup(verify);
      const { error, socket } = await handshake({ token: 'x.y.z' });
      expect(error?.data?.code).toBe(ErrorCode.AUTH_TOKEN_EXPIRED);
      expect(socket.data.user).toBeUndefined();
    });

    it('lỗi lạ khi kiểm token -> AUTH_TOKEN_INVALID (không lộ chi tiết)', async () => {
      const { handshake } = setup(jest.fn().mockRejectedValue(new Error('boom')));
      const { error } = await handshake({ token: 'x.y.z' });
      expect(error?.data?.code).toBe(ErrorCode.AUTH_TOKEN_INVALID);
      expect(error?.message).not.toContain('boom');
    });

    it('token đúng -> cho qua, gắn user vào socket.data', async () => {
      const user = { sub: TENANT, roles: ['TENANT'], exp: 9_999_999_999 };
      const { handshake, verify } = setup(jest.fn().mockResolvedValue(user));
      const { error, socket } = await handshake({ token: 'good' });
      expect(verify).toHaveBeenCalledWith('good');
      expect(error).toBeUndefined();
      expect(socket.data.user).toEqual(user);
    });
  });

  describe('handleConnection', () => {
    it('người thường -> chỉ vào phòng user:<sub>', () => {
      const { gateway } = setup();
      const socket = {
        data: { user: { sub: TENANT, roles: ['TENANT'] } },
        join: jest.fn(),
        disconnect: jest.fn(),
      };
      gateway.handleConnection(socket as unknown as Socket);
      expect(socket.join).toHaveBeenCalledWith([`user:${TENANT}`]);
    });

    it('admin -> vào thêm phòng role:ADMIN', () => {
      const { gateway } = setup();
      const socket = {
        data: { user: { sub: ADMIN, roles: ['ADMIN'] } },
        join: jest.fn(),
        disconnect: jest.fn(),
      };
      gateway.handleConnection(socket as unknown as Socket);
      expect(socket.join).toHaveBeenCalledWith([`user:${ADMIN}`, 'role:ADMIN']);
    });

    it('không có user (không qua middleware) -> ngắt', () => {
      const { gateway } = setup();
      const socket = { data: {}, join: jest.fn(), disconnect: jest.fn() };
      gateway.handleConnection(socket as unknown as Socket);
      expect(socket.join).not.toHaveBeenCalled();
      expect(socket.disconnect).toHaveBeenCalledWith(true);
    });
  });

  describe('emitNotifications', () => {
    it('dòng của người dùng -> user:<id>; dòng theo vai trò -> role:ADMIN; dữ liệu là NotificationDto', () => {
      const { gateway, to, emit } = setup();
      gateway.emitNotifications([
        row({ userId: TENANT }),
        row({ id: 'a1b2c3d4-0000-4000-8000-000000000002', recipientRole: 'ADMIN' }),
      ]);
      expect(to).toHaveBeenNthCalledWith(1, `user:${TENANT}`);
      expect(to).toHaveBeenNthCalledWith(2, 'role:ADMIN');
      expect(emit).toHaveBeenCalledTimes(2);
      expect(emit).toHaveBeenCalledWith('notification', {
        id: 'a1b2c3d4-0000-4000-8000-000000000001',
        type: 'DEPOSIT_PAID',
        title: 'Đã thanh toán cọc',
        body: 'Khoản cọc đã thanh toán',
        data: { deepLink: '/deposits/x' },
        readAt: null,
        createdAt: '2026-12-01T00:00:00.000Z',
      });
    });

    it('emit lỗi -> log warn, không ném, các dòng sau vẫn gửi', () => {
      const { gateway, to, emit, warn } = setup();
      emit.mockImplementationOnce(() => {
        throw new Error('socket hỏng');
      });
      expect(() =>
        gateway.emitNotifications([row({ userId: TENANT }), row({ recipientRole: 'ADMIN' })]),
      ).not.toThrow();
      expect(to).toHaveBeenCalledTimes(2);
      expect(warn).toHaveBeenCalledTimes(1);
    });
  });
});
