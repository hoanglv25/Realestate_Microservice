import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { classifyCall } from '../clients/call-outcome';
import { PaymentClient } from '../clients/payment.client';
import { canTransition } from '../domain/deposit-state';
import type { Caller } from '../domain/deposit-state';
import { DepositDto } from '../dto/deposit.dto';
import { Deposit } from '../entities/deposit.entity';
import type { DepositStatus } from '../entities/deposit.entity';
import {
  depositForbidden,
  depositInvalidTransition,
  depositNotFound,
} from '../errors/rental.errors';
import { CompensationService } from './compensation.service';
import { errorDetail } from './saga-log';

/** Đơn đã kết thúc ở phía "không thanh toán": gọi hủy lại trả `200` (gọi lại an toàn, đua với `HoldExpiryJob`). */
const ALREADY_RELEASED: ReadonlySet<DepositStatus> = new Set(['CANCELLED', 'EXPIRED']);

/**
 * Người thuê hủy đơn đang chờ thanh toán (`RE.DEPOSIT_SAGA/API_Spec.md §1b`, v1.6). Giao diện gọi khi payOS đưa
 * người thuê về `PAYOS_CANCEL_URL`, để phòng về trống ngay thay vì chờ hết `HOLD_TTL_SECONDS`.
 *
 * Giống `HoldExpiryJob`: hủy link **trước** (BR-09), rồi một `UPDATE ... WHERE status='PENDING_PAYMENT'`
 * (`CompensationService.cancelAfterHold`, không outbox), rồi đẩy `AVAILABLE`. Không transaction nào bao lời gọi HTTP.
 * Truy vấn: 1 đọc + 2 (transaction) + 1 (đánh dấu đã đẩy) = 4; đua thì thêm 1 đọc lại.
 */
@Injectable()
export class DepositCancelService {
  constructor(
    @InjectRepository(Deposit) private readonly deposits: Repository<Deposit>,
    @Inject(PaymentClient) private readonly payment: PaymentClient,
    @Inject(CompensationService) private readonly compensation: CompensationService,
  ) {}

  async cancelPending(caller: Caller, id: string): Promise<DepositDto> {
    const d = await this.loadForTenant(caller, id);
    if (ALREADY_RELEASED.has(d.status)) return DepositDto.from(d, caller, new Date());
    if (!canTransition(d.status, 'CANCELLED', 'TENANT')) throw depositInvalidTransition();

    // 1. Hủy link trước: 200, hoặc 404 (payment chưa có order, không có link để trả)
    let cancelStatus: 200 | 404 = 200;
    try {
      await this.payment.cancelOrder(d.id);
    } catch (err) {
      const business = classifyCall(err) === 'BUSINESS_ERROR';
      const code = errorDetail(err).code;
      if (business && code === 'PAYMENT_ORDER_NOT_FOUND') cancelStatus = 404;
      else if (business && code === 'PAYMENT_ORDER_ALREADY_PAID') throw depositInvalidTransition();
      else throw err; // 503/504: chưa chắc link đã hủy → giữ chỗ, HoldExpiryJob xử lý khi hết hạn
    }

    // 2. CANCELLED + đích AVAILABLE + saga_log, không outbox; đẩy AVAILABLE sau commit
    const cancelled = await this.compensation.cancelAfterHold(
      d,
      {
        step: 'CANCEL_PAYMENT_ORDER',
        outcome: 'OK',
        detail: { status: cancelStatus },
        reason: 'TENANT_CANCELLED',
      },
      { emitEvent: false },
    );
    if (cancelled) {
      const changed = {
        ...d,
        status: 'CANCELLED' as const,
        cancelledReason: 'TENANT_CANCELLED',
        listingTargetStatus: 'AVAILABLE',
      };
      return DepositDto.from(changed as Deposit, caller, new Date());
    }

    // UPDATE 0 dòng: job hết hạn (→ 200) hoặc webhook (→ 409) vừa thắng
    const now = await this.loadForTenant(caller, id);
    if (ALREADY_RELEASED.has(now.status)) return DepositDto.from(now, caller, new Date());
    throw depositInvalidTransition();
  }

  private async loadForTenant(caller: Caller, id: string): Promise<Deposit> {
    const d = await this.deposits.findOneBy({ id });
    if (!d) throw depositNotFound();
    if (d.tenantId !== caller.sub) throw depositForbidden();
    return d;
  }
}
