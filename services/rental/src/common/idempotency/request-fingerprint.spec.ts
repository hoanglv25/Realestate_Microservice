import { fingerprintBody, fingerprintRequest } from './request-fingerprint';

describe('fingerprintBody', () => {
  it('cùng nội dung nhưng khác thứ tự khóa (kể cả lồng nhau) -> cùng vân tay', () => {
    expect(fingerprintBody({ a: 1, b: { x: 1, y: [1, { p: 1, q: 2 }] } })).toBe(
      fingerprintBody({ b: { y: [1, { q: 2, p: 1 }], x: 1 }, a: 1 }),
    );
  });

  it('khác nội dung -> khác vân tay; thứ tự phần tử mảng có ý nghĩa', () => {
    expect(fingerprintBody({ amountVnd: 100 })).not.toBe(fingerprintBody({ amountVnd: 101 }));
    expect(fingerprintBody([1, 2])).not.toBe(fingerprintBody([2, 1]));
  });

  it('body rỗng/undefined/null coi như nhau', () => {
    expect(fingerprintBody(undefined)).toBe(fingerprintBody(null));
  });
});

describe('fingerprintRequest (RE.SERVICE_TEMPLATE v2.4, C29)', () => {
  it('cùng mẫu route nhưng khác tài nguyên (:id) → vân tay khác, kể cả body rỗng', () => {
    expect(fingerprintRequest('/deposits/a1/refund-request', {})).not.toBe(
      fingerprintRequest('/deposits/b2/refund-request', {}),
    );
    expect(fingerprintRequest('/deposits/a1/refund-request', undefined)).not.toBe(
      fingerprintRequest('/deposits/b2/refund-request', undefined),
    );
  });

  it('cùng đường dẫn, body cùng nội dung khác thứ tự khóa → cùng vân tay', () => {
    expect(fingerprintRequest('/x/1', { a: 1, b: { c: 2, d: 3 } })).toBe(
      fingerprintRequest('/x/1', { b: { d: 3, c: 2 }, a: 1 }),
    );
  });

  it('cùng đường dẫn, body khác → vân tay khác', () => {
    expect(fingerprintRequest('/x/1', { a: 1 })).not.toBe(fingerprintRequest('/x/1', { a: 2 }));
  });

  it('không trùng với vân tay chỉ của body (đổi cách tính có chủ đích)', () => {
    expect(fingerprintRequest('/x/1', { a: 1 })).not.toBe(fingerprintBody({ a: 1 }));
    expect(fingerprintRequest('/x/1', { a: 1 })).toMatch(/^[0-9a-f]{64}$/);
  });
});
