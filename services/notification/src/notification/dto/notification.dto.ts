import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';
import { PageQueryDto } from '../../common/response/page-query.dto';
import type { Notification } from '../entities/notification.entity';
import type { NotificationType } from '../events/message-templates';

/** `unread=true|false` → boolean; giá trị khác giữ nguyên để `@IsBoolean` báo lỗi (như `search-listings.query.ts`). */
const toBoolean = ({ value }: { value: unknown }): unknown =>
  value === 'true' ? true : value === 'false' ? false : value;

/** Query route 1 (`API_Spec.md §1`). */
export class ListNotificationsQuery extends PageQueryDto {
  @ApiPropertyOptional({ type: 'boolean', description: 'true: chỉ thông báo chưa đọc' })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean({ message: 'unread phải là true hoặc false' })
  unread?: boolean;
}

/** Thông báo trả ra ngoài (danh sách trắng các trường; không lộ `user_id`, `recipient_role`, `source_event_id`). */
export class NotificationDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'DEPOSIT_PAID' }) type!: NotificationType;
  @ApiProperty() title!: string;
  @ApiProperty() body!: string;
  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'string' },
    example: { depositId: 'uuid', listingId: 'uuid', deepLink: '/deposits/uuid' },
  })
  data!: Record<string, string>;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) readAt!: string | null;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;

  static from(n: Notification): NotificationDto {
    return {
      id: n.id,
      type: n.type,
      title: n.title,
      body: n.body,
      data: n.data,
      readAt: n.readAt ? n.readAt.toISOString() : null,
      createdAt: n.createdAt.toISOString(),
    };
  }
}
