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
 * [cần xác nhận C40] Đang theo đề xuất (a) của A; A chốt khác thì chỉ đổi hàm này.
 */
export function messageRooms(type: ConversationType, participantIds: readonly string[]): string[] {
  const rooms = [...new Set(participantIds)].map(userRoom);
  if (type === 'SUPPORT') rooms.push(roleRoom('ADMIN'));
  return rooms;
}
