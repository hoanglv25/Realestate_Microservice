import type {
  Amenity,
  ApprovalStatus,
  ListingStatus,
  PropertyType,
} from '../entities/listing.enums';

/**
 * Tin đăng seed cho môi trường dev (T2.4): 30 tin có tọa độ thật ở Hà Nội, id cố định để Postman và k6 dùng.
 *
 * Bảng id này lặp ở `guides/RE_Docker_Local_Guide.md §5`. Ba id chủ trọ là của người dùng seed trong
 * `services/identity/src/identity/seed/seed-users.data.ts`: listing không được import code của identity
 * (ranh giới service), nên sửa id ở đây thì sửa cả hai nơi. Không có khóa ngoại sang `identity_db` (ADR-0005).
 *
 * Khoảng cách tính từ điểm tìm (lat 21.00, lng 105.84), là điểm trong DoD T2.4 (`ST_MakePoint(105.84, 21.00)`):
 *  - 15 tin trong 2 km: 11 `AVAILABLE`+`APPROVED`, 1 `RENTED`, 2 `PENDING_REVIEW`, 1 `HIDDEN`.
 *  - 3 tin trong 2,1–3 km, cả ba `AVAILABLE`+`APPROVED`.
 *  - 12 tin xa hơn 3 km: 10 `AVAILABLE`+`APPROVED`, 1 `PENDING_REVIEW`, 1 `REJECTED`.
 * Không có `HELD`, `DEPOSITED`: hai trạng thái đó cần `held_by_deposit_id` của một đơn có thật (rental).
 * Không tin nào nằm sát ranh 2 km hoặc 3 km (±50 m), để kết quả không phụ thuộc cách tính khoảng cách.
 * Không có ảnh (`listing_images` cần đối tượng thật trên S3): tải ảnh qua API khi demo.
 */
export const SEED_OWNER_IDS = [
  'a0000000-0000-4000-8000-000000000001',
  'a0000000-0000-4000-8000-000000000002',
  'a0000000-0000-4000-8000-000000000003',
] as const;

export interface SeedListing {
  id: string;
  ownerId: string;
  title: string;
  description: string;
  propertyType: PropertyType;
  /** Giá thuê tháng, ≥ `MIN_RENT_PRICE_VND`. Tiền cọc không khai: seed ghi `depositOf(priceVnd)` (v2.2). */
  priceVnd: number;
  areaM2: number;
  address: string;
  district: string;
  city: string;
  lat: number;
  lng: number;
  amenities: Amenity[];
  status: ListingStatus;
  approvalStatus: ApprovalStatus;
  /** Chỉ có khi `approvalStatus = REJECTED`. */
  rejectReason?: string;
}

type Spec = Omit<SeedListing, 'id' | 'ownerId' | 'city' | 'status' | 'approvalStatus'> &
  Partial<Pick<SeedListing, 'status' | 'approvalStatus'>>;

/** `n` từ 1 đến 30: id `c0000000-0000-4000-8000-0000000000NN`; chủ trọ xoay vòng 1, 2, 3. */
function listing(n: number, spec: Spec): SeedListing {
  return {
    ...spec,
    id: `c0000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`,
    ownerId: SEED_OWNER_IDS[(n - 1) % SEED_OWNER_IDS.length],
    city: 'Hà Nội',
    status: spec.status ?? 'AVAILABLE',
    approvalStatus: spec.approvalStatus ?? 'APPROVED',
  };
}

export const SEED_LISTINGS: readonly SeedListing[] = [
  // ---- Trong 2 km quanh (21.00, 105.84) ----
  listing(1, {
    title: 'Phòng trọ gần bệnh viện Bạch Mai, có gác xép',
    description:
      'Phòng 22 m² có gác xép, cửa sổ thoáng, cách cổng bệnh viện Bạch Mai khoảng 100 m. Điện nước giá nhà nước.',
    propertyType: 'ROOM',
    priceVnd: 3200000,
    areaM2: 22,
    address: 'Ngõ 102 Bạch Mai',
    district: 'Hai Bà Trưng',
    lat: 21.002,
    lng: 105.841,
    amenities: ['WIFI', 'WATER_HEATER', 'PRIVATE_BATHROOM'],
  }),
  listing(2, {
    title: 'Phòng khép kín gần ngã tư Vọng',
    description:
      'Phòng khép kín 25 m², có điều hòa và nóng lạnh, đi bộ ra ngã tư Vọng 3 phút. Để xe miễn phí.',
    propertyType: 'ROOM',
    priceVnd: 3800000,
    areaM2: 25,
    address: 'Ngõ 21 Đại La',
    district: 'Hai Bà Trưng',
    lat: 20.9966,
    lng: 105.8413,
    amenities: ['AIR_CONDITIONER', 'WATER_HEATER', 'PRIVATE_BATHROOM', 'PARKING', 'WIFI'],
  }),
  listing(3, {
    title: 'Phòng trọ phố Trường Chinh (đang tạm ẩn)',
    description: 'Phòng 18 m² mặt ngõ phố Trường Chinh. Chủ trọ tạm ẩn tin để sửa sang.',
    propertyType: 'ROOM',
    priceVnd: 2800000,
    areaM2: 18,
    address: 'Ngõ 56 Trường Chinh',
    district: 'Đống Đa',
    lat: 21.0,
    lng: 105.835,
    amenities: ['WIFI'],
    status: 'HIDDEN',
  }),
  listing(4, {
    title: 'Phòng gần ĐH Bách Khoa, cho sinh viên',
    description:
      'Phòng 20 m² cách cổng Parabol ĐH Bách Khoa 400 m. Ưu tiên sinh viên, ở tối đa 3 người.',
    propertyType: 'ROOM',
    priceVnd: 3500000,
    areaM2: 20,
    address: 'Ngõ 35 Đại Cồ Việt',
    district: 'Hai Bà Trưng',
    lat: 21.0054,
    lng: 105.8431,
    amenities: ['WIFI', 'AIR_CONDITIONER', 'PARKING'],
  }),
  listing(5, {
    title: 'Phòng trọ gần ĐH Kinh tế Quốc dân',
    description: 'Phòng 24 m² sạch sẽ, an ninh tốt, cách ĐH Kinh tế Quốc dân 300 m.',
    propertyType: 'ROOM',
    priceVnd: 3000000,
    areaM2: 24,
    address: 'Ngõ 165 Chùa Bộc',
    district: 'Hai Bà Trưng',
    lat: 21.0001,
    lng: 105.8469,
    amenities: ['WIFI', 'WATER_HEATER'],
  }),
  listing(6, {
    title: 'Phòng mới xây ngõ Phương Mai (chờ duyệt)',
    description: 'Phòng 26 m² mới xây, nội thất cơ bản, gần ngã tư Phương Mai.',
    propertyType: 'ROOM',
    priceVnd: 4200000,
    areaM2: 26,
    address: 'Ngõ 8 Phương Mai',
    district: 'Đống Đa',
    lat: 21.006,
    lng: 105.837,
    amenities: ['AIR_CONDITIONER', 'WATER_HEATER', 'FURNISHED'],
    approvalStatus: 'PENDING_REVIEW',
  }),
  listing(7, {
    title: 'Căn hộ mini phố Đại La, 1 phòng ngủ',
    description: 'Căn hộ mini 35 m², 1 phòng ngủ, bếp riêng, ban công. Có thang máy.',
    propertyType: 'APARTMENT',
    priceVnd: 6500000,
    areaM2: 35,
    address: 'Số 281 Đại La',
    district: 'Hai Bà Trưng',
    lat: 20.993,
    lng: 105.842,
    amenities: ['AIR_CONDITIONER', 'WATER_HEATER', 'FRIDGE', 'BALCONY', 'ELEVATOR', 'WIFI'],
  }),
  listing(8, {
    title: 'Phòng phố Lê Thanh Nghị (chờ duyệt)',
    description: 'Phòng 23 m² gần ĐH Bách Khoa và ĐH Xây dựng, có chỗ để xe máy.',
    propertyType: 'ROOM',
    priceVnd: 3300000,
    areaM2: 23,
    address: 'Ngõ 12 Lê Thanh Nghị',
    district: 'Hai Bà Trưng',
    lat: 21.0,
    lng: 105.848,
    amenities: ['WIFI', 'PARKING'],
    approvalStatus: 'PENDING_REVIEW',
  }),
  listing(9, {
    title: 'Căn hộ 2 phòng ngủ khu Kim Liên',
    description: 'Căn hộ chung cư 60 m², 2 phòng ngủ, đầy đủ đồ cơ bản. Gần công viên Kim Liên.',
    propertyType: 'APARTMENT',
    priceVnd: 9500000,
    areaM2: 60,
    address: 'Tòa N5 ngõ 4C Đặng Văn Ngữ',
    district: 'Đống Đa',
    lat: 21.007,
    lng: 105.835,
    amenities: [
      'AIR_CONDITIONER',
      'WATER_HEATER',
      'WASHING_MACHINE',
      'FRIDGE',
      'ELEVATOR',
      'PARKING',
    ],
  }),
  listing(10, {
    title: 'Phòng trọ phố Trương Định',
    description: 'Phòng 21 m², giờ giấc tự do, khóa vân tay. Gần chợ và trạm xe buýt.',
    propertyType: 'ROOM',
    priceVnd: 3100000,
    areaM2: 21,
    address: 'Ngõ 259 Trương Định',
    district: 'Hoàng Mai',
    lat: 20.9932,
    lng: 105.8467,
    amenities: ['WIFI', 'WATER_HEATER', 'PRIVATE_BATHROOM'],
  }),
  listing(11, {
    title: 'Căn hộ studio mặt đường Giải Phóng',
    description:
      'Studio 30 m² có đủ nội thất, ban công nhìn ra đường Giải Phóng, gần bến xe Giáp Bát.',
    propertyType: 'APARTMENT',
    priceVnd: 7800000,
    areaM2: 30,
    address: 'Số 892 Giải Phóng',
    district: 'Hoàng Mai',
    lat: 20.989,
    lng: 105.841,
    amenities: ['AIR_CONDITIONER', 'WATER_HEATER', 'FRIDGE', 'FURNISHED', 'BALCONY', 'WIFI'],
  }),
  listing(12, {
    title: 'Nhà nguyên căn 3 tầng gần công viên Thống Nhất',
    description:
      'Nhà nguyên căn 3 tầng, mỗi tầng 40 m², 4 phòng ngủ. Phù hợp ở nhóm hoặc làm văn phòng nhỏ.',
    propertyType: 'HOUSE',
    priceVnd: 18000000,
    areaM2: 120,
    address: 'Ngõ 58 Nguyễn Công Trứ',
    district: 'Hai Bà Trưng',
    lat: 21.0125,
    lng: 105.8446,
    amenities: ['AIR_CONDITIONER', 'WATER_HEATER', 'WASHING_MACHINE', 'PARKING', 'PET_ALLOWED'],
  }),
  listing(13, {
    title: 'Căn hộ 2 phòng ngủ khu Nguyễn An Ninh (đã cho thuê)',
    description: 'Căn hộ 55 m², 2 phòng ngủ, đã có người thuê.',
    propertyType: 'APARTMENT',
    priceVnd: 8500000,
    areaM2: 55,
    address: 'Số 12 Nguyễn An Ninh',
    district: 'Hoàng Mai',
    lat: 20.989,
    lng: 105.848,
    amenities: ['AIR_CONDITIONER', 'WATER_HEATER', 'ELEVATOR', 'BALCONY'],
    status: 'RENTED',
  }),
  listing(14, {
    title: 'Nhà ngõ Đê La Thành, 2 tầng',
    description: 'Nhà 2 tầng 70 m², 3 phòng ngủ, sân để xe. Gần hồ Đống Đa.',
    propertyType: 'HOUSE',
    priceVnd: 12000000,
    areaM2: 70,
    address: 'Ngõ 90 Đê La Thành',
    district: 'Đống Đa',
    lat: 21.012,
    lng: 105.83,
    amenities: ['AIR_CONDITIONER', 'WATER_HEATER', 'WASHING_MACHINE', 'PARKING', 'PET_ALLOWED'],
  }),
  listing(15, {
    title: 'Phòng trọ phố Minh Khai',
    description: 'Phòng 19 m² trong nhà 5 tầng có thang máy, khóa cổng vân tay. Gần chợ Mai Động.',
    propertyType: 'ROOM',
    priceVnd: 2900000,
    areaM2: 19,
    address: 'Ngõ 252 Minh Khai',
    district: 'Hai Bà Trưng',
    lat: 20.9995,
    lng: 105.8586,
    amenities: ['WIFI', 'ELEVATOR', 'WATER_HEATER'],
  }),

  // ---- 2,1–3 km ----
  listing(16, {
    title: 'Căn hộ mini phố Huế',
    description: 'Căn hộ mini 32 m², gần ngã tư Phố Huế – Đại Cồ Việt, nội thất đầy đủ.',
    propertyType: 'APARTMENT',
    priceVnd: 6800000,
    areaM2: 32,
    address: 'Ngõ Hàng Chuối, Phố Huế',
    district: 'Hai Bà Trưng',
    lat: 21.0166,
    lng: 105.8499,
    amenities: ['AIR_CONDITIONER', 'WATER_HEATER', 'FURNISHED', 'WIFI'],
  }),
  listing(17, {
    title: 'Phòng trọ gần ngã tư Sở',
    description: 'Phòng 20 m² thoáng, cạnh trạm xe buýt, đi ra đường Trường Chinh 5 phút.',
    propertyType: 'ROOM',
    priceVnd: 2700000,
    areaM2: 20,
    address: 'Ngõ 12 Đường Láng',
    district: 'Đống Đa',
    lat: 21.0023,
    lng: 105.8197,
    amenities: ['WIFI', 'PARKING'],
  }),
  listing(18, {
    title: 'Căn hộ chung cư Royal City, 2 phòng ngủ',
    description: 'Căn hộ 72 m², 2 phòng ngủ, tầng cao, view thoáng. Có hầm gửi xe và hồ bơi.',
    propertyType: 'APARTMENT',
    priceVnd: 15000000,
    areaM2: 72,
    address: 'Tòa R4, 72A Nguyễn Trãi',
    district: 'Thanh Xuân',
    lat: 21.002,
    lng: 105.816,
    amenities: [
      'AIR_CONDITIONER',
      'WATER_HEATER',
      'FRIDGE',
      'WASHING_MACHINE',
      'FURNISHED',
      'ELEVATOR',
      'BALCONY',
      'PARKING',
    ],
  }),

  // ---- Xa hơn 3 km ----
  listing(19, {
    title: 'Phòng trọ khu Vĩnh Tuy',
    description: 'Phòng 20 m² gần cầu Vĩnh Tuy, đi vào trung tâm 15 phút.',
    propertyType: 'ROOM',
    priceVnd: 2600000,
    areaM2: 20,
    address: 'Ngõ 77 Vĩnh Tuy',
    district: 'Hai Bà Trưng',
    lat: 20.998,
    lng: 105.87,
    amenities: ['WIFI', 'WATER_HEATER'],
  }),
  listing(20, {
    title: 'Căn hộ chung cư Pháp Vân – Tứ Hiệp',
    description: 'Căn hộ 52 m², 2 phòng ngủ, gần cao tốc Pháp Vân – Cầu Giẽ.',
    propertyType: 'APARTMENT',
    priceVnd: 6000000,
    areaM2: 52,
    address: 'Khu đô thị Pháp Vân – Tứ Hiệp',
    district: 'Hoàng Mai',
    lat: 20.97,
    lng: 105.84,
    amenities: ['AIR_CONDITIONER', 'WATER_HEATER', 'ELEVATOR', 'PARKING'],
  }),
  listing(21, {
    title: 'Phòng trọ phố Khương Đình (chờ duyệt)',
    description: 'Phòng 18 m² mới sơn sửa, gần chợ Khương Đình.',
    propertyType: 'ROOM',
    priceVnd: 2500000,
    areaM2: 18,
    address: 'Ngõ 56 Khương Đình',
    district: 'Thanh Xuân',
    lat: 20.984,
    lng: 105.811,
    amenities: ['WIFI'],
    approvalStatus: 'PENDING_REVIEW',
  }),
  listing(22, {
    title: 'Căn hộ cho thuê gần hồ Hoàn Kiếm',
    description: 'Căn hộ 40 m² trong khu phố cổ, đi bộ ra hồ Hoàn Kiếm 5 phút. Cải tạo mới.',
    propertyType: 'APARTMENT',
    priceVnd: 11000000,
    areaM2: 40,
    address: 'Phố Hàng Bài',
    district: 'Hoàn Kiếm',
    lat: 21.0285,
    lng: 105.8542,
    amenities: ['AIR_CONDITIONER', 'WATER_HEATER', 'FURNISHED', 'WIFI'],
  }),
  listing(23, {
    title: 'Phòng trọ khu Hoàng Mai',
    description: 'Phòng 22 m² gần chợ Đền Lừ, giá mềm, ở lâu dài được giảm giá.',
    propertyType: 'ROOM',
    priceVnd: 2400000,
    areaM2: 22,
    address: 'Ngõ 24 Đền Lừ',
    district: 'Hoàng Mai',
    lat: 20.974,
    lng: 105.86,
    amenities: ['WIFI', 'PARKING'],
  }),
  listing(24, {
    title: 'Căn hộ 3 phòng ngủ Nhân Chính',
    description: 'Căn hộ 95 m² khu Nhân Chính, 3 phòng ngủ, đầy đủ nội thất, gần Big C Thăng Long.',
    propertyType: 'APARTMENT',
    priceVnd: 14000000,
    areaM2: 95,
    address: 'Tòa N, khu Nhân Chính, Lê Văn Lương',
    district: 'Thanh Xuân',
    lat: 21.0,
    lng: 105.801,
    amenities: [
      'AIR_CONDITIONER',
      'WATER_HEATER',
      'FRIDGE',
      'WASHING_MACHINE',
      'FURNISHED',
      'ELEVATOR',
      'PARKING',
    ],
  }),
  listing(25, {
    title: 'Phòng khép kín gần ĐH Quốc gia Hà Nội, Cầu Giấy',
    description: 'Phòng 28 m² khép kín, điều hòa, nóng lạnh, cách ĐH Quốc gia 500 m.',
    propertyType: 'ROOM',
    priceVnd: 4500000,
    areaM2: 28,
    address: 'Ngõ 90 Nguyễn Phong Sắc',
    district: 'Cầu Giấy',
    lat: 21.0306,
    lng: 105.7973,
    amenities: ['AIR_CONDITIONER', 'WATER_HEATER', 'PRIVATE_BATHROOM', 'WIFI'],
  }),
  listing(26, {
    title: 'Căn hộ 1 phòng ngủ đường Phạm Hùng',
    description: 'Căn hộ 45 m² gần bến xe Mỹ Đình, đầy đủ đồ, có thang máy và hầm xe.',
    propertyType: 'APARTMENT',
    priceVnd: 8800000,
    areaM2: 45,
    address: 'Tòa A, Phạm Hùng',
    district: 'Nam Từ Liêm',
    lat: 21.017,
    lng: 105.78,
    amenities: ['AIR_CONDITIONER', 'WATER_HEATER', 'FRIDGE', 'FURNISHED', 'ELEVATOR', 'PARKING'],
  }),
  listing(27, {
    title: 'Nhà 4 tầng khu Long Biên',
    description: 'Nhà 4 tầng 150 m², 5 phòng ngủ, gara ô tô, gần cầu Chương Dương.',
    propertyType: 'HOUSE',
    priceVnd: 22000000,
    areaM2: 150,
    address: 'Ngõ 12 Ngọc Lâm',
    district: 'Long Biên',
    lat: 21.045,
    lng: 105.887,
    amenities: [
      'AIR_CONDITIONER',
      'WATER_HEATER',
      'WASHING_MACHINE',
      'FRIDGE',
      'PARKING',
      'PET_ALLOWED',
    ],
  }),
  listing(28, {
    title: 'Căn hộ view hồ Tây',
    description: 'Căn hộ 65 m² tầng 12, nhìn ra Hồ Tây, nội thất cao cấp. Phù hợp gia đình nhỏ.',
    propertyType: 'APARTMENT',
    priceVnd: 17000000,
    areaM2: 65,
    address: 'Đường Xuân Diệu',
    district: 'Tây Hồ',
    lat: 21.063,
    lng: 105.823,
    amenities: [
      'AIR_CONDITIONER',
      'WATER_HEATER',
      'FRIDGE',
      'WASHING_MACHINE',
      'FURNISHED',
      'ELEVATOR',
      'BALCONY',
    ],
  }),
  listing(29, {
    title: 'Phòng trọ khu Mỹ Đình (bị từ chối)',
    description: 'Phòng 15 m² gần sân vận động Mỹ Đình.',
    propertyType: 'ROOM',
    priceVnd: 2200000,
    areaM2: 15,
    address: 'Ngõ 20 Lương Thế Vinh',
    district: 'Nam Từ Liêm',
    lat: 21.0286,
    lng: 105.7646,
    amenities: [],
    approvalStatus: 'REJECTED',
    rejectReason: 'Thiếu ảnh thực tế và mô tả địa chỉ chưa rõ ràng. Vui lòng bổ sung rồi gửi lại.',
  }),
  listing(30, {
    title: 'Nhà liền kề khu đô thị Văn Quán, Hà Đông',
    description: 'Nhà liền kề 4 tầng 90 m², 4 phòng ngủ, gần trục đường Quang Trung.',
    propertyType: 'HOUSE',
    priceVnd: 16000000,
    areaM2: 90,
    address: 'Khu đô thị Văn Quán',
    district: 'Hà Đông',
    lat: 20.961,
    lng: 105.76,
    amenities: ['AIR_CONDITIONER', 'WATER_HEATER', 'WASHING_MACHINE', 'PARKING', 'PET_ALLOWED'],
  }),
];
