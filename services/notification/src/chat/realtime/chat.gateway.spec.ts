import { randomUUID } from 'node:crypto';
import type { PinoLogger } from 'nestjs-pino';
import type { Socket } from 'socket.io';
import type { AuthUser } from '../../common/auth/authenticated-user';
import { TYPING_LOOKUPS_PER_SECOND } from '../domain/chat-rules';
import type { ConversationService } from '../services/conversation.service';
import type { PresenceService } from '../services/presence.service';
import { ChatGateway } from './chat.gateway';

const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const CID = '7c1e2d34-5b6a-4f70-9e81-2a3b4c5d6e7f';

describe('ChatGateway.onTyping (v1.5, B2)', () => {
  let assertCanRead: jest.Mock;
  let gateway: ChatGateway;
  let emitted: Array<{ rooms: string[]; payload: unknown }>;
  let socket: Socket;

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(10_000);
    assertCanRead = jest.fn(async (_u: AuthUser, id: string) => {
      if (id !== CID) throw new Error('404');
      return { id, type: 'TENANT_LANDLORD', participantIds: [ME, OTHER], isParticipant: true };
    });
    const logger = { setContext: jest.fn(), warn: jest.fn() } as unknown as PinoLogger;
    gateway = new ChatGateway(
      { assertCanRead } as unknown as ConversationService,
      {} as PresenceService,
      logger,
    );
    emitted = [];
    socket = {
      data: { user: { sub: ME, roles: ['TENANT'] } as AuthUser },
      to: (rooms: string[]) => ({
        emit: (_e: string, payload: unknown) => emitted.push({ rooms, payload }),
      }),
    } as unknown as Socket;
  });

  afterEach(() => jest.useRealTimers());

  it('UUID ngẫu nhiên dồn dập: tối đa 5 lần tra DB mỗi giây, không ai nhận gì', async () => {
    for (let i = 0; i < 20; i++) {
      await gateway.onTyping(socket, { conversationId: randomUUID(), isTyping: true });
    }
    expect(assertCanRead).toHaveBeenCalledTimes(TYPING_LOOKUPS_PER_SECOND);
    expect(emitted).toHaveLength(0);
  });

  it('hội thoại thật: tra DB một lần rồi nhớ; vẫn tới người còn lại, chặn 1 lần/giây như cũ', async () => {
    await gateway.onTyping(socket, { conversationId: CID.toUpperCase(), isTyping: true });
    await gateway.onTyping(socket, { conversationId: CID, isTyping: true }); // trong 1 giây: chặn
    await gateway.onTyping(socket, { conversationId: CID, isTyping: false }); // false luôn qua
    jest.setSystemTime(12_000);
    await gateway.onTyping(socket, { conversationId: CID, isTyping: true });
    expect(assertCanRead).toHaveBeenCalledTimes(1);
    expect(emitted.map((e) => e.payload)).toEqual([
      { conversationId: CID, isTyping: true, userId: ME },
      { conversationId: CID, isTyping: false, userId: ME },
      { conversationId: CID, isTyping: true, userId: ME },
    ]);
    expect(emitted[0].rooms).toEqual([`user:${OTHER}`]);
  });

  it('hết lượt tra trong giây vẫn chuyển tiếp được hội thoại đã nhớ', async () => {
    await gateway.onTyping(socket, { conversationId: CID, isTyping: true });
    for (let i = 0; i < 10; i++) {
      await gateway.onTyping(socket, { conversationId: randomUUID(), isTyping: true });
    }
    await gateway.onTyping(socket, { conversationId: CID, isTyping: false });
    expect(emitted).toHaveLength(2);
  });

  it('bị chặn tra DB thì không ghi mốc typing (mốc chỉ ghi sau kiểm quyền)', async () => {
    for (let i = 0; i < 30; i++) {
      await gateway.onTyping(socket, { conversationId: randomUUID(), isTyping: true });
    }
    const data = socket.data as { typingAt?: Map<string, number> };
    expect(data.typingAt?.size ?? 0).toBe(0);
  });
});
