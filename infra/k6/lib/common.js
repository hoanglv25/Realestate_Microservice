// Thư viện dùng chung cho kịch bản k6 (T6.1). Chạy TRONG container grafana/k6 trên network `realestate-net`,
// nên gọi service bằng tên container: gateway `http://api-gateway:8080`, rental `http://rental:3003`.
// Không import gì từ internet (jslib): kết quả không phụ thuộc mạng ngoài lúc đo.
import http from 'k6/http';
import { fail } from 'k6';

export const BASE_URL = (__ENV.BASE_URL || 'http://api-gateway:8080').replace(/\/$/, '');
export const RENTAL_URL = (__ENV.RENTAL_URL || 'http://rental:3003').replace(/\/$/, '');

/** Đọc biến môi trường bắt buộc; thiếu thì dừng ngay với thông điệp rõ (không in giá trị). */
export function requireEnv(name) {
  const value = __ENV[name];
  if (!value) fail(`Thiếu biến môi trường ${name}`);
  return value;
}

/** Email người thuê tải do `seed:users` tạo với SEED_LOAD_TENANTS (C41): k6-tenant-001…n@seed.realestate.local. */
export function tenantEmails(n) {
  return Array.from(
    { length: n },
    (_, i) => `k6-tenant-${String(i + 1).padStart(3, '0')}@seed.realestate.local`,
  );
}

/**
 * Đăng nhập lần lượt (trong setup, không tính vào số đo) và trả access token theo đúng thứ tự email.
 * Route đăng nhập là công khai nên gateway đếm rate limit theo IP (RATE_LIMIT_IP, mặc định 100/60 s).
 */
export function loginMany(emails, password) {
  return emails.map((email) => {
    const res = http.post(`${BASE_URL}/api/v1/auth/login`, JSON.stringify({ email, password }), {
      headers: { 'Content-Type': 'application/json' },
      tags: { name: 'setup-login' },
    });
    if (res.status !== 200) {
      fail(
        `Đăng nhập ${email} thất bại: HTTP ${res.status} ${safeJson(res, 'error.code') || ''}. ` +
          'Đã chạy seed:users với SEED_LOAD_TENANTS đủ lớn chưa? (infra/k6/README.md)',
      );
    }
    return res.json('data.accessToken');
  });
}

/** Tin để đặt cọc: LISTING_ID nếu có, không thì tin RENT còn AVAILABLE đầu tiên từ tìm kiếm công khai. */
export function pickListing() {
  if (__ENV.LISTING_ID) return __ENV.LISTING_ID;
  const res = http.get(`${BASE_URL}/api/v1/listings?listingType=RENT&available=true&pageSize=50`, {
    tags: { name: 'setup-listings' },
  });
  if (res.status !== 200) fail(`Tìm tin thất bại: HTTP ${res.status}`);
  const items = res.json('data') || [];
  if (items.length === 0)
    fail('Không còn tin RENT nào AVAILABLE (chạy seed:listings hoặc reset dữ liệu)');
  return items[0].id;
}

/** UUID v4 cho Idempotency-Key: chỉ cần khác nhau giữa các request, không cần ngẫu nhiên mật mã. */
export function uuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/** Đọc một trường JSON của response mà không ném khi body không phải JSON (ví dụ 502 từ proxy). */
export function safeJson(res, path) {
  try {
    return res.json(path);
  } catch {
    return undefined;
  }
}
