import { createHash } from 'node:crypto';
import { parseInternalCallerTokens } from './internal-auth.config';

const A = 'a'.repeat(32);
const B = 'B_b-'.repeat(11);
const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest();

describe('parseInternalCallerTokens (INTERNAL_CALLER_TOKENS, ADR-0017)', () => {
  it.each([undefined, '', '   '])('trống (%p) -> null (route nội bộ trả 503)', (raw) => {
    expect(parseInternalCallerTokens(raw)).toBeNull();
  });

  it('một bên gọi -> tên và sha256 của token, không giữ token gốc', () => {
    const config = parseInternalCallerTokens(`rental:${A}`);
    expect(config).toEqual({ callers: [{ name: 'rental', digest: sha(A) }] });
    expect(JSON.stringify(config)).not.toContain(A);
  });

  it('nhiều bên gọi, bỏ khoảng trắng quanh dấu phẩy và hai chấm', () => {
    const config = parseInternalCallerTokens(` rental : ${A} , payment:${B} `);
    expect(config?.callers.map((c) => c.name)).toEqual(['rental', 'payment']);
    expect(config?.callers[1].digest).toEqual(sha(B));
  });

  it.each([
    ['thiếu dấu hai chấm', A],
    ['tên rỗng', `:${A}`],
    ['tên chữ hoa', `Rental:${A}`],
    ['tên có dấu cách', `ren tal:${A}`],
  ])('tên sai (%s) -> lỗi nêu mục, không chứa token', (_label, raw) => {
    expect(() => parseInternalCallerTokens(raw)).toThrow(/INTERNAL_CALLER_TOKENS mục 1/);
    try {
      parseInternalCallerTokens(raw);
    } catch (e) {
      expect((e as Error).message).not.toContain(A);
    }
  });

  it.each([
    ['ngắn hơn 32 ký tự', 'rental:' + 'a'.repeat(31)],
    ['ký tự lạ', 'rental:' + 'a'.repeat(31) + '!'],
    ['rỗng', 'rental:'],
  ])('token sai (%s) -> lỗi nêu tên bên gọi, không chứa token', (_label, raw) => {
    let message = '';
    try {
      parseInternalCallerTokens(raw);
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toMatch(/INTERNAL_CALLER_TOKENS mục 1 \(rental\): token/);
    expect(message).not.toContain('a'.repeat(31));
  });

  it('trùng tên -> lỗi', () => {
    expect(() => parseInternalCallerTokens(`rental:${A},rental:${B}`)).toThrow(
      /mục 2.*trùng tên bên gọi rental/,
    );
  });

  it('trùng token giữa hai bên gọi -> lỗi (không phân biệt được bên gọi), không chứa token', () => {
    let message = '';
    try {
      parseInternalCallerTokens(`rental:${A},payment:${A}`);
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toMatch(/mục 2 \(payment\): trùng token/);
    expect(message).not.toContain(A);
  });
});
