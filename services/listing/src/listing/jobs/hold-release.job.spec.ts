import { HOLD_RELEASE_JOB_NAME, HoldReleaseJob } from './hold-release.job';

/** `RE.LISTING/API_Spec.md §2.3`, test 48: một câu `UPDATE`, log khi có tin bị nhả. */
function setup(rows: Array<{ id: string; oldDepositId: string | null }>, graceSeconds = 300) {
  const query = jest.fn().mockResolvedValue([rows, rows.length]); // dạng pg: [records, affected]
  const dataSource = { query };
  const scheduler = {
    addInterval: jest.fn(),
    deleteInterval: jest.fn(),
    doesExist: jest.fn().mockReturnValue(false),
  };
  const job = new HoldReleaseJob(dataSource as never, scheduler as never, {
    intervalMs: 60000,
    graceSeconds,
  });
  const logger = { warn: jest.fn(), log: jest.fn() };
  (job as unknown as { logger: typeof logger }).logger = logger;
  return { job, query, scheduler, logger };
}

describe('HoldReleaseJob (RE.LISTING/API_Spec.md §2.3, v2.3, C28)', () => {
  it('test 48: một truy vấn, tham số là khoảng đệm (giây), chỉ nhả tin HELD quá held_until + đệm', async () => {
    const { job, query } = setup([], 300);
    await job.runOnce();
    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(params).toEqual([300]);
    expect(sql).toMatch(/UPDATE listings/);
    expect(sql).toMatch(/status = 'AVAILABLE'/);
    expect(sql).toMatch(/held_until = NULL/);
    expect(sql).toMatch(/held_by_deposit_id = NULL/);
    expect(sql).toMatch(/version = l\.version \+ 1/);
    // điều kiện có ở cả CTE lẫn dòng đích (đánh giá lại sau khi khóa)
    expect(sql.match(/status = 'HELD'/g)).toHaveLength(2);
    expect(sql.match(/held_until < now\(\) - make_interval\(secs => \$1\)/g)).toHaveLength(2);
    expect(sql).toMatch(/deleted_at IS NULL/);
    expect(sql).toMatch(/RETURNING/);
  });

  it('test 48: có tin bị nhả → trả số tin, id; log warn kèm id và đơn cũ', async () => {
    const { job, logger } = setup([
      { id: 'tin-1', oldDepositId: 'don-1' },
      { id: 'tin-2', oldDepositId: null },
    ]);
    await expect(job.runOnce()).resolves.toEqual({ released: 2, ids: ['tin-1', 'tin-2'] });
    expect(logger.warn).toHaveBeenCalledTimes(1);
    const message = logger.warn.mock.calls[0][0] as string;
    expect(message).toContain('2');
    expect(message).toContain('tin-1');
    expect(message).toContain('don-1');
    expect(message).toContain('tin-2');
  });

  it('test 48: không có tin nào → trả 0, không log', async () => {
    const { job, logger } = setup([]);
    await expect(job.runOnce()).resolves.toEqual({ released: 0, ids: [] });
    expect(logger.warn).not.toHaveBeenCalled();
    expect(logger.log).not.toHaveBeenCalled();
  });

  it('dùng khoảng đệm cấu hình (ví dụ 60 giây)', async () => {
    const { job, query } = setup([], 60);
    await job.runOnce();
    expect(query.mock.calls[0][1]).toEqual([60]);
  });

  it('đăng ký lịch theo intervalMs với tên job riêng', () => {
    const { job, scheduler } = setup([]);
    jest.useFakeTimers();
    try {
      job.onApplicationBootstrap();
      expect(scheduler.addInterval).toHaveBeenCalledWith(HOLD_RELEASE_JOB_NAME, expect.anything());
    } finally {
      jest.clearAllTimers();
      jest.useRealTimers();
    }
  });
});
