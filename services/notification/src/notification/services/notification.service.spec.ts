import { IsNull } from 'typeorm';
import type { Repository } from 'typeorm';
import { ListNotificationsQuery } from '../dto/notification.dto';
import type { Notification } from '../entities/notification.entity';
import { NotificationService } from './notification.service';

describe('NotificationService', () => {
  const findAndCount = jest.fn().mockResolvedValue([[], 0]);
  const query = jest.fn();
  const service = new NotificationService({
    findAndCount,
    query,
  } as unknown as Repository<Notification>);
  const q = (over: Partial<ListNotificationsQuery> = {}) =>
    Object.assign(new ListNotificationsQuery(), over);

  beforeEach(() => jest.clearAllMocks());

  it('danh sách: người thường chỉ thấy của mình, mới nhất trước', async () => {
    await service.list({ sub: 'u', roles: ['TENANT'] }, q({ page: 2, pageSize: 10 }));
    expect(findAndCount).toHaveBeenCalledWith({
      where: [{ userId: 'u' }],
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: 10,
      take: 10,
    });
  });

  it('danh sách: ADMIN thấy thêm thông báo theo vai trò; unread lọc cả hai nhánh', async () => {
    await service.list({ sub: 'a', roles: ['ADMIN'] }, q({ unread: true }));
    expect(findAndCount.mock.calls[0][0].where).toEqual([
      { userId: 'a', readAt: IsNull() },
      { recipientRole: 'ADMIN', readAt: IsNull() },
    ]);
  });

  it('đánh dấu: không có hoặc không thuộc người gọi -> NOTIFICATION_NOT_FOUND', async () => {
    query.mockResolvedValueOnce([[], 0]).mockResolvedValueOnce([]);
    await expect(service.markRead({ sub: 'u', roles: ['TENANT'] }, 'n')).rejects.toMatchObject({
      code: 'NOTIFICATION_NOT_FOUND',
    });
    expect(query.mock.calls[0][1]).toEqual(['n', 'u', false]);
  });
});
