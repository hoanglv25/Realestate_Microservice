import {
  MaintenanceEvidenceService,
  MAINTENANCE_EVIDENCE_BUCKET,
} from './maintenance-evidence.service';

const REQ = '66666666-6666-4666-8666-666666666666';
const jpg = (size = 4) => ({
  buffer: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(size - 3)]),
  mimetype: 'image/jpeg',
  size,
});
const png = () => ({
  buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]),
  mimetype: 'image/png',
  size: 9,
});

const setup = (withStorage = true) => {
  const storage = {
    putObject: jest.fn().mockResolvedValue(undefined),
    presignGet: jest.fn(async (_b: string, k: string) => `https://s3/${k}`),
  };
  const service = new MaintenanceEvidenceService(withStorage ? (storage as never) : undefined, 100);
  return { service, storage };
};

const reasonOf = (p: Promise<unknown>) =>
  p.then(
    () => 'OK',
    (e: { code?: string; details?: { reason?: string }; status?: number }) =>
      e.details?.reason ?? e.code,
  );

describe('MaintenanceEvidenceService', () => {
  it('lưu từng ảnh lên S3 với key do server đặt theo yêu cầu + sha256', async () => {
    const { service, storage } = setup();
    const keys = await service.store(REQ, [jpg(), png()]);

    expect(keys).toHaveLength(2);
    expect(keys[0]).toMatch(new RegExp(`^maintenance-evidence/${REQ}/[0-9a-f]{64}\\.jpg$`));
    expect(keys[1]).toMatch(/\.png$/);
    expect(storage.putObject).toHaveBeenCalledWith(
      MAINTENANCE_EVIDENCE_BUCKET,
      keys[0],
      expect.any(Buffer),
      'image/jpeg',
    );
  });

  it.each([
    ['không có ảnh', [], 'MISSING'],
    ['quá 5 ảnh', Array.from({ length: 6 }, () => jpg()), 'TOO_MANY'],
    ['ảnh quá cỡ', [jpg(200)], 'TOO_LARGE'],
    [
      'loại không nhận',
      [{ buffer: Buffer.from('%PDF-'), mimetype: 'application/pdf', size: 5 }],
      'UNSUPPORTED_TYPE',
    ],
    [
      'đổi đuôi (byte đầu không khớp)',
      [{ buffer: Buffer.from('<html>'), mimetype: 'image/jpeg', size: 6 }],
      'CONTENT_MISMATCH',
    ],
  ])('%s → 400 RENTAL_MAINTENANCE_EVIDENCE_INVALID (%s)', async (_n, files, reason) => {
    const { service, storage } = setup();
    await expect(reasonOf(service.store(REQ, files as never))).resolves.toBe(reason);
    expect(storage.putObject).not.toHaveBeenCalled();
  });

  it('chưa cấu hình S3 → 503, không nhận ảnh', async () => {
    const { service } = setup(false);
    await expect(service.store(REQ, [jpg()])).rejects.toMatchObject({ status: 503 });
  });

  it('urls: ký URL xem tạm cho từng key; không có S3 thì trả rỗng', async () => {
    await expect(setup().service.urls(['a.jpg', 'b.png'])).resolves.toEqual([
      'https://s3/a.jpg',
      'https://s3/b.png',
    ]);
    await expect(setup(false).service.urls(['a.jpg'])).resolves.toEqual([]);
  });
});
