import { AppException } from '../../common/errors/app.exception';

/** Mã lỗi nghiệp vụ của chat (`RE.CHAT/API_Spec.md §2`). */
export const ChatError = {
  CONVERSATION_NOT_FOUND: 'NOTIFICATION_CONVERSATION_NOT_FOUND', // 404
  CONVERSATION_FORBIDDEN: 'NOTIFICATION_CONVERSATION_FORBIDDEN', // 403 (BR-19)
  SELF_CONVERSATION: 'NOTIFICATION_SELF_CONVERSATION', // 400
} as const;

export const conversationNotFound = (): AppException =>
  new AppException(ChatError.CONVERSATION_NOT_FOUND, 'Không tìm thấy hội thoại', 404);

export const conversationForbidden = (): AppException =>
  new AppException(ChatError.CONVERSATION_FORBIDDEN, 'Bạn không tham gia hội thoại này', 403);

export const selfConversation = (): AppException =>
  new AppException(ChatError.SELF_CONVERSATION, 'Không thể nhắn tin cho chính mình', 400);
