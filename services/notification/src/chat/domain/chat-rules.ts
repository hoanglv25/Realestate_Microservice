import { roleRoom, userRoom } from '../../notification/realtime/realtime.gateway';
import type { ConversationType } from '../entities/conversation.entity';

/** `conversations.last_message_preview varchar(200)`. */
export const PREVIEW_MAX_CHARS = 200;

export type OpenLockInput =
  | { type: 'TENANT_LANDLORD'; me: string; other: string; listingId: string | null }
  | { type: 'SUPPORT'; me: string };

/**
 * Khóa `pg_advisory_xact_lock` khi mở hội thoại: hai lời mở đồng thời cùng cặp + cùng tin (hoặc cùng người mở
 * `SUPPORT`) chạy nối tiếp, nên chỉ ra một hội thoại (test 2). Cặp sắp xếp để A mở hay B mở cũng cùng khóa.
 */
export function openLockKey(input: OpenLockInput): string {
  if (input.type === 'SUPPORT') return `chat:SUPPORT:${input.me}`;
  const [x, y] = [input.me, input.other].sort();
  return `chat:TENANT_LANDLORD:${x}:${y}:${input.listingId ?? '-'}`;
}

/** Cắt theo ký tự (code point), không theo đơn vị UTF-16, để không làm vỡ emoji. */
export function toPreview(text: string): string {
  const chars = Array.from(text);
  return chars.length <= PREVIEW_MAX_CHARS ? text : chars.slice(0, PREVIEW_MAX_CHARS).join('');
}

/**
 * Ai đọc được hội thoại (BR-19, `RE.CHAT/API_Spec.md §1`, §5 mục 2): người tham gia; quản trị viên thấy mọi
 * hội thoại `SUPPORT` (trả lời đầu tiên mới thành người tham gia).
 */
export function canRead(
  c: { type: ConversationType; isParticipant: boolean },
  roles: readonly string[],
): boolean {
  return c.isParticipant || (c.type === 'SUPPORT' && roles.includes('ADMIN'));
}

/**
 * Phòng nhận sự kiện `message`: phòng `user:<id>` của từng người tham gia (gateway T4.4a tự cho mỗi socket vào phòng
 * này lúc nối); tin `SUPPORT` tới thêm `role:ADMIN` để quản trị viên chưa tham gia cũng thấy.
 * C40 phương án (a), chốt ở `RE.CHAT` v1.3. Dùng cho mọi sự kiện chat: `message`, `read`, `typing`.
 */
export function messageRooms(type: ConversationType, participantIds: readonly string[]): string[] {
  const rooms = [...new Set(participantIds)].map(userRoom);
  if (type === 'SUPPORT') rooms.push(roleRoom('ADMIN'));
  return rooms;
}

/** Chặn spam `typing` (v1.3): tín hiệu "đang gõ" tối đa 1 lần mỗi khoảng này, mỗi socket mỗi hội thoại. */
export const TYPING_MIN_INTERVAL_MS = 1000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Dữ liệu sự kiện `typing` client gửi lên (`RE.CHAT/API_Spec.md §3`). Sai dạng → `null` (bỏ qua lặng lẽ). */
export function parseTyping(raw: unknown): { conversationId: string; isTyping: boolean } | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { conversationId, isTyping } = raw as Record<string, unknown>;
  if (typeof conversationId !== 'string' || !UUID_RE.test(conversationId)) return null;
  if (typeof isTyping !== 'boolean') return null;
  return { conversationId, isTyping };
}

/**
 * Có chuyển tiếp tín hiệu này không. `isTyping = true` tối đa 1 lần / `TYPING_MIN_INTERVAL_MS` mỗi hội thoại;
 * `false` luôn qua để bên kia tắt ngay. `last` là bộ nhớ riêng của từng socket (lưu ở `socket.data`).
 */
export function allowTyping(
  last: Map<string, number>,
  conversationId: string,
  isTyping: boolean,
  now: number,
): boolean {
  if (!isTyping) return true;
  const prev = last.get(conversationId);
  if (prev !== undefined && now - prev < TYPING_MIN_INTERVAL_MS) return false;
  last.set(conversationId, now);
  return true;
}
