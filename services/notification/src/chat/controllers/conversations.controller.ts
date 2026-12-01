import { Body, Controller, Get, HttpCode, Param, Post, Query, Res } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import type { AuthUser } from '../../common/auth/authenticated-user';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { ErrorResponseDto } from '../../common/errors/error-response.dto';
import { createUuidParamPipe } from '../../common/errors/uuid-param.pipe';
import { ApiEnvelope } from '../../common/response/api-envelope.decorator';
import type { Paginated } from '../../common/response/response-meta';
import {
  ConversationDto,
  ListChatQuery,
  MessageDto,
  OpenConversationDto,
  ReadReceiptDto,
  SendMessageDto,
} from '../dto/chat.dto';
import { ConversationService } from '../services/conversation.service';
import { MessageService } from '../services/message.service';

const idPipe = createUuidParamPipe('id');

/**
 * Hội thoại và tin nhắn: /api/v1/conversations (`RE.CHAT/API_Spec.md §1`, route 1–4). Mọi người dùng đã đăng nhập;
 * quyền theo hội thoại kiểm ở service (BR-19). Người gọi luôn là `sub` của JWT.
 */
@ApiTags('conversations')
@ApiBearerAuth()
@Controller('conversations')
export class ConversationsController {
  constructor(
    private readonly conversations: ConversationService,
    private readonly messages: MessageService,
  ) {}

  @Post()
  @ApiOperation({
    summary:
      'Mở hội thoại: TENANT_LANDLORD (participantId, listingId?) hoặc SUPPORT. Đã có → 200 hội thoại cũ',
  })
  @ApiEnvelope(ConversationDto, { status: 201 })
  @ApiOkResponse({ description: 'Hội thoại đã có (cùng cặp + cùng tin, hoặc SUPPORT của tôi)' })
  @ApiBadRequestResponse({ type: ErrorResponseDto, description: 'NOTIFICATION_SELF_CONVERSATION' })
  async open(
    @CurrentUser() user: AuthUser,
    @Body() dto: OpenConversationDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ConversationDto> {
    const { created, conversation } = await this.conversations.open(user, dto);
    if (!created) res.status(200);
    return conversation;
  }

  @Get()
  @ApiOperation({
    summary: 'Hội thoại của tôi, mới nhất trước; quản trị viên thấy thêm mọi SUPPORT',
  })
  @ApiEnvelope(ConversationDto, { isArray: true })
  listMine(
    @CurrentUser() user: AuthUser,
    @Query() query: ListChatQuery,
  ): Promise<Paginated<ConversationDto>> {
    return this.conversations.listMine(user, query);
  }

  @Get(':id/messages')
  @ApiOperation({ summary: 'Tin nhắn của hội thoại, mới nhất trước' })
  @ApiEnvelope(MessageDto, { isArray: true })
  @ApiForbiddenResponse({
    type: ErrorResponseDto,
    description: 'NOTIFICATION_CONVERSATION_FORBIDDEN',
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDto,
    description: 'NOTIFICATION_CONVERSATION_NOT_FOUND',
  })
  listMessages(
    @CurrentUser() user: AuthUser,
    @Param('id', idPipe) id: string,
    @Query() query: ListChatQuery,
  ): Promise<Paginated<MessageDto>> {
    return this.messages.list(user, id, query);
  }

  @Post(':id/messages')
  @ApiOperation({
    summary: 'Gửi tin (1–2000 ký tự); đẩy sự kiện socket `message` tới người còn lại',
  })
  @ApiEnvelope(MessageDto, { status: 201 })
  @ApiForbiddenResponse({
    type: ErrorResponseDto,
    description: 'NOTIFICATION_CONVERSATION_FORBIDDEN',
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDto,
    description: 'NOTIFICATION_CONVERSATION_NOT_FOUND',
  })
  send(
    @CurrentUser() user: AuthUser,
    @Param('id', idPipe) id: string,
    @Body() dto: SendMessageDto,
  ): Promise<MessageDto> {
    return this.messages.send(user, id, dto.text);
  }

  @Post(':id/read')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Đánh dấu đã đọc tới hiện tại (v1.3); đẩy sự kiện socket `read` tới người còn lại',
  })
  @ApiEnvelope(ReadReceiptDto)
  @ApiForbiddenResponse({
    type: ErrorResponseDto,
    description: 'NOTIFICATION_CONVERSATION_FORBIDDEN',
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDto,
    description: 'NOTIFICATION_CONVERSATION_NOT_FOUND',
  })
  markRead(
    @CurrentUser() user: AuthUser,
    @Param('id', idPipe) id: string,
  ): Promise<ReadReceiptDto> {
    return this.messages.markRead(user, id);
  }
}
