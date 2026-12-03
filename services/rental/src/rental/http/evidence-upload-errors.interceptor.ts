import {
  BadRequestException,
  CallHandler,
  Injectable,
  NestInterceptor,
  PayloadTooLargeException,
} from '@nestjs/common';
import { catchError, Observable, throwError } from 'rxjs';
import { maintenanceEvidenceInvalid } from '../errors/rental.errors';

/**
 * Multer chặn ảnh vượt `MAINTENANCE_EVIDENCE_MAX_BYTES` (Nest đổi thành `413`) hoặc quá số tệp (`400` chung). Đổi về
 * `400 RENTAL_MAINTENANCE_EVIDENCE_INVALID` cho cùng mã lỗi với kiểm tra ở service (mẫu `ReceiptTooLargeInterceptor`
 * của payment). Đặt NGOÀI `FilesInterceptor`. Lỗi khác giữ nguyên.
 */
@Injectable()
export class EvidenceUploadErrorsInterceptor implements NestInterceptor {
  intercept(_context: unknown, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      catchError((err: unknown) => {
        if (err instanceof PayloadTooLargeException)
          return throwError(() => maintenanceEvidenceInvalid('TOO_LARGE'));
        if (
          err instanceof BadRequestException &&
          /too many files|unexpected field/i.test(err.message)
        ) {
          return throwError(() => maintenanceEvidenceInvalid('TOO_MANY'));
        }
        return throwError(() => err);
      }),
    );
  }
}
