import { createHash } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import type { StorageService } from '../../storage/storage.service';
import { maintenanceEvidenceInvalid } from '../errors/rental.errors';

/**
 * Bucket lưu ảnh bằng chứng báo cáo bảo trì. Dùng chung bucket chứng từ `payment-proofs` (khóa R2 hiện có quyền
 * Read & Write trên bucket này), tách bằng tiền tố `maintenance-evidence/`. [cần xác nhận] bucket riêng khi go-live.
 */
export const MAINTENANCE_EVIDENCE_BUCKET = 'payment-proofs';
export const MAX_EVIDENCE_FILES = 5;

/** Phần của tệp multipart (multer, lưu trong bộ nhớ) mà service cần. */
export interface EvidenceFile {
  buffer: Buffer;
  mimetype: string;
  size: number;
}

/** Loại ảnh nhận được, đuôi lưu S3 và byte đầu tệp phải có (chặn đổi đuôi). */
const TYPES: Record<string, { ext: string; magic: number[] }> = {
  'image/jpeg': { ext: 'jpg', magic: [0xff, 0xd8, 0xff] },
  'image/png': { ext: 'png', magic: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  // RIFF....WEBP: chỉ kiểm 4 byte đầu "RIFF"
  'image/webp': { ext: 'webp', magic: [0x52, 0x49, 0x46, 0x46] },
};

/**
 * Kiểm và lưu ảnh bằng chứng (mẫu `ReceiptService` của payment): số ảnh → cỡ → loại khai báo → byte đầu → S3.
 * Lưu S3 TRƯỚC transaction ghi báo cáo: DB lỗi thì tệp mồ côi (chấp nhận được); key theo `sha256` nên gửi lại
 * cùng ảnh ghi đè đúng chỗ. S3 là tùy chọn của template: chưa cấu hình thì `503`, không nhận báo cáo thiếu ảnh.
 * Không phải provider Nest trực tiếp: dựng bằng factory trong `RentalModule` (cần `MAINTENANCE_EVIDENCE_MAX_BYTES`).
 */
export class MaintenanceEvidenceService {
  private readonly logger = new Logger(MaintenanceEvidenceService.name);

  constructor(
    private readonly storage: Pick<StorageService, 'putObject' | 'presignGet'> | undefined,
    private readonly maxBytes: number,
  ) {}

  async store(requestId: string, files: EvidenceFile[]): Promise<string[]> {
    if (files.length === 0) throw maintenanceEvidenceInvalid('MISSING');
    if (files.length > MAX_EVIDENCE_FILES) throw maintenanceEvidenceInvalid('TOO_MANY');
    const checked = files.map((f) => {
      if (f.size === 0 || f.buffer.length === 0) throw maintenanceEvidenceInvalid('MISSING');
      if (f.size > this.maxBytes || f.buffer.length > this.maxBytes)
        throw maintenanceEvidenceInvalid('TOO_LARGE');
      const type = TYPES[f.mimetype];
      if (!type) throw maintenanceEvidenceInvalid('UNSUPPORTED_TYPE');
      const head = f.buffer.subarray(0, type.magic.length);
      if (head.length < type.magic.length || type.magic.some((b, i) => head[i] !== b)) {
        throw maintenanceEvidenceInvalid('CONTENT_MISMATCH');
      }
      const sha256 = createHash('sha256').update(f.buffer).digest('hex');
      return { file: f, key: `maintenance-evidence/${requestId}/${sha256}.${type.ext}` };
    });

    const storage = this.storage;
    if (!storage) throw this.unavailable();
    try {
      await Promise.all(
        checked.map(({ file, key }) =>
          storage.putObject(MAINTENANCE_EVIDENCE_BUCKET, key, file.buffer, file.mimetype),
        ),
      );
    } catch (err) {
      this.logger.warn(
        `Lưu ảnh bằng chứng lên S3 thất bại (${err instanceof Error ? err.name : 'unknown'})`,
      );
      throw this.unavailable();
    }
    return checked.map((c) => c.key);
  }

  /** URL xem tạm (presigned GET, hạn `S3_PRESIGN_TTL_SECONDS`). Ký URL không gọi mạng. */
  async urls(keys: string[]): Promise<string[]> {
    const storage = this.storage;
    if (!storage || keys.length === 0) return [];
    return Promise.all(keys.map((k) => storage.presignGet(MAINTENANCE_EVIDENCE_BUCKET, k)));
  }

  private unavailable(): AppException {
    return new AppException(
      ErrorCode.DEPENDENCY_UNAVAILABLE,
      'Không lưu được ảnh bằng chứng, vui lòng thử lại sau',
      503,
    );
  }
}
