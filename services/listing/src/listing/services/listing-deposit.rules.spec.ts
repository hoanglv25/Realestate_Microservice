import { depositOf, MIN_RENT_PRICE_MESSAGE, MIN_RENT_PRICE_VND } from './listing-deposit.rules';

describe('listing-deposit.rules (RE.LISTING/API_Spec.md §1.1 "Tiền cọc tự tính", v2.2, BR-04)', () => {
  it('giá thuê tối thiểu của tin RENT là 500.000 đ, thông báo dùng chung cho DTO và service', () => {
    expect(MIN_RENT_PRICE_VND).toBe(500_000);
    expect(MIN_RENT_PRICE_MESSAGE).toBe('Giá thuê tối thiểu 500.000 đ');
  });

  describe('depositOf = round(priceVnd / 10 000) × 1 000 (test 40)', () => {
    it.each([
      [500_000, 50_000], // giá tối thiểu → cọc tối thiểu
      [2_344_999, 234_000], // dư 4 999 → làm tròn xuống
      [2_345_000, 235_000], // dư đúng 5 000 (.5) → làm tròn lên
      [3_500_000, 350_000],
      [2_200_000, 220_000], // giá thấp nhất của seed
    ])('giá %d → cọc %d', (price, deposit) => {
      expect(depositOf(price)).toBe(deposit);
    });

    it('giá lớn nhất (MAX_SAFE_INTEGER) vẫn ra số nguyên an toàn, chia hết cho 1 000', () => {
      const deposit = depositOf(Number.MAX_SAFE_INTEGER);
      expect(Number.isSafeInteger(deposit)).toBe(true);
      expect(deposit % 1_000).toBe(0);
      expect(deposit).toBe(900_719_925_474_000);
    });
  });
});
