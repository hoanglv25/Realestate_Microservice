// E1 — N người thuê cùng đặt cọc MỘT tin (Báo cáo v2 §5.4.3, RE_Failure_Experiment_Guide.md §3).
// Kỳ vọng: đúng 1 `201`, còn lại `409` (LISTING_NOT_AVAILABLE hoặc RENTAL_DEPOSIT_IN_PROGRESS), 0 `5xx`;
// đúng 1 đơn hoạt động trên tin (ảnh chụp dữ liệu sau khi chạy).
//
// Biến: VUS (mặc định 50, ≤ số người thuê tải đã seed), TARGET=gateway|rental (gọi thẳng rental để so độ trễ),
// LISTING_ID (không có thì tự chọn), SEED_USER_PASSWORD (bắt buộc). Chạy qua `pnpm exp:run e1` (infra/k6/run.mjs).
import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';
import {
  BASE_URL,
  RENTAL_URL,
  loginMany,
  pickListing,
  requireEnv,
  safeJson,
  tenantEmails,
  uuid,
} from './lib/common.js';

const VUS = Number(__ENV.VUS || 50);
const TARGET = __ENV.TARGET || 'gateway';
const REQUEST_NAME = 'deposit'; // tag name của POST /api/v1/deposits (không dấu cách để dùng trong thresholds)

export const options = {
  scenarios: {
    // Mỗi người thuê đúng 1 request, cùng lúc ngay khi setup xong
    burst: { executor: 'per-vu-iterations', vus: VUS, iterations: 1, maxDuration: '60s' },
  },
  setupTimeout: '120s',
  summaryTrendStats: ['min', 'med', 'p(90)', 'p(95)', 'max', 'avg', 'count'],
  // Ngưỡng luôn đạt: chỉ để summary có số đo riêng của request đặt cọc (không lẫn đăng nhập trong setup)
  thresholds: { [`http_req_duration{name:${REQUEST_NAME}}`]: ['max>=0'] },
};

/** Số response theo status và mã lỗi (tag), run.mjs đếm lại từ file thô. */
const depositStatus = new Counter('deposit_status');

export function setup() {
  if (TARGET !== 'gateway' && TARGET !== 'rental')
    throw new Error(`TARGET không hợp lệ: ${TARGET}`);
  const tokens = loginMany(tenantEmails(VUS), requireEnv('SEED_USER_PASSWORD'));
  const listingId = pickListing();
  console.log(`E1: ${VUS} người thuê, tin ${listingId}, đích ${TARGET}`);
  return { tokens, listingId };
}

export default function (data) {
  const base = TARGET === 'rental' ? RENTAL_URL : BASE_URL;
  const res = http.post(`${base}/api/v1/deposits`, JSON.stringify({ listingId: data.listingId }), {
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${data.tokens[__VU - 1]}`,
      'Idempotency-Key': uuid(),
    },
    tags: { name: REQUEST_NAME },
  });
  const code = res.status >= 400 ? safeJson(res, 'error.code') || 'NO_CODE' : 'OK';
  depositStatus.add(1, { status: String(res.status), code });
  check(res, { 'có phản hồi': (r) => r.status !== 0 });
}
