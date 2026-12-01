import { Injectable } from '@nestjs/common';

/**
 * Trạng thái online (`RE.CHAT/API_Spec.md §3`, v1.3): online = có ≥ 1 socket đang mở. Đếm trong bộ nhớ, đúng khi
 * chạy MỘT instance (giống phòng của `RealtimeGateway`); `lastSeenAt` mất khi khởi động lại.
 */
@Injectable()
export class PresenceService {
  private readonly sockets = new Map<string, number>();
  private readonly seen = new Map<string, string>();

  /** Thêm một socket; `true` khi người dùng vừa chuyển sang online (0 → 1). */
  connect(userId: string): boolean {
    const n = (this.sockets.get(userId) ?? 0) + 1;
    this.sockets.set(userId, n);
    return n === 1;
  }

  /** Bớt một socket; `true` khi socket cuối cùng đóng (1 → 0), ghi `lastSeenAt`. */
  disconnect(userId: string, at: Date): boolean {
    const n = this.sockets.get(userId) ?? 0;
    if (n === 0) return false;
    if (n > 1) {
      this.sockets.set(userId, n - 1);
      return false;
    }
    this.sockets.delete(userId);
    this.seen.set(userId, at.toISOString());
    return true;
  }

  isOnline(userId: string): boolean {
    return this.sockets.has(userId);
  }

  lastSeenAt(userId: string): string | null {
    return this.seen.get(userId) ?? null;
  }
}
