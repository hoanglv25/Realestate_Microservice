import { applyDecorators, SetMetadata } from '@nestjs/common';
import { Public } from './public.decorator';

export const INTERNAL_CALLERS_KEY = 'auth:internalCallers';

/**
 * Route API nội bộ `/internal/*` (ADR-0017): chỉ service có tên trong danh sách được gọi, xác thực bằng
 * header `X-Internal-Token` (`InternalServiceGuard`, `RE.SERVICE_TEMPLATE/API_Spec.md §3a`).
 * Gồm luôn `@Public()`: route nội bộ không đọc JWT người dùng. Gắn ở class, method ghi đè được.
 *
 *   @InternalApi('rental')
 *   @Controller('internal/listings')
 */
export const InternalApi = (...callers: string[]): MethodDecorator & ClassDecorator => {
  if (callers.length === 0) {
    throw new Error("@InternalApi cần ít nhất một bên gọi, ví dụ @InternalApi('rental')");
  }
  return applyDecorators(Public(), SetMetadata(INTERNAL_CALLERS_KEY, callers));
};
