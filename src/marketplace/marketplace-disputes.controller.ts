import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from '../auth/entities/user.entity';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { API_BEARER_AUTH_SCHEME } from '../common/constants/swagger.constants';
import { ListDisputesQueryDto, OpenDisputeDto, ResolveDisputeDto } from './dto/dispute.dto';
import {
  MAX_DISPUTE_EVIDENCE_BYTES,
  MAX_DISPUTE_EVIDENCE_FILES,
  MarketplaceDisputesService,
} from './marketplace-disputes.service';

type AuthenticatedRequest = Request & {
  user?: { userId?: string; id?: string };
};

function userId(req: AuthenticatedRequest): string {
  const id = req.user?.userId || req.user?.id;
  if (!id) {
    throw new UnauthorizedException('Authenticated user required');
  }
  return id;
}

@ApiTags('marketplace')
@ApiBearerAuth(API_BEARER_AUTH_SCHEME)
@UseGuards(JwtAuthGuard)
@Controller('marketplace/orders')
export class MarketplaceDisputesController {
  constructor(private readonly disputesService: MarketplaceDisputesService) {}

  /** The buyer or seller opens a dispute, with optional IPFS evidence. */
  @Post(':id/disputes')
  @UseInterceptors(
    FilesInterceptor('evidence', MAX_DISPUTE_EVIDENCE_FILES, {
      limits: { fileSize: MAX_DISPUTE_EVIDENCE_BYTES },
    }),
  )
  @ApiOperation({ summary: 'Open a dispute with a description and evidence files' })
  @ApiResponse({ status: 201, description: 'Dispute stored; returns the evidence_hash' })
  @ApiResponse({ status: 403, description: 'Caller is not a party to the order' })
  open(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: OpenDisputeDto,
    @UploadedFiles() files: Express.Multer.File[],
    @Req() req: AuthenticatedRequest,
  ) {
    return this.disputesService.open(id, userId(req), dto, files);
  }
}

/** Verification-desk queue for marketplace disputes. */
@ApiTags('marketplace')
@ApiBearerAuth(API_BEARER_AUTH_SCHEME)
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller('marketplace/admin/disputes')
export class MarketplaceAdminDisputesController {
  constructor(private readonly disputesService: MarketplaceDisputesService) {}

  @Get()
  @ApiOperation({ summary: 'List disputes for the admin queue' })
  findQueue(@Query() query: ListDisputesQueryDto) {
    return this.disputesService.findQueue(query.status);
  }

  /** Builds the unsigned `resolve_dispute` transaction for the admin to sign. */
  @Post(':id/resolve')
  @ApiOperation({ summary: 'Build the resolve_dispute transaction for a dispute' })
  @ApiResponse({ status: 201, description: 'Unsigned transaction XDR' })
  resolve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolveDisputeDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.disputesService.buildResolution(id, userId(req), dto.release);
  }
}
