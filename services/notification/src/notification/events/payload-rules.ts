import { isUUID } from 'class-validator';
import type { DomainEvent } from '../../messaging/domain-event';
import { NonRetryableEventError } from '../../messaging/event-handler.registry';

/**
 * Quy tắc payload phía nhận (`RE.NOTIFICATION/API_Spec.md §9`, C37): chỉ các trường mẫu thông báo dùng — id người nhận,
 * id tài nguyên chép vào `data`, số tiền, chuỗi hiển thị, giá trị chọn nhánh nội dung. Trường lạ bỏ qua
 * (`contracts/events/README.md` "Quy tắc cho consumer"). `payload-rules.spec.ts` đối chiếu từng quy tắc với
 * `contracts/events/*.schema.json` trong CI, nên hợp đồng đổi mà quên sửa ở đây thì test đỏ.
 */
export type PayloadRule =
  | { field: string; kind: 'uuid' }
  | { field: string; kind: 'text' }
  | { field: string; kind: 'positiveInt' }
  | { field: string; kind: 'enum'; values: readonly string[] };

const uuid = (...fields: string[]): PayloadRule[] =>
  fields.map((field) => ({ field, kind: 'uuid' }));
const text = (field: string): PayloadRule => ({ field, kind: 'text' });
const amount: PayloadRule = { field: 'amountVnd', kind: 'positiveInt' };
const oneOf = (field: string, values: readonly string[]): PayloadRule => ({
  field,
  kind: 'enum',
  values,
});

export const PAYLOAD_RULES: Record<string, PayloadRule[]> = {
  // role: chat (T4.4b) ghi vào user_snapshots
  'identity.registered': [
    ...uuid('userId'),
    text('fullName'),
    oneOf('role', ['TENANT', 'LANDLORD', 'ADMIN']),
  ],
  'identity.profile-updated': [
    ...uuid('userId'),
    text('fullName'),
    oneOf('role', ['TENANT', 'LANDLORD', 'ADMIN']),
  ],
  'rental.viewing-requested': uuid('viewingId', 'listingId', 'ownerId'),
  'rental.viewing-responded': uuid('viewingId', 'listingId', 'tenantId'),
  'rental.viewing-confirmed': uuid('viewingId', 'listingId', 'ownerId'),
  'rental.viewing-cancel-requested': uuid('viewingId', 'listingId', 'ownerId', 'tenantId'),
  'rental.viewing-cancelled': [
    ...uuid('viewingId', 'listingId', 'tenantId', 'ownerId'),
    oneOf('reason', ['TENANT', 'LISTING_DEPOSITED']),
  ],
  'rental.deposit-created': [...uuid('depositId', 'listingId', 'tenantId'), amount],
  'payment.deposited': [...uuid('depositId', 'tenantId'), amount],
  'rental.deposit-expired': uuid('depositId', 'listingId', 'tenantId'),
  'rental.deposit-cancelled': uuid('depositId', 'listingId', 'tenantId'),
  'rental.deposit-handed-over': uuid('depositId', 'listingId', 'ownerId'),
  'rental.release-reminder': uuid('depositId', 'listingId', 'tenantId'),
  'rental.deposit-released': [
    ...uuid('depositId', 'listingId', 'tenantId', 'ownerId'),
    oneOf('trigger', ['TENANT', 'AUTO']),
  ],
  'payment.refunded': [...uuid('depositId', 'refundRequestId', 'tenantId'), amount],
  'payment.refund-rejected': [...uuid('depositId', 'refundRequestId', 'tenantId'), text('reason')],
  'payment.late-payment-credited': [...uuid('depositId', 'tenantId'), amount],
  'payment.withdrawal-requested': [...uuid('withdrawalId', 'depositId'), amount],
  'payment.withdrawal-completed': [...uuid('withdrawalId', 'depositId', 'ownerId'), amount],
  'payment.withdrawal-failed': [
    ...uuid('withdrawalId', 'depositId', 'ownerId'),
    amount,
    text('reason'),
  ],
  'rental.maintenance-created': [
    ...uuid('requestId', 'listingId', 'ownerId', 'tenantId'),
    oneOf('category', ['ELECTRIC', 'WATER', 'FURNITURE', 'OTHER']),
  ],
  'rental.maintenance-confirmed': uuid('requestId', 'listingId', 'tenantId', 'ownerId'),
  'rental.maintenance-completed': uuid('requestId', 'listingId', 'ownerId', 'tenantId'),
  'rental.maintenance-reported': [
    ...uuid('requestId', 'reportId', 'listingId', 'tenantId', 'ownerId'),
    text('reason'),
  ],
  'rental.maintenance-resolved': [
    ...uuid('requestId', 'reportId', 'listingId', 'tenantId', 'ownerId'),
    oneOf('penaltyAction', ['NONE', 'WARNING', 'LOCK_ACCOUNT']),
    text('adminNote'),
  ],
  // Trả phòng (RE.DEPOSIT_LIFECYCLE v1.4)
  'rental.move-out-requested': [
    ...uuid('depositId', 'listingId', 'tenantId', 'ownerId'),
    text('listingTitle'),
  ],
  'rental.moved-out': [
    ...uuid('depositId', 'listingId', 'tenantId', 'ownerId'),
    text('listingTitle'),
  ],
};

function violation(rule: PayloadRule, value: unknown): string | null {
  switch (rule.kind) {
    case 'uuid':
      return typeof value === 'string' && isUUID(value, 'all') ? null : 'phải là UUID';
    case 'text':
      return typeof value === 'string' && value.trim().length > 0
        ? null
        : 'phải là chuỗi khác rỗng';
    case 'positiveInt':
      return Number.isInteger(value) && (value as number) >= 1 ? null : 'phải là số nguyên ≥ 1';
    case 'enum':
      return typeof value === 'string' && rule.values.includes(value)
        ? null
        : `phải thuộc ${rule.values.join(' | ')}`;
  }
}

/**
 * Kiểm payload trước khi dựng thông báo. Sai thì thử lại cũng vô ích → `NonRetryableEventError` → DLQ ngay
 * (`RE.MESSAGING/Processing_Flow.md §2`), liệt kê mọi trường sai trong một lỗi.
 */
export function checkPayload(event: DomainEvent<Record<string, unknown>>): void {
  const rules = PAYLOAD_RULES[event.eventType];
  if (!rules) {
    throw new NonRetryableEventError(`Không có quy tắc payload cho "${event.eventType}"`);
  }
  const p: unknown = event.payload;
  if (!p || typeof p !== 'object' || Array.isArray(p)) {
    throw new NonRetryableEventError(`Payload của "${event.eventType}" không phải object`);
  }
  const errors = rules
    .map((rule) => {
      const v = violation(rule, (p as Record<string, unknown>)[rule.field]);
      return v ? `${rule.field} ${v}` : null;
    })
    .filter((x): x is string => x !== null);
  if (errors.length) {
    throw new NonRetryableEventError(`Payload "${event.eventType}" sai: ${errors.join('; ')}`);
  }
}
