import type { DomainEvent } from '../../messaging/domain-event';
import { NonRetryableEventError } from '../../messaging/event-handler.registry';
import { checkPayload } from './payload-rules';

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
  | 'WITHDRAWAL_FAILED'
  | 'MAINTENANCE_CREATED'
  | 'MAINTENANCE_CONFIRMED'
  | 'MAINTENANCE_COMPLETED'
  | 'MAINTENANCE_REPORTED'
  | 'MAINTENANCE_RESOLVED'
  | 'MOVE_OUT_REQUESTED'
  | 'MOVED_OUT';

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
  'requestId',
  'reportId',
] as const;

const vnd = new Intl.NumberFormat('vi-VN');
const money = (p: Payload): string => `${vnd.format(Number(p.amountVnd))} đ`;

/** Đọc id đã được `checkPayload` kiểm (UUID). */
const need = (p: Payload, key: string): string => p[key] as string;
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
  'identity.profile-updated': () => [],
  'rental.viewing-requested': (p) => [
    {
      to: user(p, 'ownerId'),
      type: 'VIEWING_REQUESTED',
      title: 'Có yêu cầu xem nhà mới',
      body: 'Một người thuê muốn xem tin đăng của bạn. Hãy phản hồi yêu cầu.',
      deepLink: viewingLink(p),
    },
  ],
  'rental.viewing-responded': (p) => {
    const decision = String(p.decision ?? 'DECLINED');
    if (decision === 'ACCEPTED') {
      return [
        {
          to: user(p, 'tenantId'),
          type: 'VIEWING_RESPONDED',
          title: 'Chủ trọ đã xác nhận lịch hẹn',
          body: 'Chủ trọ đã xác nhận lịch xem nhà của bạn. Trạng thái hiện tại: Đã đặt lịch hẹn.',
          deepLink: viewingLink(p),
        },
      ];
    }
    if (decision === 'CANCEL_APPROVED') {
      return [
        {
          to: user(p, 'tenantId'),
          type: 'VIEWING_CANCELLED',
          title: 'Chủ trọ đã xác nhận hủy lịch hẹn',
          body: 'Yêu cầu hủy lịch xem nhà của bạn đã được chủ trọ xác nhận.',
          deepLink: viewingLink(p),
        },
      ];
    }
    const reason =
      typeof p.reason === 'string' && p.reason.trim() ? ` Lý do: ${p.reason.trim()}` : '';
    return [
      {
        to: user(p, 'tenantId'),
        type: 'VIEWING_RESPONDED',
        title: 'Chủ trọ đã từ chối lịch xem',
        body: `Chủ trọ đã từ chối yêu cầu xem nhà của bạn.${reason}`,
        deepLink: viewingLink(p),
      },
    ];
  },
  'rental.viewing-cancel-requested': (p) => [
    {
      to: user(p, 'ownerId'),
      type: 'VIEWING_CANCELLED',
      title: 'Người thuê yêu cầu hủy lịch hẹn',
      body: 'Người thuê muốn hủy lịch xem nhà đã được xác nhận. Hãy vào mục Lịch xem để xác nhận hủy.',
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
      title: 'Có đơn đặt cọc mới',
      body: 'Quản trị viên đã xác nhận nhận đủ tiền cọc. Đơn đang chờ giải ngân, bạn rút được tiền khi người thuê nhận phòng hoặc sau 3 ngày.',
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
  'rental.maintenance-created': (p) => [
    {
      to: user(p, 'ownerId'),
      type: 'MAINTENANCE_CREATED',
      title: 'Có yêu cầu báo sự cố / sửa chữa mới',
      body: 'Người thuê vừa gửi yêu cầu sửa chữa cho căn phòng đang thuê. Hãy kiểm tra và xác nhận lịch thợ.',
      deepLink: '/landlord/maintenance',
    },
  ],
  'rental.maintenance-confirmed': (p) => [
    {
      to: user(p, 'tenantId'),
      type: 'MAINTENANCE_CONFIRMED',
      title: 'Chủ trọ đã xác nhận yêu cầu sửa chữa',
      body: 'Chủ trọ đã tiếp nhận yêu cầu bảo trì của bạn. Trạng thái đã chuyển sang Đợi sửa chữa.',
      deepLink: '/my-properties',
    },
  ],
  'rental.maintenance-completed': (p) => [
    {
      to: user(p, 'ownerId'),
      type: 'MAINTENANCE_COMPLETED',
      title: 'Người thuê xác nhận đã sửa xong',
      body: 'Yêu cầu bảo trì đã được người thuê xác nhận hoàn tất.',
      deepLink: '/landlord/maintenance',
    },
  ],
  'rental.maintenance-reported': (p) => [
    {
      to: ADMIN,
      type: 'MAINTENANCE_REPORTED',
      title: 'Có báo cáo chủ trọ không sửa chữa',
      body: `Người thuê phản hồi: ${String(p.reason ?? '')}`,
      deepLink: '/admin/maintenance',
    },
    {
      to: user(p, 'ownerId'),
      type: 'MAINTENANCE_REPORTED',
      title: 'Yêu cầu bảo trì bị người thuê báo cáo Admin',
      body: `Lý do: ${String(p.reason ?? '')}. Quản trị viên sẽ xem xét xử lý.`,
      deepLink: '/landlord/maintenance',
    },
  ],
  'rental.maintenance-resolved': (p) => {
    const action = String(p.penaltyAction ?? 'NONE');
    const note = String(p.adminNote ?? '');
    const landlordTitle =
      action === 'LOCK_ACCOUNT'
        ? 'Tài khoản bị khóa do vi phạm bảo trì'
        : action === 'WARNING'
          ? 'Cảnh cáo chính thức về vi phạm bảo trì'
          : 'Báo cáo bảo trì đã được quản trị viên xem xét';
    const tenantTitle =
      action === 'NONE'
        ? 'Quản trị viên đã phản hồi báo cáo bảo trì'
        : 'Quản trị viên đã xử phạt chủ trọ theo báo cáo của bạn';
    return [
      {
        to: user(p, 'tenantId'),
        type: 'MAINTENANCE_RESOLVED',
        title: tenantTitle,
        body: `Kết luận: ${note}`,
        deepLink: '/my-properties',
      },
      {
        to: user(p, 'ownerId'),
        type: 'MAINTENANCE_RESOLVED',
        title: landlordTitle,
        body: `Ghi chú từ Admin: ${note}`,
        deepLink: '/landlord/maintenance',
      },
    ];
  },
  // Trả phòng (RE.DEPOSIT_LIFECYCLE v1.4)
  'rental.move-out-requested': (p) => [
    {
      to: user(p, 'ownerId'),
      type: 'MOVE_OUT_REQUESTED',
      title: 'Người thuê yêu cầu trả phòng',
      body: `Người thuê phòng "${String(p.listingTitle ?? '')}" muốn trả phòng. Hãy kiểm tra phòng rồi xác nhận để mở cho thuê lại.`,
      deepLink: `/landlord/rooms?id=${String(p.listingId)}`,
    },
  ],
  'rental.moved-out': (p) => [
    {
      to: user(p, 'tenantId'),
      type: 'MOVED_OUT',
      title: 'Chủ trọ đã xác nhận trả phòng',
      body: `Bạn đã trả phòng "${String(p.listingTitle ?? '')}". Cảm ơn bạn đã sử dụng dịch vụ.`,
      deepLink: '/my-properties',
    },
  ],
};

/** 27 loại sự kiện notification nghe (`API_Spec.md §2`; queue `notification.events`). */
export const HANDLED_EVENT_TYPES: readonly string[] = Object.keys(TEMPLATES);

/** Hàm thuần: một sự kiện -> các thông báo cần tạo. Loại không xử lý hoặc payload sai quy tắc (`payload-rules.ts`) -> DLQ. */
export function renderNotifications(event: DomainEvent<Payload>): NotificationDraft[] {
  const template = TEMPLATES[event.eventType];
  if (!template) {
    throw new NonRetryableEventError(`Không có mẫu thông báo cho "${event.eventType}"`);
  }
  checkPayload(event);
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
