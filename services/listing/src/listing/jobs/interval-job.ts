import { Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import type { SchedulerRegistry } from '@nestjs/schedule';

/**
 * Khung chạy định kỳ của listing (`RE.LISTING/Component_Class_Design.md` bảng v2.3, T2.9): `HoldReleaseJob`.
 * Chép nguyên từ `services/rental/src/rental/jobs/interval-job.ts` (T3.4b, `RE.DEPOSIT_SAGA/Component_Class_Design.md §7`);
 * không import chéo service. Khung trùng ở hai service → ứng viên đưa vào `_template-nest` (ADR-0014, tech-debt #29).
 *
 * - Lúc khởi động đăng ký `setInterval` vào `SchedulerRegistry` (`@nestjs/schedule` 6.1.3) theo biến `*_INTERVAL_MS`;
 *   `0` = tắt lịch (test gọi `runOnce()` trực tiếp).
 * - Lượt trước chưa xong thì bỏ lượt mới (không chạy chồng).
 * - Lượt lỗi (DB...) chỉ log `warn`, không làm dừng lịch; lượt sau chạy lại.
 * - Tắt app: xóa interval nếu `ScheduleModule` chưa tự dọn.
 *
 * Lớp con chỉ viết `runOnce()`: một lượt xử lý, chạy lại an toàn (mọi thay đổi là `UPDATE ... WHERE` theo trạng thái).
 * Nhiều bản sao vẫn đúng nếu `runOnce()` chỉ ghi bằng `UPDATE ... WHERE` có điều kiện.
 */
export abstract class IntervalJob implements OnApplicationBootstrap, OnApplicationShutdown {
  protected readonly logger = new Logger(this.constructor.name);
  private running = false;

  protected constructor(
    private readonly schedulerRegistry: SchedulerRegistry,
    private readonly jobName: string,
    private readonly intervalMs: number,
  ) {}

  /** Một lượt xử lý. */
  abstract runOnce(): Promise<unknown>;

  onApplicationBootstrap(): void {
    if (this.intervalMs <= 0) return;
    this.schedulerRegistry.addInterval(
      this.jobName,
      setInterval(() => void this.tick(), this.intervalMs),
    );
  }

  onApplicationShutdown(): void {
    // ScheduleModule cũng tự dọn interval khi tắt: chỉ xóa nếu còn
    if (this.schedulerRegistry.doesExist('interval', this.jobName)) {
      this.schedulerRegistry.deleteInterval(this.jobName);
    }
  }

  /** Một lượt theo lịch; bỏ qua nếu lượt trước chưa xong; lỗi không làm dừng lịch. */
  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.runOnce();
    } catch (err) {
      this.logger.warn(`${this.jobName} lỗi (DB?), lượt sau chạy lại: ${(err as Error).message}`);
    } finally {
      this.running = false;
    }
  }
}
