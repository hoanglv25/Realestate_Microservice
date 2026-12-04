import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ClsService } from 'nestjs-cls';
import { DataSource, FindOptionsWhere, In, IsNull, Not, Repository } from 'typeorm';
import type { AuthUser } from '../../common/auth/authenticated-user';
import { Paginated } from '../../common/response/response-meta';
import { OutboxService } from '../../messaging/outbox.service';
import { ListingClient } from '../clients/listing.client';
import {
  CompleteMaintenanceDto,
  ConfirmMaintenanceDto,
  CreateMaintenanceDto,
  ListMaintenanceQuery,
  ListMaintenanceReportsQuery,
  MaintenanceReportAdminDto,
  MaintenanceRequestDto,
  MaintenanceRestrictionDto,
  ReportMaintenanceDto,
  ResolveMaintenanceReportDto,
} from '../dto/maintenance.dto';
import { isRented } from '../domain/deposit-state';
import { AuditLog } from '../entities/audit-log.entity';
import { Deposit } from '../entities/deposit.entity';
import {
  MaintenanceReport,
  type MaintenancePenaltyAction,
} from '../entities/maintenance-report.entity';
import { MaintenanceRequest } from '../entities/maintenance-request.entity';
import {
  depositForbidden,
  depositNotFound,
  invalidTransition,
  isUniqueViolation,
  maintenanceDepositNotRented,
  maintenanceForbidden,
  maintenanceNotFound,
  maintenanceReportAlreadyOpen,
  maintenanceReportNotFound,
} from '../errors/rental.errors';
import { MaintenanceEvidenceService, type EvidenceFile } from './maintenance-evidence.service';

const UQ_OPEN_REPORT = 'UQ_maintenance_reports_open_request';

/**
 * Bảo trì / sửa chữa. Luồng (bản demo, B 2026-12-03): người thuê gửi yêu cầu → chủ trọ xác nhận → `WAITING_REPAIR`
 * → người thuê xác nhận `COMPLETED`. Chủ trọ không xác nhận / không sửa → người thuê báo cáo kèm ảnh → quản trị viên
 * bác bỏ hoặc cảnh cáo. Cảnh cáo: yêu cầu về `WAITING_REPAIR` + `warned_at`; còn yêu cầu bị cảnh cáo chưa xong thì
 * chủ trọ bị chặn đăng tin (cờ ở listing, đồng bộ sau commit) và rút tiền (`withdrawal-eligibility`).
 */
@Injectable()
export class MaintenanceService {
  private readonly logger = new Logger(MaintenanceService.name);

  constructor(
    @InjectRepository(MaintenanceRequest)
    private readonly requests: Repository<MaintenanceRequest>,
    @InjectRepository(MaintenanceReport)
    private readonly reports: Repository<MaintenanceReport>,
    @InjectRepository(Deposit)
    private readonly deposits: Repository<Deposit>,
    private readonly dataSource: DataSource,
    private readonly outbox: OutboxService,
    private readonly cls: ClsService,
    private readonly evidence: MaintenanceEvidenceService,
    private readonly listing: ListingClient,
  ) {}

  /** Bước 1: Người thuê gửi yêu cầu báo sự cố / sửa chữa → PENDING_LANDLORD. */
  async create(tenantId: string, dto: CreateMaintenanceDto): Promise<MaintenanceRequestDto> {
    const deposit = await this.deposits.findOneBy({ id: dto.depositId });
    if (!deposit) throw depositNotFound();
    if (deposit.tenantId !== tenantId) throw depositForbidden();
    // Đang trả phòng hoặc đã trả (RE.DEPOSIT_LIFECYCLE v1.4) thì không còn ở phòng để báo sự cố
    if (!isRented(deposit.status) || deposit.moveOutRequestedAt || deposit.movedOutAt) {
      throw maintenanceDepositNotRented();
    }

    const saved = await this.dataSource.transaction(async (manager) => {
      const entity = manager.create(MaintenanceRequest, {
        depositId: deposit.id,
        listingId: deposit.listingId,
        listingTitle: deposit.listingTitle,
        tenantId,
        landlordId: deposit.ownerId,
        category: dto.category,
        description: dto.description,
        status: 'PENDING_LANDLORD',
        previousStatus: null,
        scheduledAt: null,
        landlordNote: null,
        confirmedAt: null,
        completedAt: null,
        rating: null,
        reviewNote: null,
        warnedAt: null,
      });
      const created = await manager.save(MaintenanceRequest, entity);
      await this.outbox.add(manager, 'rental.maintenance-created', {
        requestId: created.id,
        listingId: created.listingId,
        ownerId: created.landlordId,
        tenantId: created.tenantId,
        category: created.category,
      });
      return created;
    });

    return MaintenanceRequestDto.from(saved, null);
  }

  /** Danh sách yêu cầu bảo trì của tôi (User hoặc Chủ trọ). */
  async findMine(
    user: AuthUser,
    query: ListMaintenanceQuery,
  ): Promise<Paginated<MaintenanceRequestDto>> {
    const isLandlord = user.roles.includes('LANDLORD') && !user.roles.includes('TENANT');
    const where: FindOptionsWhere<MaintenanceRequest> = isLandlord
      ? { landlordId: user.sub }
      : { tenantId: user.sub };
    if (query.listingId) where.listingId = query.listingId;
    if (query.status) where.status = query.status;

    const [rows, total] = await this.requests.findAndCount({
      where,
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: query.skip,
      take: query.pageSize,
    });

    const latestByReq = await this.loadLatestReports(rows.map((r) => r.id));
    const items = await Promise.all(rows.map((r) => this.toDto(r, latestByReq.get(r.id) ?? null)));
    return new Paginated(items, query.page, query.pageSize, total);
  }

  /** Bước 2: Chủ trọ xác nhận tiếp nhận & hẹn lịch thợ → WAITING_REPAIR. */
  async confirm(
    landlordId: string,
    id: string,
    dto: ConfirmMaintenanceDto,
  ): Promise<MaintenanceRequestDto> {
    const updated = await this.dataSource.transaction(async (manager) => {
      const req = await manager.findOneBy(MaintenanceRequest, { id });
      if (!req) throw maintenanceNotFound();
      if (req.landlordId !== landlordId) throw maintenanceForbidden();
      if (req.status !== 'PENDING_LANDLORD') throw invalidTransition();

      req.status = 'WAITING_REPAIR';
      req.scheduledAt = dto.scheduledAt ? new Date(dto.scheduledAt) : null;
      req.landlordNote = dto.note ?? null;
      req.confirmedAt = new Date();

      const saved = await manager.save(MaintenanceRequest, req);
      await this.outbox.add(manager, 'rental.maintenance-confirmed', {
        requestId: saved.id,
        listingId: saved.listingId,
        tenantId: saved.tenantId,
        ownerId: saved.landlordId,
      });
      return saved;
    });

    const latest = await this.loadLatestReports([updated.id]);
    return this.toDto(updated, latest.get(updated.id) ?? null);
  }

  /** Bước 3: Người thuê xác nhận đã được sửa (+ đánh giá sao tùy chọn) → COMPLETED. */
  async complete(
    tenantId: string,
    id: string,
    dto: CompleteMaintenanceDto,
  ): Promise<MaintenanceRequestDto> {
    const updated = await this.dataSource.transaction(async (manager) => {
      const req = await manager.findOneBy(MaintenanceRequest, { id });
      if (!req) throw maintenanceNotFound();
      if (req.tenantId !== tenantId) throw maintenanceForbidden();
      if (req.status !== 'WAITING_REPAIR' && req.status !== 'REPORTED') {
        throw invalidTransition();
      }

      req.status = 'COMPLETED';
      req.completedAt = new Date();
      req.rating = dto.rating ?? null;
      req.reviewNote = dto.reviewNote ?? null;
      const saved = await manager.save(MaintenanceRequest, req);

      // Nếu đang có báo cáo OPEN thì tự đóng vì người thuê đã xác nhận sửa xong
      await manager.update(
        MaintenanceReport,
        { requestId: req.id, status: 'OPEN' },
        {
          status: 'DISMISSED',
          adminNote: 'Người thuê đã xác nhận sự cố được sửa xong',
          handledAt: new Date(),
        },
      );

      await this.outbox.add(manager, 'rental.maintenance-completed', {
        requestId: saved.id,
        listingId: saved.listingId,
        ownerId: saved.landlordId,
        tenantId: saved.tenantId,
      });
      return saved;
    });

    // Yêu cầu từng bị cảnh cáo đã xong → có thể gỡ cờ chặn (nếu không còn yêu cầu bị cảnh cáo nào khác)
    if (updated.warnedAt) await this.syncRestriction(updated.landlordId);

    const latest = await this.loadLatestReports([updated.id]);
    return this.toDto(updated, latest.get(updated.id) ?? null);
  }

  /**
   * Bước 4: Người thuê báo cáo chủ trọ lên quản trị viên kèm 1–5 ảnh bằng chứng → REPORTED.
   * Kiểm quyền, trạng thái TRƯỚC khi tải ảnh (không đẩy tệp rác lên S3), rồi kiểm lại trong transaction.
   */
  async report(
    tenantId: string,
    id: string,
    dto: ReportMaintenanceDto,
    files: EvidenceFile[],
  ): Promise<MaintenanceRequestDto> {
    const pre = await this.requests.findOneBy({ id });
    if (!pre) throw maintenanceNotFound();
    if (pre.tenantId !== tenantId) throw maintenanceForbidden();
    if (pre.status !== 'PENDING_LANDLORD' && pre.status !== 'WAITING_REPAIR')
      throw invalidTransition();
    const evidenceKeys = await this.evidence.store(id, files);

    try {
      const { req, rep } = await this.dataSource.transaction(async (manager) => {
        const current = await manager.findOneBy(MaintenanceRequest, { id });
        if (!current) throw maintenanceNotFound();
        if (current.tenantId !== tenantId) throw maintenanceForbidden();
        if (current.status !== 'PENDING_LANDLORD' && current.status !== 'WAITING_REPAIR') {
          throw invalidTransition();
        }

        const report = await manager.save(
          MaintenanceReport,
          manager.create(MaintenanceReport, {
            requestId: current.id,
            tenantId,
            landlordId: current.landlordId,
            reason: dto.reason,
            evidenceKeys,
            status: 'OPEN',
            penaltyAction: 'NONE',
            adminNote: null,
            handledBy: null,
            handledAt: null,
          }),
        );

        current.previousStatus = current.status;
        current.status = 'REPORTED';
        const savedReq = await manager.save(MaintenanceRequest, current);

        await this.outbox.add(manager, 'rental.maintenance-reported', {
          requestId: savedReq.id,
          reportId: report.id,
          listingId: savedReq.listingId,
          tenantId: savedReq.tenantId,
          ownerId: savedReq.landlordId,
          reason: dto.reason,
        });

        return { req: savedReq, rep: report };
      });

      return await this.toDto(req, rep);
    } catch (err) {
      if (isUniqueViolation(err, UQ_OPEN_REPORT)) throw maintenanceReportAlreadyOpen();
      throw err;
    }
  }

  /** Admin: Danh sách báo cáo vi phạm bảo trì, kèm số lần cảnh cáo/xử phạt tích lũy của từng chủ trọ. */
  async listReportsAdmin(
    query: ListMaintenanceReportsQuery,
  ): Promise<Paginated<MaintenanceReportAdminDto>> {
    const where: FindOptionsWhere<MaintenanceReport> = {};
    if (query.status) where.status = query.status;

    const [reportRows, total] = await this.reports.findAndCount({
      where,
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: query.skip,
      take: query.pageSize,
    });

    if (reportRows.length === 0) {
      return new Paginated([], query.page, query.pageSize, total);
    }

    const reqIds = [...new Set(reportRows.map((r) => r.requestId))];
    const landlordIds = [...new Set(reportRows.map((r) => r.landlordId))];

    const [reqRows, warningRows] = await Promise.all([
      this.requests.find({ where: { id: In(reqIds) } }),
      this.dataSource.query<Array<{ landlord_id: string; cnt: string }>>(
        `SELECT landlord_id, COUNT(*)::text AS cnt
           FROM maintenance_reports
          WHERE landlord_id = ANY($1::uuid[])
            AND status = 'RESOLVED'
            AND penalty_action IN ('WARNING', 'LOCK_ACCOUNT')
          GROUP BY landlord_id`,
        [landlordIds],
      ),
    ]);

    const reqById = new Map(reqRows.map((r) => [r.id, r]));
    const warnByLandlord = new Map(warningRows.map((w) => [w.landlord_id, Number(w.cnt)]));

    const items: MaintenanceReportAdminDto[] = [];
    for (const rep of reportRows) {
      const req = reqById.get(rep.requestId);
      if (!req) continue;
      items.push({
        id: rep.id,
        requestId: rep.requestId,
        tenantId: rep.tenantId,
        landlordId: rep.landlordId,
        reason: rep.reason,
        status: rep.status,
        penaltyAction: rep.penaltyAction,
        adminNote: rep.adminNote,
        handledBy: rep.handledBy,
        handledAt: rep.handledAt ? rep.handledAt.toISOString() : null,
        createdAt: rep.createdAt.toISOString(),
        landlordWarningCount: warnByLandlord.get(rep.landlordId) ?? 0,
        request: await this.toDto(req, rep),
      });
    }

    return new Paginated(items, query.page, query.pageSize, total);
  }

  /**
   * Bước 5 (quản trị viên): DISMISS → yêu cầu về trạng thái trước báo cáo. WARNING → yêu cầu về `WAITING_REPAIR`
   * (chủ trọ phải sửa), đánh dấu `warned_at`, sau commit bật cờ chặn đăng tin ở listing. LOCK_ACCOUNT giữ như cũ.
   */
  async resolveReportAdmin(
    adminId: string,
    reportId: string,
    dto: ResolveMaintenanceReportDto,
  ): Promise<MaintenanceReportAdminDto> {
    const correlationId = this.cls.get<string>('correlationId') ?? null;

    const { rep, req } = await this.dataSource.transaction(async (manager) => {
      const currentReport = await manager.findOneBy(MaintenanceReport, { id: reportId });
      if (!currentReport) throw maintenanceReportNotFound();
      if (currentReport.status !== 'OPEN') throw invalidTransition();

      const currentReq = await manager.findOneBy(MaintenanceRequest, {
        id: currentReport.requestId,
      });
      if (!currentReq) throw maintenanceNotFound();

      const before = {
        reportStatus: currentReport.status,
        requestStatus: currentReq.status,
      };

      let penaltyAction: MaintenancePenaltyAction = 'NONE';
      if (dto.decision === 'DISMISS') {
        currentReport.status = 'DISMISSED';
        currentReport.penaltyAction = 'NONE';
        currentReq.status = currentReq.previousStatus ?? 'WAITING_REPAIR';
      } else if (dto.decision === 'WARNING') {
        penaltyAction = 'WARNING';
        currentReport.status = 'RESOLVED';
        currentReport.penaltyAction = 'WARNING';
        currentReq.status = 'WAITING_REPAIR';
        currentReq.warnedAt = new Date();
      } else {
        penaltyAction = dto.decision;
        currentReport.status = 'RESOLVED';
        currentReport.penaltyAction = penaltyAction;
        currentReq.status = 'RESOLVED_BY_ADMIN';
      }
      currentReport.adminNote = dto.adminNote;
      currentReport.handledBy = adminId;
      currentReport.handledAt = new Date();

      const savedReport = await manager.save(MaintenanceReport, currentReport);
      const savedReq = await manager.save(MaintenanceRequest, currentReq);

      await manager.save(
        AuditLog,
        manager.create(AuditLog, {
          actorId: adminId,
          action: `MAINTENANCE_${dto.decision}`,
          targetType: 'MAINTENANCE_REPORT',
          targetId: savedReport.id,
          before,
          after: {
            reportStatus: savedReport.status,
            penaltyAction: savedReport.penaltyAction,
            requestStatus: savedReq.status,
            adminNote: dto.adminNote,
          },
          correlationId,
        }),
      );

      await this.outbox.add(manager, 'rental.maintenance-resolved', {
        requestId: savedReq.id,
        reportId: savedReport.id,
        listingId: savedReq.listingId,
        tenantId: savedReq.tenantId,
        ownerId: savedReq.landlordId,
        penaltyAction,
        adminNote: dto.adminNote,
      });

      return { rep: savedReport, req: savedReq };
    });

    if (dto.decision === 'WARNING') await this.syncRestriction(req.landlordId);

    const [{ cnt }] = await this.dataSource.query<Array<{ cnt: string }>>(
      `SELECT COUNT(*)::text AS cnt
         FROM maintenance_reports
        WHERE landlord_id = $1 AND status = 'RESOLVED' AND penalty_action IN ('WARNING', 'LOCK_ACCOUNT')`,
      [rep.landlordId],
    );

    return {
      id: rep.id,
      requestId: rep.requestId,
      tenantId: rep.tenantId,
      landlordId: rep.landlordId,
      reason: rep.reason,
      status: rep.status,
      penaltyAction: rep.penaltyAction,
      adminNote: rep.adminNote,
      handledBy: rep.handledBy,
      handledAt: rep.handledAt ? rep.handledAt.toISOString() : null,
      createdAt: rep.createdAt.toISOString(),
      landlordWarningCount: Number(cnt ?? 0),
      request: await this.toDto(req, rep),
    };
  }

  /** Chủ trọ có đang bị chặn (còn yêu cầu bị cảnh cáo chưa `COMPLETED`) không. 1 truy vấn, index một phần. */
  async restrictionOf(landlordId: string): Promise<MaintenanceRestrictionDto> {
    const rows = await this.requests.find({
      select: { id: true },
      where: { landlordId, warnedAt: Not(IsNull()), status: Not('COMPLETED') },
    });
    return { blocked: rows.length > 0, requestIds: rows.map((r) => r.id) };
  }

  /**
   * Đẩy cờ chặn đăng tin sang listing (S1) SAU commit. Lỗi chỉ log `warn`: lần cảnh cáo / hoàn tất sau đồng bộ lại.
   * [cần xác nhận] job đối soát cờ chặn nếu cần chắc chắn khi listing dừng đúng lúc này.
   */
  private async syncRestriction(landlordId: string): Promise<void> {
    try {
      const { blocked } = await this.restrictionOf(landlordId);
      await this.listing.setOwnerRestriction(landlordId, blocked);
    } catch (err) {
      this.logger.warn(
        `Chưa đồng bộ được cờ chặn đăng tin của chủ trọ ${landlordId}: ${(err as Error).message}`,
      );
    }
  }

  /** DTO kèm URL xem tạm ảnh bằng chứng của báo cáo gần nhất */
  private async toDto(
    req: MaintenanceRequest,
    report: MaintenanceReport | null,
  ): Promise<MaintenanceRequestDto> {
    const urls = report ? await this.evidence.urls(report.evidenceKeys ?? []) : [];
    return MaintenanceRequestDto.from(req, report, urls);
  }

  private async loadLatestReports(requestIds: string[]): Promise<Map<string, MaintenanceReport>> {
    if (requestIds.length === 0) return new Map();
    const rows = await this.reports.find({
      where: { requestId: In(requestIds) },
      order: { createdAt: 'DESC' },
    });
    const map = new Map<string, MaintenanceReport>();
    for (const r of rows) {
      if (!map.has(r.requestId)) map.set(r.requestId, r);
    }
    return map;
  }
}
