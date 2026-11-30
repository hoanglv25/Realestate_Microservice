import { AppException } from '../../common/errors/app.exception';

/** Mã lỗi nghiệp vụ của notification (`RE.NOTIFICATION/API_Spec.md §4`). */
export const NotificationError = {
  NOT_FOUND: 'NOTIFICATION_NOT_FOUND', // 404 (BR-19)
} as const;

/** Không có hoặc không thuộc người gọi: cùng một mã, không lộ thông báo có tồn tại hay không (BR-19). */
export const notificationNotFound = (): AppException =>
  new AppException(NotificationError.NOT_FOUND, 'Không tìm thấy thông báo', 404);
