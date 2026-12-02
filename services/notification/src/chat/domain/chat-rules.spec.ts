import {
  allowLookup,
  allowTyping,
  canRead,
  messageRooms,
  openLockKey,
  parseTyping,
  rememberReadable,
  toPreview,
  TYPING_LOOKUPS_PER_SECOND,
  TYPING_MIN_INTERVAL_MS,
  TYPING_READABLE_CACHE_MAX,
} from './chat-rules';

const CID = '7c1e2d34-5b6a-4f70-9e81-2a3b4c5d6e7f';

describe('typing (v1.3)', () => {
  it('parseTyping: chỉ nhận { conversationId: uuid, isTyping: boolean }', () => {
    expect(parseTyping({ conversationId: CID, isTyping: true })).toEqual({
      conversationId: CID,
      isTyping: true,
    });
    expect(parseTyping({ conversationId: 'khong-phai-uuid', isTyping: true })).toBeNull();
    expect(parseTyping({ conversationId: CID, isTyping: 'true' })).toBeNull();
    expect(parseTyping(null)).toBeNull();
    expect(parseTyping('chuoi')).toBeNull();
  });

  it('allowTyping: true tối đa 1 lần mỗi giây mỗi hội thoại; false luôn qua', () => {
    const last = new Map<string, number>();
    expect(allowTyping(last, CID, true, 1000)).toBe(true);
    expect(allowTyping(last, CID, true, 1000 + TYPING_MIN_INTERVAL_MS - 1)).toBe(false);
    expect(allowTyping(last, CID, false, 1001)).toBe(true);
    expect(allowTyping(last, 'khac', true, 1001)).toBe(true); // hội thoại khác tính riêng
    expect(allowTyping(last, CID, true, 1000 + TYPING_MIN_INTERVAL_MS)).toBe(true);
  });
});

describe('typing (v1.5, B2)', () => {
  it('parseTyping: conversationId viết hoa -> chữ thường (một hội thoại một khóa nhớ)', () => {
    expect(parseTyping({ conversationId: CID.toUpperCase(), isTyping: true })).toEqual({
      conversationId: CID,
      isTyping: true,
    });
  });

  it('allowLookup: tối đa 5 lần tra DB trong 1 giây mỗi socket; qua giây sau lại được', () => {
    const recent: number[] = [];
    for (let i = 0; i < TYPING_LOOKUPS_PER_SECOND; i++) {
      expect(allowLookup(recent, 1000 + i)).toBe(true);
    }
    expect(allowLookup(recent, 1500)).toBe(false);
    expect(allowLookup(recent, 1999)).toBe(false);
    expect(allowLookup(recent, 2000)).toBe(true); // lần đầu (1000) đã ra khỏi cửa sổ 1 giây
    expect(recent.length).toBeLessThanOrEqual(TYPING_LOOKUPS_PER_SECOND);
  });

  it('rememberReadable: nhớ tối đa 100 hội thoại, đầy thì bỏ cái cũ nhất và trả id bị bỏ', () => {
    const cache = new Map<string, string[]>();
    for (let i = 0; i < TYPING_READABLE_CACHE_MAX; i++) {
      expect(rememberReadable(cache, `c-${i}`, [`user:${i}`])).toBeUndefined();
    }
    expect(rememberReadable(cache, 'c-0', ['khac'])).toBeUndefined(); // đã nhớ: không đổi
    expect(cache.get('c-0')).toEqual(['user:0']);
    expect(rememberReadable(cache, 'moi', ['user:moi'])).toBe('c-0');
    expect(cache.size).toBe(TYPING_READABLE_CACHE_MAX);
    expect(cache.has('c-0')).toBe(false);
    expect(cache.has('moi')).toBe(true);
  });
});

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
