import { PresenceService } from './presence.service';

describe('PresenceService (v1.3)', () => {
  it('chỉ báo chuyển trạng thái khi 0 ↔ 1 socket (nhiều tab không đẩy lại)', () => {
    const p = new PresenceService();
    expect(p.isOnline('u1')).toBe(false);
    expect(p.connect('u1')).toBe(true); // tab 1: vừa online
    expect(p.connect('u1')).toBe(false); // tab 2: đã online
    expect(p.isOnline('u1')).toBe(true);
    expect(p.disconnect('u1', new Date('2026-12-02T10:00:00Z'))).toBe(false); // còn 1 tab
    expect(p.disconnect('u1', new Date('2026-12-02T10:05:00Z'))).toBe(true); // tab cuối đóng
    expect(p.isOnline('u1')).toBe(false);
    expect(p.lastSeenAt('u1')).toBe('2026-12-02T10:05:00.000Z');
  });

  it('ngắt khi chưa từng nối không làm âm, không báo chuyển', () => {
    const p = new PresenceService();
    expect(p.disconnect('u2', new Date())).toBe(false);
    expect(p.connect('u2')).toBe(true);
  });

  it('người chưa từng online: lastSeenAt null', () => {
    expect(new PresenceService().lastSeenAt('u3')).toBeNull();
  });
});
