import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { OpenConversationDto } from './chat.dto';

const ID = '7c1e2d34-5b6a-4f70-9e81-2a3b4c5d6e7f';
const LISTING = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';

describe('OpenConversationDto (v1.5, B1)', () => {
  it('participantId, listingId viết hoa -> chữ thường (so được với `sub` của JWT)', () => {
    const dto = plainToInstance(OpenConversationDto, {
      type: 'TENANT_LANDLORD',
      participantId: ID.toUpperCase(),
      listingId: LISTING.toUpperCase(),
    });
    expect(validateSync(dto)).toHaveLength(0);
    expect(dto.participantId).toBe(ID);
    expect(dto.listingId).toBe(LISTING);
  });

  it('không phải UUID vẫn bị từ chối; giá trị không phải chuỗi giữ nguyên để validator báo lỗi', () => {
    const bad = plainToInstance(OpenConversationDto, {
      type: 'TENANT_LANDLORD',
      participantId: 'KHONG-PHAI-UUID',
    });
    expect(validateSync(bad).map((e) => e.property)).toContain('participantId');
    const num = plainToInstance(OpenConversationDto, { type: 'TENANT_LANDLORD', participantId: 1 });
    expect(num.participantId).toBe(1);
    expect(validateSync(num).map((e) => e.property)).toContain('participantId');
  });
});
