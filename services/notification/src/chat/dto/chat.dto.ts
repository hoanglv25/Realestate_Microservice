import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, IsUUID, Length, ValidateIf } from 'class-validator';
import { PageQueryDto } from '../../common/response/page-query.dto';
import { CONVERSATION_TYPES } from '../entities/conversation.entity';
import type { ConversationType } from '../entities/conversation.entity';

/** Độ dài tin nhắn (`RE.CHAT/API_Spec.md §1` route 4, chốt 2026-11-16). */
export const MESSAGE_MAX_LENGTH = 2000;
/** Tên hiển thị khi chưa có bản chụp (`RE.CHAT/API_Spec.md §5` mục 3). */
export const UNKNOWN_USER_NAME = 'Người dùng';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** v1.5 (B1): UUID không phân biệt hoa thường; đưa về chữ thường để so được với `sub` của JWT và khóa mở hội thoại. */
const lower = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.toLowerCase() : value;

/**
 * Body `POST /conversations` (route 1): `{ type: 'TENANT_LANDLORD', participantId, listingId? }` hoặc
 * `{ type: 'SUPPORT' }`.
 */
export class OpenConversationDto {
  @ApiProperty({ enum: CONVERSATION_TYPES })
  @IsIn(CONVERSATION_TYPES)
  type!: ConversationType;

  @ApiPropertyOptional({ format: 'uuid', description: 'Bắt buộc với TENANT_LANDLORD' })
  @ValidateIf((o: OpenConversationDto) => o.type === 'TENANT_LANDLORD')
  @Transform(lower)
  @IsUUID(undefined, { message: 'participantId phải là UUID' })
  participantId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Tin đăng đang hỏi (TENANT_LANDLORD)' })
  @IsOptional()
  @Transform(lower)
  @IsUUID(undefined, { message: 'listingId phải là UUID' })
  listingId?: string;
}

/** Body `POST /conversations/:id/messages` (route 4). */
export class SendMessageDto {
  @ApiProperty({ minLength: 1, maxLength: MESSAGE_MAX_LENGTH, example: 'Phòng còn trống không ạ?' })
  @Transform(trim)
  @IsString()
  @Length(1, MESSAGE_MAX_LENGTH, { message: `text dài 1–${MESSAGE_MAX_LENGTH} ký tự` })
  text!: string;
}

/** Query `GET /conversations` (route 2) và `GET /conversations/:id/messages` (route 3). */
export class ListChatQuery extends PageQueryDto {}

export class ParticipantDto {
  @ApiProperty({ format: 'uuid' }) userId!: string;
  @ApiProperty({ example: 'Nguyễn Văn Hùng' }) fullName!: string;
  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'Đọc tới đâu (đã xem, v1.3)',
  })
  lastReadAt!: string | null;
  @ApiProperty({ description: 'Đang có kết nối socket (v1.3)' }) online!: boolean;
}

/** Kết quả route 5; cũng là payload sự kiện socket `read` (v1.3). */
export class ReadReceiptDto {
  @ApiProperty({ format: 'uuid' }) conversationId!: string;
  @ApiProperty({ format: 'uuid' }) userId!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  lastReadAt!: string | null;
}

/** Hội thoại trả ra ngoài. */
export class ConversationDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: CONVERSATION_TYPES }) type!: ConversationType;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) listingId!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  lastMessageAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) lastMessagePreview!: string | null;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ type: [ParticipantDto] }) participants!: ParticipantDto[];
  @ApiProperty({ description: 'Tin của người khác tôi chưa đọc (v1.3)' }) unreadCount!: number;
}

/** Tin nhắn trả ra ngoài; cũng là payload sự kiện socket `message`. */
export class MessageDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) conversationId!: string;
  @ApiProperty({ format: 'uuid' }) senderId!: string;
  @ApiProperty() text!: string;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}
