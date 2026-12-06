import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception';
import type { Deposit } from '../entities/deposit.entity';
import { DepositCancelService } from './deposit-cancel.service';

/** `RE.DEPOSIT_SAGA/API_Spec.md §1b`, `Component_Class_Design.md §8` test 20–27 (v1.6). */
const NOW = new Date('2026-12-06T08:02:00.000Z');
const TENANT = { sub: '11111111-1111-4111-8111-111111111111', roles: ['TENANT'] };
const OTHER = { sub: '99999999-9999-4999-8999-999999999999', roles: ['TENANT'] };
const ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const LISTING = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

const deposit = (over: Partial<Deposit> = {}): Deposit =>
  ({
    id: ID,
    listingId: LISTING,
    listingTitle: 'Phòng trọ',
    tenantId: TENANT.sub,
    ownerId: '22222222-2222-4222-8222-222222222222',
    amountVnd: 300_000,
    status: 'PENDING_PAYMENT',
    checkoutUrl: 'https://pay.payos.vn/web/link-1',
    qrCode: 'qr',
    expiresAt: new Date(NOW.getTime() + 8 * 60_000),
    paidAt: null,
    refundDeadlineAt: null,
    autoReleaseAt: null,
    adminConfirmedAt: null,
    adminConfirmedBy: null,
    sellerAcknowledgedAt: null,
    releasedAt: null,
    releaseTrigger: null,
    refundedAt: null,
    withdrawnAt: null,
    refundSyncedAt: null,
    moveOutRequestedAt: null,
    movedOutAt: null,
    cancelledReason: null,
    listingTargetStatus: null,
    listingSyncedAt: null,
    createdAt: new Date(NOW.getTime() - 2 * 60_000),
    ...over,
  }) as Deposit;

const paymentError = (status: HttpStatus, code: string) => new AppException(code, code, status);

function setup(first: Deposit | null = deposit(), reread?: Deposit) {
  const deposits = { findOneBy: jest.fn().mockResolvedValueOnce(first) };
  if (reread) deposits.findOneBy.mockResolvedValueOnce(reread);
  const payment = { cancelOrder: jest.fn().mockResolvedValue({ status: 'CANCELLED' }) };
  const compensation = { cancelAfterHold: jest.fn().mockResolvedValue(true) };
  const service = new DepositCancelService(
    deposits as never,
    payment as never,
    compensation as never,
  );
  return { service, deposits, payment, compensation };
}

const codeOf = (p: Promise<unknown>) =>
  p.then(
    () => 'khong-loi',
    (e: AppException) => `${e.getStatus()} ${(e.getResponse() as { code: string }).code}`,
  );

describe('DepositCancelService.cancelPending (RE.DEPOSIT_SAGA §1b, v1.6)', () => {
  beforeAll(() => jest.useFakeTimers({ now: NOW }));
  afterAll(() => jest.useRealTimers());

  it('test 20: chủ đơn hủy PENDING_PAYMENT -> hủy link TRƯỚC, rồi CANCELLED (TENANT_CANCELLED) không phát sự kiện', async () => {
    const { service, payment, compensation } = setup();
    const dto = await service.cancelPending(TENANT, ID);

    expect(payment.cancelOrder).toHaveBeenCalledWith(ID);
    expect(compensation.cancelAfterHold).toHaveBeenCalledWith(
      expect.objectContaining({ id: ID, listingId: LISTING }),
      {
        step: 'CANCEL_PAYMENT_ORDER',
        outcome: 'OK',
        detail: { status: 200 },
        reason: 'TENANT_CANCELLED',
      },
      { emitEvent: false },
    );
    expect(payment.cancelOrder.mock.invocationCallOrder[0]).toBeLessThan(
      compensation.cancelAfterHold.mock.invocationCallOrder[0],
    );
    expect(dto.status).toBe('CANCELLED');
    expect(dto.checkoutUrl).toBeUndefined(); // không còn chờ thanh toán: không trả link
  });

  it('test 27: payment 404 PAYMENT_ORDER_NOT_FOUND (chưa có link) -> vẫn hủy đơn', async () => {
    const { service, payment, compensation } = setup();
    payment.cancelOrder.mockRejectedValue(
      paymentError(HttpStatus.NOT_FOUND, 'PAYMENT_ORDER_NOT_FOUND'),
    );
    await expect(service.cancelPending(TENANT, ID)).resolves.toMatchObject({
      status: 'CANCELLED',
    });
    expect(compensation.cancelAfterHold.mock.calls[0][1]).toMatchObject({
      detail: { status: 404 },
    });
  });

  it('test 21: không có đơn -> 404; không phải chủ đơn -> 403; không gọi payment', async () => {
    const missing = setup(null);
    expect(await codeOf(missing.service.cancelPending(TENANT, ID))).toBe(
      '404 RENTAL_DEPOSIT_NOT_FOUND',
    );
    const other = setup();
    expect(await codeOf(other.service.cancelPending(OTHER, ID))).toBe('403 FORBIDDEN');
    expect(missing.payment.cancelOrder).not.toHaveBeenCalled();
    expect(other.payment.cancelOrder).not.toHaveBeenCalled();
  });

  it.each(['CANCELLED', 'EXPIRED'] as const)(
    'test 22: đơn đã %s -> 200 trả đơn, không gọi payment, không ghi (gọi lại an toàn)',
    async (status) => {
      const { service, payment, compensation } = setup(deposit({ status }));
      await expect(service.cancelPending(TENANT, ID)).resolves.toMatchObject({ status });
      expect(payment.cancelOrder).not.toHaveBeenCalled();
      expect(compensation.cancelAfterHold).not.toHaveBeenCalled();
    },
  );

  it('test 23: đơn PAID -> 409 RENTAL_INVALID_TRANSITION, không gọi payment', async () => {
    const { service, payment } = setup(deposit({ status: 'PAID' }));
    expect(await codeOf(service.cancelPending(TENANT, ID))).toBe('409 RENTAL_INVALID_TRANSITION');
    expect(payment.cancelOrder).not.toHaveBeenCalled();
  });

  it('test 24: payment 409 PAYMENT_ORDER_ALREADY_PAID (tiền vừa về) -> 409, không hủy đơn', async () => {
    const { service, payment, compensation } = setup();
    payment.cancelOrder.mockRejectedValue(
      paymentError(HttpStatus.CONFLICT, 'PAYMENT_ORDER_ALREADY_PAID'),
    );
    expect(await codeOf(service.cancelPending(TENANT, ID))).toBe('409 RENTAL_INVALID_TRANSITION');
    expect(compensation.cancelAfterHold).not.toHaveBeenCalled();
  });

  it('test 25: payment 503 -> chuyển nguyên 503, không hủy đơn (job hết hạn xử lý sau)', async () => {
    const { service, payment, compensation } = setup();
    payment.cancelOrder.mockRejectedValue(
      paymentError(HttpStatus.SERVICE_UNAVAILABLE, 'UPSTREAM_UNAVAILABLE'),
    );
    expect(await codeOf(service.cancelPending(TENANT, ID))).toBe('503 UPSTREAM_UNAVAILABLE');
    expect(compensation.cancelAfterHold).not.toHaveBeenCalled();
  });

  it('test 26: UPDATE 0 dòng (job hết hạn vừa thắng) -> đọc lại EXPIRED -> 200', async () => {
    const { service, compensation } = setup(deposit(), deposit({ status: 'EXPIRED' }));
    compensation.cancelAfterHold.mockResolvedValue(false);
    await expect(service.cancelPending(TENANT, ID)).resolves.toMatchObject({
      status: 'EXPIRED',
    });
  });

  it('test 26: UPDATE 0 dòng vì webhook vừa thắng (đọc lại PAID) -> 409', async () => {
    const { service, compensation } = setup(deposit(), deposit({ status: 'PAID' }));
    compensation.cancelAfterHold.mockResolvedValue(false);
    expect(await codeOf(service.cancelPending(TENANT, ID))).toBe('409 RENTAL_INVALID_TRANSITION');
  });
});
