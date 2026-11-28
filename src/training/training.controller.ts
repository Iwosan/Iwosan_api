import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { API_BEARER_AUTH_SCHEME } from '../common/constants/swagger.constants';
import { Public } from '../common/decorators/public.decorator';
import { ListCoursesQueryDto, SubmitAttemptDto } from './dto/training.dto';
import { TrainingService } from './training.service';

type AuthenticatedRequest = Request & {
  user?: { userId?: string; id?: string };
};

@ApiTags('training')
@Controller('training')
export class TrainingController {
  constructor(private readonly training: TrainingService) {}

  @Public()
  @Get('courses')
  @ApiOperation({ summary: 'List training courses (equipment sales, drug sales, first aid)' })
  listCourses(@Query() query: ListCoursesQueryDto) {
    return this.training.listCourses(query.track);
  }

  @Public()
  @Get('courses/:id')
  @ApiOperation({ summary: 'A course with its lessons and quiz questions (no answers)' })
  @ApiResponse({ status: 404, description: 'Course not found' })
  getCourse(@Param('id') id: string) {
    return this.training.getCourse(id);
  }

  @Post('courses/:id/attempts')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth(API_BEARER_AUTH_SCHEME)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Submit quiz answers; a pass issues or renews a certificate' })
  @ApiResponse({ status: 400, description: 'Not every question was answered' })
  submitAttempt(
    @Param('id') id: string,
    @Body() dto: SubmitAttemptDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.training.submitAttempt(this.userId(req), id, dto.answers);
  }

  @Get('certificates/mine')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth(API_BEARER_AUTH_SCHEME)
  @ApiOperation({ summary: "The signed-in user's training certificates" })
  myCertificates(@Req() req: AuthenticatedRequest) {
    return this.training.myCertificates(this.userId(req));
  }

  @Public()
  @Get('certificates/:id')
  @ApiOperation({ summary: 'Verify a training certificate' })
  @ApiResponse({ status: 404, description: 'Certificate not found' })
  getCertificate(@Param('id', ParseUUIDPipe) id: string) {
    return this.training.getCertificate(id);
  }

  private userId(req: AuthenticatedRequest): string {
    const userId = req.user?.userId || req.user?.id;
    if (!userId) {
      throw new UnauthorizedException('Authenticated user required');
    }
    return userId;
  }
}
