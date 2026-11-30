import type { DomainEvent } from '../../messaging/domain-event';
import { NonRetryableEventError } from '../../messaging/event-handler.registry';

/** Loại thông báo (`RE.NOTIFICATION/API_Spec.md §2`, cột `type`). */
export type NotificationType =
  | 'WELCOME'
  | 'VIEWING_REQUESTED'
  | 'VIEWING_RESPONDED'
  | 'VIEWING_CONFIRMED'
  | 'VIEWING_CANCELLED'
  | 'DEPOSIT_CREATED'
  | 'DEPOSIT_PAID'
  | 'DEPOSIT_EXPIRED'
  | 'DEPOSIT_CANCELLED'
  | 'DEPOSIT_HANDED_OVER'
  | 'RELEASE_REMINDER'
  | 'DEPOSIT_RELEASED'
  | 'DEPOSIT_REFUNDED'
  | 'REFUND_REJECTED'
  | 'LATE_PAYMENT'
  | 'WITHDRAWAL_REQUESTED'
  | 'WITHDRAWAL_COMPLETED'
  | 'WITHDRAWAL_FAILED';

/** Thông báo chưa lưu: gửi một người (`userId`) hoặc theo vai trò (`recipientRole = 'ADMIN'`, `userId = null`). */
export interface NotificationDraft {
  userId: string | null;
  recipientRole: 'ADMIN' | null;
  type: NotificationType;
  title: string;
  body: string;
  data: Record<string, string> & { deepLink: string };
}

type Payload = Record<string, unknown>;
type Recipient = { userId: string } | { role: 'ADMIN' };
type Template = (p: Payload) => Array<{
  to: Recipient;
  type: NotificationType;
  title: string;
  body: string;
  deepLink: string;
}>;

/** Id tài nguyên được chép sang `data` (không chép id người dùng). */
const DATA_KEYS = [
  'depositId',
  'listingId',
  'viewingId',
  'withdrawalId',
  'refundRequestId',
] as const;

const vnd = new Intl.NumberFormat('vi-VN');
const money = (p: Payload): string => `${vnd.format(Number(p.amountVnd))} đ`;

/** Lấy chuỗi bắt buộc trong payload; thiếu thì thử lại cũng vô ích -> DLQ ngay. */
function need(p: Payload, key: string): string {
  const v = p[key];
  if (typeof v !== 'string' || v.length === 0) {
    throw new NonRetryableEventError(`Payload thiếu trường "${key}"`);
  }
  return v;
}
const user = (p: Payload, key: string): Recipient => ({ userId: need(p, key) });
const ADMIN: Recipient = { role: 'ADMIN' };
const depositLink = (p: Payload) => `/deposits/${need(p, 'depositId')}`;
const viewingLink = (p: Payload) => `/viewings/${need(p, 'viewingId')}`;

/**
 * Người nhận, `type`, `deepLink` theo `RE.NOTIFICATION/API_Spec.md §2` (chốt 2026-11-16, `deepLink` C36 2026-11-30).
 * Payload không có tên tin, nên nội dung viết chung; giao diện mở `deepLink` để xem chi tiết.
 */
const TEMPLATES: Record<string, Template> = {
  'identity.registered': (p) => [
    {
      to: user(p, 'userId'),
      type: 'WELCOME',
      title: 'Chào mừng đến với Real-estate',
      body: `Xin chào ${String(p.fullName)}, tài khoản của bạn đã được tạo.`,
      deepLink: '/account',
    },
  ],
  'rental.viewing-requested': (p) => [
    {
      to: user(p, 'ownerId'),
      type: 'VIEWING_REQUESTED',
      title: 'Có yêu cầu xem nhà mới',
      body: 'Một người thuê muốn xem tin đăng của bạn. Hãy phản hồi yêu cầu.',
      deepLink: viewingLink(p),
    },
  ],
  'rental.viewing-responded': (p) => [
    {
      to: user(p, 'tenantId'),
      type: 'VIEWING_RESPONDED',
      title: 'Chủ trọ đã từ chối lịch xem',
      body: 'Chủ trọ đã từ chối yêu cầu xem nhà của bạn. Bạn có thể tìm phòng khác.',
      deepLink: viewingLink(p),
    },
  ],
  'rental.viewing-confirmed': (p) => [
    {
      to: user(p, 'ownerId'),
      type: 'VIEWING_CONFIRMED',
      title: 'Người thuê đã xem nhà',
      body: 'Người thuê xác nhận đã xem nhà của bạn.',
      deepLink: viewingLink(p),
    },
  ],
  'rental.viewing-cancelled': (p) =>
    p.reason === 'LISTING_DEPOSITED'
      ? [
          {
            to: user(p, 'tenantId'),
            type: 'VIEWING_CANCELLED',
            title: 'Lịch xem đã bị hủy',
            body: 'Phòng bạn hẹn xem đã có người đặt cọc nên lịch xem được hủy.',
            deepLink: viewingLink(p),
          },
        ]
      : [
          {
            to: user(p, 'ownerId'),
            type: 'VIEWING_CANCELLED',
            title: 'Lịch xem đã bị hủy',
            body: 'Người thuê đã hủy yêu cầu xem nhà.',
            deepLink: viewingLink(p),
          },
        ],
  'rental.deposit-created': (p) => [
    {
      to: user(p, 'tenantId'),
      type: 'DEPOSIT_CREATED',
      title: 'Đã giữ chỗ, chờ thanh toán',
      body: `Phòng đang được giữ cho bạn. Hãy thanh toán ${money(p)} trước khi hết thời gian giữ chỗ.`,
      deepLink: depositLink(p),
    },
  ],
  'payment.deposited': (p) => [
    {
      to: user(p, 'tenantId'),
      type: 'DEPOSIT_PAID',
      title: 'Đặt cọc thành công',
      body: `Bạn đã đặt cọc ${money(p)}. Tiền được giữ ở ví trung gian của Real-estate.`,
      deepLink: depositLink(p),
    },
  ],
  'rental.deposit-expired': (p) => [
    {
      to: user(p, 'tenantId'),
      type: 'DEPOSIT_EXPIRED',
      title: 'Đơn đặt cọc đã hết hạn',
      body: 'Đơn đã hết hạn vì chưa thanh toán trong thời gian giữ chỗ. Phòng đã được trả lại.',
      deepLink: depositLink(p),
    },
  ],
  'rental.deposit-cancelled': (p) => [
    {
      to: user(p, 'tenantId'),
      type: 'DEPOSIT_CANCELLED',
      title: 'Đơn đặt cọc đã bị hủy',
      body: 'Không tạo được thanh toán nên đơn đã được hủy. Bạn có thể đặt cọc lại.',
      deepLink: depositLink(p),
    },
  ],
  'rental.deposit-handed-over': (p) => [
    {
      to: user(p, 'ownerId'),
      type: 'DEPOSIT_HANDED_OVER',
      title: 'Có đơn đặt cọc mới được bàn giao',
      body: 'Quản trị viên đã bàn giao một đơn đặt cọc cho bạn. Hãy mở đơn để xác nhận.',
      deepLink: depositLink(p),
    },
  ],
  'rental.release-reminder': (p) => [
    {
      to: user(p, 'tenantId'),
      type: 'RELEASE_REMINDER',
      title: 'Tiền cọc sắp được giải ngân',
      body: 'Tiền cọc sắp được tự động chuyển cho chủ trọ. Nếu có vấn đề, hãy yêu cầu hoàn tiền trước thời hạn.',
      deepLink: depositLink(p),
    },
  ],
  'rental.deposit-released': (p) => [
    {
      to: user(p, 'ownerId'),
      type: 'DEPOSIT_RELEASED',
      title: 'Tiền cọc đã được giải ngân',
      body: 'Đơn đặt cọc đã hoàn tất. Bạn có thể tạo lệnh rút tiền.',
      deepLink: depositLink(p),
    },
    {
      to: user(p, 'tenantId'),
      type: 'DEPOSIT_RELEASED',
      title: 'Đơn đặt cọc đã hoàn tất',
      body:
        p.trigger === 'AUTO'
          ? 'Đơn đã tự động giải ngân cho chủ trọ vì không có yêu cầu hoàn tiền.'
          : 'Bạn đã xác nhận nhận phòng, tiền cọc được chuyển cho chủ trọ.',
      deepLink: depositLink(p),
    },
  ],
  'payment.refunded': (p) => [
    {
      to: user(p, 'tenantId'),
      type: 'DEPOSIT_REFUNDED',
      title: 'Đã hoàn tiền cọc',
      body: `Bạn đã được hoàn ${money(p)}.`,
      deepLink: depositLink(p),
    },
  ],
  'payment.refund-rejected': (p) => [
    {
      to: user(p, 'tenantId'),
      type: 'REFUND_REJECTED',
      title: 'Yêu cầu hoàn tiền bị từ chối',
      body: `Lý do: ${String(p.reason ?? '')}`,
      deepLink: depositLink(p),
    },
  ],
  'payment.late-payment-credited': (p) => [
    {
      to: user(p, 'tenantId'),
      type: 'LATE_PAYMENT',
      title: 'Tiền đến sau khi đơn hết hạn',
      body: `Khoản ${money(p)} đến sau khi hết thời gian giữ chỗ nên không được tính là đặt cọc và sẽ được hoàn lại toàn bộ.`,
      deepLink: depositLink(p),
    },
    {
      to: ADMIN,
      type: 'LATE_PAYMENT',
      title: 'Có khoản tiền đến muộn cần hoàn',
      body: `Khoản ${money(p)} đến sau khi đơn hết hạn, cần hoàn 100% cho người thuê.`,
      deepLink: '/admin/refund-requests',
    },
  ],
  'payment.withdrawal-requested': (p) => [
    {
      to: ADMIN,
      type: 'WITHDRAWAL_REQUESTED',
      title: 'Có lệnh rút tiền mới',
      body: `Chủ trọ yêu cầu rút ${money(p)}.`,
      deepLink: `/admin/withdrawals/${need(p, 'withdrawalId')}`,
    },
  ],
  'payment.withdrawal-completed': (p) => [
    {
      to: user(p, 'ownerId'),
      type: 'WITHDRAWAL_COMPLETED',
      title: 'Rút tiền thành công',
      body: `Đã chuyển ${money(p)} vào tài khoản nhận tiền của bạn.`,
      deepLink: '/withdrawals',
    },
  ],
  'payment.withdrawal-failed': (p) => [
    {
      to: user(p, 'ownerId'),
      type: 'WITHDRAWAL_FAILED',
      title: 'Rút tiền thất bại',
      body: `Lý do: ${String(p.reason ?? '')}. Hãy kiểm tra tài khoản nhận tiền rồi tạo lệnh mới.`,
      deepLink: '/withdrawals',
    },
  ],
};

/** 18 loại sự kiện notification nghe (`API_Spec.md §2`; queue `notification.events`). */
export const HANDLED_EVENT_TYPES: readonly string[] = Object.keys(TEMPLATES);

/** Hàm thuần: một sự kiện -> các thông báo cần tạo. Loại không xử lý hoặc payload thiếu người nhận -> DLQ. */
export function renderNotifications(event: DomainEvent<Payload>): NotificationDraft[] {
  const template = TEMPLATES[event.eventType];
  if (!template) {
    throw new NonRetryableEventError(`Không có mẫu thông báo cho "${event.eventType}"`);
  }
  const p = event.payload;
  const ids: Record<string, string> = {};
  for (const k of DATA_KEYS) {
    if (typeof p[k] === 'string') ids[k] = p[k];
  }
  return template(p).map(({ to, type, title, body, deepLink }) => ({
    userId: 'userId' in to ? to.userId : null,
    recipientRole: 'role' in to ? to.role : null,
    type,
    title,
    body,
    data: { ...ids, deepLink },
  }));
}
