/**
 * Tiền cọc tự tính của tin cho thuê (`RE.LISTING/API_Spec.md §1.1` "Tiền cọc tự tính", v2.2, BR-04, C33).
 * Hàm thuần, một nguồn cho DTO tạo tin, `ListingCommandService` (tạo, sửa giá) và seed.
 * CHECK `CK_listings_rent_min_price` của migration `1733600000000` ghi cùng giá trị tối thiểu.
 */

/** Giá thuê tối thiểu của tin `RENT` (VND). Tin `SALE` không áp. */
export const MIN_RENT_PRICE_VND = 500_000;

/** Thông báo lỗi trường `priceVnd`, cùng chuỗi ở route 1 (DTO) và route 2 (service). */
export const MIN_RENT_PRICE_MESSAGE = 'Giá thuê tối thiểu 500.000 đ';

/**
 * Tiền cọc = 10% giá thuê tháng, làm tròn tới 1.000 đ (`.5` làm tròn lên):
 * `round(priceVnd / 10 000) × 1 000`. Chia rồi `Math.round`, không nhân `0,1`: phần lẻ đúng `.5`
 * (dư 5 000) biểu diễn chính xác nên làm tròn đúng, khớp `ROUND(numeric)` của Postgres ở migration.
 */
export function depositOf(priceVnd: number): number {
  return Math.round(priceVnd / 10_000) * 1_000;
}
