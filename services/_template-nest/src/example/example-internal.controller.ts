import { Controller, Get, Param } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { InternalApi } from '../common/auth/internal-api.decorator';
import { createUuidParamPipe } from '../common/errors/uuid-param.pipe';
import { ExampleDto } from './dto/example.dto';
import { ExampleService } from './example.service';

/**
 * API NỘI BỘ (/internal/...): chỉ service khác gọi, KHÔNG gắn prefix /api/v1, KHÔNG xuất hiện trong
 * Swagger công khai và api-gateway không được định tuyến tới đường dẫn này.
 * Gọi từ service khác bằng InternalHttpService:
 *   this.http.get<ExampleDto>(`${INTERNAL_X_URL}/internal/examples/${id}`)
 *
 * @InternalApi('<bên gọi>') (ADR-0017): chỉ service có tên trong danh sách gọi được, xác thực bằng header
 * X-Internal-Token (InternalHttpService của bên gọi tự gắn). Service thật đặt tên service gọi, ví dụ 'rental'.
 */
@ApiExcludeController()
@InternalApi('example-caller')
@Controller('internal/examples')
export class ExampleInternalController {
  constructor(private readonly examples: ExampleService) {}

  @Get(':id')
  findOne(@Param('id', createUuidParamPipe('id')) id: string): ExampleDto {
    return this.examples.findOne(id);
  }
}
