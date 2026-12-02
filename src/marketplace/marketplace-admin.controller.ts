import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from '../auth/entities/user.entity';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AdminListingsQueryDto } from './dto/admin-listing.dto';
import { MarketplaceService } from './marketplace.service';

/**
 * Admin verification queue for marketplace listings. Drug and personnel
 * listings stay hidden from the public catalogue until an admin approves them.
 */
@ApiTags('marketplace')
@Controller('marketplace/admin/listings')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class MarketplaceAdminController {
  constructor(private readonly marketplaceService: MarketplaceService) {}

  @Get()
  findListings(@Query() query: AdminListingsQueryDto) {
    return this.marketplaceService.findForAdmin(query);
  }
}
