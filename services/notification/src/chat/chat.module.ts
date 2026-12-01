import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NotificationModule } from '../notification/notification.module';
import { ConversationsController } from './controllers/conversations.controller';
import { ConversationParticipant } from './entities/conversation-participant.entity';
import { Conversation } from './entities/conversation.entity';
import { Message } from './entities/message.entity';
import { UserSnapshot } from './entities/user-snapshot.entity';
import { ConversationService } from './services/conversation.service';
import { MessageService } from './services/message.service';
import { PresenceService } from './services/presence.service';
import { ChatGateway } from './realtime/chat.gateway';

/**
 * Nhắn tin (`RE.CHAT`, T4.4b): hội thoại `TENANT_LANDLORD`, `SUPPORT`; 4 route REST; đẩy `message` sau commit qua
 * `RealtimeGateway` của `NotificationModule` (T4.4a, không có gateway riêng). Bản chụp tên (`user_snapshots`) do
 * `DomainEventsHandler` ghi qua `upsertUserSnapshot` (C36). Service dùng SQL viết tay để đếm được số truy vấn mỗi
 * route; entity đăng ký ở đây để `autoLoadEntities` nạp, khớp bảng của migration `1738000000000`.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([Conversation, ConversationParticipant, Message, UserSnapshot]),
    NotificationModule,
  ],
  controllers: [ConversationsController],
  providers: [ConversationService, MessageService, PresenceService, ChatGateway],
})
export class ChatModule {}
