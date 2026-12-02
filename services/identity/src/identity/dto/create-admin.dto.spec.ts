import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateAdminDto } from './create-admin.dto';

/** Mô phỏng ValidationPipe toàn cục (`transform`, `whitelist`, `forbidNonWhitelisted`). */
async function parse(plain: Record<string, unknown>) {
  const dto = plainToInstance(CreateAdminDto, plain);
  const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
  return { dto, fields: errors.map((e) => e.property).sort() };
}

const valid = {
  email: 'quan.tri2@example.com',
  password: 'Mat-khau-du-12',
  fullName: 'Quản trị viên Hai',
};

describe('CreateAdminDto (RE.IDENTITY/API_Spec.md §1.13; test 28)', () => {
  it('hợp lệ, phone không bắt buộc', async () => {
    const { dto, fields } = await parse(valid);
    expect(fields).toEqual([]);
    expect(dto).toMatchObject(valid);
  });

  it('email về chữ thường, cắt khoảng trắng; fullName, phone cắt khoảng trắng', async () => {
    const { dto, fields } = await parse({
      ...valid,
      email: '  Quan.Tri2@Example.COM ',
      fullName: '  Hai  ',
      phone: ' 0912345678 ',
    });
    expect(fields).toEqual([]);
    expect(dto).toMatchObject({
      email: 'quan.tri2@example.com',
      fullName: 'Hai',
      phone: '0912345678',
    });
  });

  it('mật khẩu đúng 12 và đúng 128 ký tự hợp lệ', async () => {
    expect((await parse({ ...valid, password: 'x'.repeat(12) })).fields).toEqual([]);
    expect((await parse({ ...valid, password: 'x'.repeat(128) })).fields).toEqual([]);
  });

  it.each([
    ['email sai', { email: 'khong-phai-email' }, ['email']],
    ['thiếu email', { email: undefined }, ['email']],
    ['mật khẩu 11 ký tự (ít hơn seed:admin)', { password: 'x'.repeat(11) }, ['password']],
    ['mật khẩu 129 ký tự', { password: 'x'.repeat(129) }, ['password']],
    ['fullName rỗng sau khi cắt', { fullName: '   ' }, ['fullName']],
    ['fullName quá 200', { fullName: 'a'.repeat(201) }, ['fullName']],
    ['phone sai dạng', { phone: '12345' }, ['phone']],
    ['gửi role (không nhận vai trò từ body)', { role: 'ADMIN' }, ['role']],
    ['trường lạ khác', { status: 'ACTIVE' }, ['status']],
  ])('%s → lỗi đúng trường', async (_name, over, expected) => {
    const { fields } = await parse({ ...valid, ...over });
    expect(fields).toEqual(expected);
  });
});
