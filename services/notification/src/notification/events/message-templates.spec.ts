import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { DomainEvent } from '../../messaging/domain-event';
import { NonRetryableEventError } from '../../messaging/event-handler.registry';
import { HANDLED_EVENT_TYPES, renderNotifications } from './message-templates';
import type { NotificationDraft } from './message-templates';

/**
 * Test 1 (`RE.NOTIFICATION/Component_Class_Design.md §3`): mỗi `eventType` ở `API_Spec.md §2` cho đúng người nhận,
 * `type`, `data.deepLink`. Payload lấy từ `contracts/events/examples/` để mẫu thông báo luôn chạy trên đúng hình dạng
 * sự kiện mà bên phát gửi.
 */
const EXAMPLES_DIR = resolve(
  __dirname,
  '..',
  '..',
  '..',
  '..',
  '..',
  'contracts',
  'events',
  'examples',
);
type Payload = Record<string, unknown>;
const example = (eventType: string): DomainEvent<Payload> =>
  JSON.parse(
    readFileSync(resolve(EXAMPLES_DIR, `${eventType}.v1.json`), 'utf8'),
  ) as DomainEvent<Payload>;
const withPayload = (eventType: string, over: Payload): DomainEvent<Payload> => {
  const e = example(eventType);
  return { ...e, payload: { ...e.payload, ...over } };
};

type Who = { user: string } | { role: 'ADMIN' };
const recipients = (drafts: NotificationDraft[]): Who[] =>
  drafts.map((d) => (d.userId ? { user: d.userId } : { role: d.recipientRole as 'ADMIN' }));

// Bảng §2 của API_Spec.md: người nhận (tên trường trong payload hoặc ADMIN), type, deepLink
const TABLE: Array<[string, Array<string>, string, string[]]> = [
  ['identity.registered', ['userId'], 'WELCOME', ['/account']],
  ['identity.profile-updated', [], 'WELCOME', []],
  ['rental.viewing-requested', ['ownerId'], 'VIEWING_REQUESTED', ['/viewings/:viewingId']],
  ['rental.viewing-responded', ['tenantId'], 'VIEWING_RESPONDED', ['/viewings/:viewingId']],
  ['rental.viewing-confirmed', ['ownerId'], 'VIEWING_CONFIRMED', ['/viewings/:viewingId']],
  ['rental.viewing-cancel-requested', ['ownerId'], 'VIEWING_CANCELLED', ['/viewings/:viewingId']],
  // ví dụ trong contracts có reason = LISTING_DEPOSITED
  ['rental.viewing-cancelled', ['tenantId'], 'VIEWING_CANCELLED', ['/viewings/:viewingId']],
  ['rental.deposit-created', ['tenantId'], 'DEPOSIT_CREATED', ['/deposits/:depositId']],
  ['payment.deposited', ['tenantId'], 'DEPOSIT_PAID', ['/deposits/:depositId']],
  ['rental.deposit-expired', ['tenantId'], 'DEPOSIT_EXPIRED', ['/deposits/:depositId']],
  ['rental.deposit-cancelled', ['tenantId'], 'DEPOSIT_CANCELLED', ['/deposits/:depositId']],
  ['rental.deposit-handed-over', ['ownerId'], 'DEPOSIT_HANDED_OVER', ['/deposits/:depositId']],
  ['rental.release-reminder', ['tenantId'], 'RELEASE_REMINDER', ['/deposits/:depositId']],
  [
    'rental.deposit-released',
    ['ownerId', 'tenantId'],
    'DEPOSIT_RELEASED',
    ['/deposits/:depositId', '/deposits/:depositId'],
  ],
  ['payment.refunded', ['tenantId'], 'DEPOSIT_REFUNDED', ['/deposits/:depositId']],
  ['payment.refund-rejected', ['tenantId'], 'REFUND_REJECTED', ['/deposits/:depositId']],
  [
    'payment.late-payment-credited',
    ['tenantId', 'ADMIN'],
    'LATE_PAYMENT',
    ['/deposits/:depositId', '/admin/refund-requests'],
  ],
  [
    'payment.withdrawal-requested',
    ['ADMIN'],
    'WITHDRAWAL_REQUESTED',
    ['/admin/withdrawals/:withdrawalId'],
  ],
  ['payment.withdrawal-completed', ['ownerId'], 'WITHDRAWAL_COMPLETED', ['/withdrawals']],
  ['payment.withdrawal-failed', ['ownerId'], 'WITHDRAWAL_FAILED', ['/withdrawals']],
  ['rental.maintenance-created', ['ownerId'], 'MAINTENANCE_CREATED', ['/landlord/maintenance']],
  ['rental.maintenance-confirmed', ['tenantId'], 'MAINTENANCE_CONFIRMED', ['/my-properties']],
  ['rental.maintenance-completed', ['ownerId'], 'MAINTENANCE_COMPLETED', ['/landlord/maintenance']],
  [
    'rental.maintenance-reported',
    ['ADMIN', 'ownerId'],
    'MAINTENANCE_REPORTED',
    ['/admin/maintenance', '/landlord/maintenance'],
  ],
  [
    'rental.maintenance-resolved',
    ['tenantId', 'ownerId'],
    'MAINTENANCE_RESOLVED',
    ['/my-properties', '/landlord/maintenance'],
  ],
  [
    'rental.move-out-requested',
    ['ownerId'],
    'MOVE_OUT_REQUESTED',
    ['/landlord/rooms?id=:listingId'],
  ],
  ['rental.moved-out', ['tenantId'], 'MOVED_OUT', ['/my-properties']],
];

/** `/deposits/:depositId` → `/deposits/<giá trị trong payload>`. */
const fill = (link: string, p: Payload): string =>
  link.replace(/:([A-Za-z]+)/g, (_, k: string) => String(p[k]));

describe('message-templates (test 1)', () => {
  it('xử lý đúng 27 loại sự kiện, khớp danh sách ví dụ trong contracts/events/examples', () => {
    const contractTypes = readdirSync(EXAMPLES_DIR)
      .map((f) => f.replace(/\.v1\.json$/, ''))
      .sort();
    expect([...HANDLED_EVENT_TYPES].sort()).toEqual(contractTypes);
    expect(TABLE.map(([t]) => t).sort()).toEqual(contractTypes);
  });

  it.each(TABLE)('%s -> người nhận %j, type %s, deepLink', (eventType, who, type, links) => {
    const e = example(eventType);
    const drafts = renderNotifications(e);

    expect(recipients(drafts)).toEqual(
      who.map((w) => (w === 'ADMIN' ? { role: 'ADMIN' } : { user: e.payload[w] as string })),
    );
    drafts.forEach((d, i) => {
      expect(d.type).toBe(type);
      expect(d.data.deepLink).toBe(fill(links[i], e.payload));
      expect(d.title.length).toBeGreaterThan(0);
      expect(d.title.length).toBeLessThanOrEqual(200);
      expect(d.body.length).toBeGreaterThan(0);
      // thông báo theo vai trò: user_id null; thông báo cá nhân: không có recipientRole
      expect(d.userId === null).toBe(d.recipientRole === 'ADMIN');
    });
  });

  it('rental.viewing-cancelled lý do TENANT -> báo chủ trọ', () => {
    const e = withPayload('rental.viewing-cancelled', { reason: 'TENANT' });
    expect(recipients(renderNotifications(e))).toEqual([{ user: e.payload.ownerId }]);
  });

  it('data mang các id có trong payload (không mang id người dùng)', () => {
    const e = example('rental.deposit-created');
    const [d] = renderNotifications(e);
    expect(d.data).toEqual({
      depositId: e.payload.depositId,
      listingId: e.payload.listingId,
      deepLink: `/deposits/${String(e.payload.depositId)}`,
    });
  });

  it('nội dung có số tiền định dạng VND', () => {
    const e = withPayload('payment.deposited', { amountVnd: 3_200_000 });
    expect(renderNotifications(e)[0].body).toContain('3.200.000 đ');
  });

  it('thiếu trường người nhận -> NonRetryableEventError (không thử lại)', () => {
    const e = withPayload('payment.deposited', { tenantId: undefined });
    expect(() => renderNotifications(e)).toThrow(NonRetryableEventError);
  });

  it('eventType không xử lý -> NonRetryableEventError', () => {
    const e = { ...example('payment.deposited'), eventType: 'payment.unknown' };
    expect(() => renderNotifications(e)).toThrow(NonRetryableEventError);
  });
});
