import { canRead, messageRooms, openLockKey, toPreview } from './chat-rules';

describe('chat-rules', () => {
  describe('openLockKey', () => {
    it('TENANT_LANDLORD: không phụ thuộc ai mở trước; khác tin -> khác khóa', () => {
      const ab = openLockKey({ type: 'TENANT_LANDLORD', me: 'a', other: 'b', listingId: 'l1' });
      const ba = openLockKey({ type: 'TENANT_LANDLORD', me: 'b', other: 'a', listingId: 'l1' });
      expect(ab).toBe(ba);
      expect(
        openLockKey({ type: 'TENANT_LANDLORD', me: 'a', other: 'b', listingId: 'l2' }),
      ).not.toBe(ab);
      expect(
        openLockKey({ type: 'TENANT_LANDLORD', me: 'a', other: 'b', listingId: null }),
      ).not.toBe(ab);
    });

    it('SUPPORT: theo người mở', () => {
      expect(openLockKey({ type: 'SUPPORT', me: 'a' })).toBe('chat:SUPPORT:a');
    });
  });

  describe('toPreview', () => {
    it('giữ nguyên tin ngắn; cắt còn 200 ký tự, không làm vỡ emoji', () => {
      expect(toPreview('xin chào')).toBe('xin chào');
      expect(Array.from(toPreview('á'.repeat(500)))).toHaveLength(200);
      const emoji = '😀'.repeat(250);
      const p = toPreview(emoji);
      expect(Array.from(p)).toHaveLength(200);
      expect(p).toBe('😀'.repeat(200));
    });
  });

  describe('canRead (BR-19)', () => {
    it('người tham gia đọc được mọi loại; admin đọc mọi SUPPORT; ngoài ra không', () => {
      expect(canRead({ type: 'TENANT_LANDLORD', isParticipant: true }, ['TENANT'])).toBe(true);
      expect(canRead({ type: 'TENANT_LANDLORD', isParticipant: false }, ['ADMIN'])).toBe(false);
      expect(canRead({ type: 'SUPPORT', isParticipant: false }, ['ADMIN'])).toBe(true);
      expect(canRead({ type: 'SUPPORT', isParticipant: false }, ['LANDLORD'])).toBe(false);
    });
  });

  describe('messageRooms', () => {
    it('TENANT_LANDLORD: phòng user: của từng người tham gia (C40 đề xuất a)', () => {
      expect(messageRooms('TENANT_LANDLORD', ['u1', 'u2'])).toEqual(['user:u1', 'user:u2']);
    });

    it('SUPPORT: thêm role:ADMIN để mọi quản trị viên thấy, kể cả khi chưa tham gia', () => {
      expect(messageRooms('SUPPORT', ['u1'])).toEqual(['user:u1', 'role:ADMIN']);
    });

    it('bỏ trùng (quản trị viên vừa trả lời đã có trong danh sách)', () => {
      expect(messageRooms('TENANT_LANDLORD', ['u1', 'u1'])).toEqual(['user:u1']);
    });
  });
});
