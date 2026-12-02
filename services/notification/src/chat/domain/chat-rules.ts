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
  // v1.5: Postgres coi UUID không phân biệt hoa thường; đưa về chữ thường để một hội thoại chỉ có một khóa nhớ
  return { conversationId: conversationId.toLowerCase(), isTyping };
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

/** v1.5 (B2): mỗi socket tra quyền hội thoại CHƯA nhớ tối đa chừng này lần trong 1 giây; quá thì bỏ qua lặng lẽ. */
export const TYPING_LOOKUPS_PER_SECOND = 5;
/** v1.5 (B2): mỗi socket nhớ tối đa chừng này hội thoại đã kiểm được đọc. */
export const TYPING_READABLE_CACHE_MAX = 100;

const LOOKUP_WINDOW_MS = 1000;

/**
 * Có được tra DB kiểm quyền thêm một lần không (cửa sổ trượt 1 giây). `recent` là mốc các lần tra gần đây của
 * socket (lưu ở `socket.data`), luôn ≤ `TYPING_LOOKUPS_PER_SECOND` phần tử. Chặn đường gửi UUID ngẫu nhiên liên tục
 * để mỗi gói một truy vấn.
 */
export function allowLookup(recent: number[], now: number): boolean {
  while (recent.length > 0 && now - recent[0] >= LOOKUP_WINDOW_MS) recent.shift();
  if (recent.length >= TYPING_LOOKUPS_PER_SECOND) return false;
  recent.push(now);
  return true;
}

/**
 * Nhớ hội thoại socket đã kiểm được đọc (kèm giá trị, ví dụ phòng nhận `typing`), để lần sau không tra DB lại. An
 * toàn vì người tham gia không bị xóa và quyền admin với `SUPPORT` không đổi trong một kết nối. Đầy thì bỏ hội thoại
 * nhớ lâu nhất (thứ tự chèn của `Map`) và trả id đó để gateway xóa luôn mốc `typing` của nó; không bỏ gì → `undefined`.
 */
export function rememberReadable<V>(
  cache: Map<string, V>,
  conversationId: string,
  value: V,
): string | undefined {
  if (cache.has(conversationId)) return undefined;
  let evicted: string | undefined;
  if (cache.size >= TYPING_READABLE_CACHE_MAX) {
    evicted = cache.keys().next().value;
    if (evicted !== undefined) cache.delete(evicted);
  }
  cache.set(conversationId, value);
  return evicted;
}
