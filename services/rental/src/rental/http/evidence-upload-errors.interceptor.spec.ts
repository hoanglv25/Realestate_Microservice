import { BadRequestException, NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import { lastValueFrom, throwError } from 'rxjs';
import { EvidenceUploadErrorsInterceptor } from './evidence-upload-errors.interceptor';

const run = (err: unknown) =>
  lastValueFrom(
    new EvidenceUploadErrorsInterceptor().intercept({}, { handle: () => throwError(() => err) }),
  ).catch((e: { details?: { reason?: string } }) => e);

describe('EvidenceUploadErrorsInterceptor', () => {
  it('413 của multer → 400 TOO_LARGE', async () => {
    expect(await run(new PayloadTooLargeException())).toMatchObject({
      details: { reason: 'TOO_LARGE' },
    });
  });
  it('quá số tệp → 400 TOO_MANY', async () => {
    expect(await run(new BadRequestException('Too many files'))).toMatchObject({
      details: { reason: 'TOO_MANY' },
    });
  });
  it('lỗi khác giữ nguyên', async () => {
    const e = new NotFoundException();
    expect(await run(e)).toBe(e);
  });
});
