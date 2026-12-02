import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ListAdminListingsQuery } from './list-admin-listings.query';

/** Mô phỏng ValidationPipe toàn cục (`transform`, `whitelist`, `forbidNonWhitelisted`) trên query string. */
async function parse(plain: Record<string, unknown>) {
  const query = plainToInstance(ListAdminListingsQuery, plain);
  const errors = await validate(query, { whitelist: true, forbidNonWhitelisted: true });
  return { query, fields: errors.map((e) => e.property).sort() };
}

describe('ListAdminListingsQuery (RE.LISTING/API_Spec.md §1.5; test 55)', () => {
  it('không lọc: hợp lệ, page 1, pageSize 20 mặc định', async () => {
    const { query, fields } = await parse({});
    expect(fields).toEqual([]);
    expect(query).toMatchObject({ page: 1, pageSize: 20 });
    expect(query.approvalStatus).toBeUndefined();
  });

  it.each(['PENDING_REVIEW', 'APPROVED', 'REJECTED'])('approvalStatus %s hợp lệ', async (value) => {
    const { query, fields } = await parse({ approvalStatus: value, page: '2', pageSize: '50' });
    expect(fields).toEqual([]);
    expect(query).toMatchObject({ approvalStatus: value, page: 2, pageSize: 50 });
  });

  it.each([
    ['approvalStatus lạ', { approvalStatus: 'FOO' }, ['approvalStatus']],
    ['approvalStatus chữ thường', { approvalStatus: 'pending_review' }, ['approvalStatus']],
    ['pageSize 51', { pageSize: '51' }, ['pageSize']],
    ['tham số lạ', { status: 'HIDDEN' }, ['status']],
  ])('%s → lỗi đúng trường', async (_name, plain, expected) => {
    const { fields } = await parse(plain);
    expect(fields).toEqual(expected);
  });
});
