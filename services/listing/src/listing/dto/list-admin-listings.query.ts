import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { PageQueryDto } from '../../common/response/page-query.dto';
import { APPROVAL_STATUSES } from '../entities/listing.enums';
import type { ApprovalStatus } from '../entities/listing.enums';

/**
 * Query của `GET /admin/listings` (route 13, `RE.LISTING/API_Spec.md §1.5`, v2.4): phân trang (kế thừa)
 * + lọc trạng thái duyệt. Không gửi `approvalStatus` → trả cả ba trạng thái.
 */
export class ListAdminListingsQuery extends PageQueryDto {
  @ApiPropertyOptional({
    enum: APPROVAL_STATUSES,
    description:
      'Chỉ lấy tin có trạng thái duyệt này. PENDING_REVIEW sắp tin cũ nhất trước (hàng chờ duyệt); còn lại mới nhất trước',
  })
  @IsOptional()
  @IsIn(APPROVAL_STATUSES)
  approvalStatus?: ApprovalStatus;
}
