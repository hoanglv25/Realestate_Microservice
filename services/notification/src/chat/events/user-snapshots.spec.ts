import type { EntityManager } from 'typeorm';
import { upsertUserSnapshot } from './user-snapshots';

describe('upsertUserSnapshot', () => {
  it('ghi bản chụp tên, vai trò bằng manager được truyền vào (cùng transaction của consumer)', async () => {
    const query = jest.fn().mockResolvedValue([]);
    await upsertUserSnapshot({ query } as unknown as EntityManager, {
      userId: 'u-1',
      fullName: 'An',
      role: 'TENANT',
    });
    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toMatch(/INSERT INTO user_snapshots/);
    expect(sql).toMatch(/ON CONFLICT \(user_id\) DO UPDATE/);
    expect(params).toEqual(['u-1', 'An', 'TENANT']);
  });
});
