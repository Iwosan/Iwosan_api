import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from '../auth/entities/user.entity';
import { Public } from '../common/decorators/public.decorator';
import { RejectListingDto } from './dto/admin-listing.dto';
import { CreateListingDto, ListListingsQueryDto } from './dto/create-listing.dto';
import { CreateReviewDto } from './dto/create-review.dto';
import { SubmitListingOnChainDto } from './dto/submit-listing-onchain.dto';
import { ListingImagesService } from './listing-images.service';
import { MAX_LISTING_IMAGES, MAX_LISTING_IMAGE_BYTES } from './listing-images';
import { MarketplaceOnChainService } from './marketplace-onchain.service';
import { MarketplaceReviewsService } from './marketplace-reviews.service';
import { MarketplaceService } from './marketplace.service';
import { PriceService } from './price.service';

@ApiTags('marketplace')
@Controller('marketplace/listings')
export class MarketplaceController {
  constructor(
    private readonly marketplaceService: MarketplaceService,
    private readonly reviewsService: MarketplaceReviewsService,
    private readonly priceService: PriceService,
    private readonly onChainService: MarketplaceOnChainService,
    private readonly imagesService: ListingImagesService,
  ) {}

  @Public()
  @Get()
  async findAll(@Query() query: ListListingsQueryDto) {
    const listings = await this.marketplaceService.findAll(query);
    if (!query.currency) {
      return listings;
    }
    return this.priceService.addDisplayPrices(listings, query.currency);
  }

  @Public()
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.marketplaceService.findOne(id);
  }

  @Post()
  @UseGuards(JwtAuthGuard)
  create(@Body() dto: CreateListingDto, @Req() req: any) {
    return this.marketplaceService.create(this.userId(req), dto);
  }

  /** Unsigned `create_listing` envelope for the seller to sign. */
  @Post(':id/onchain')
  @UseGuards(JwtAuthGuard)
  buildOnChainListing(@Param('id', ParseUUIDPipe) id: string, @Req() req: any) {
    return this.onChainService.buildCreateListingTransaction(id, this.userId(req));
  }

  /** Submit the signed envelope and store the contract's listing id. */
  @Post(':id/onchain/submit')
  @UseGuards(JwtAuthGuard)
  submitOnChainListing(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SubmitListingOnChainDto,
    @Req() req: any,
  ) {
    return this.onChainService.submitCreateListingTransaction(id, this.userId(req), dto.signedXdr);
  }

  /** Seller uploads photos for a listing; they are stored on IPFS. */
  @Post(':id/images')
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(
    FilesInterceptor('images', MAX_LISTING_IMAGES, {
      limits: { fileSize: MAX_LISTING_IMAGE_BYTES },
    }),
  )
  uploadImages(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFiles() files: Express.Multer.File[],
    @Req() req: any,
  ) {
    return this.imagesService.upload(id, this.userId(req), files);
  }

  /** Only buyers with a released order for this listing may review it. */
  @Post(':id/reviews')
  @UseGuards(JwtAuthGuard)
  review(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateReviewDto, @Req() req: any) {
    return this.reviewsService.create(id, this.userId(req), dto);
  }

  @Patch(':id/verify')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  verify(@Param('id', ParseUUIDPipe) id: string, @Req() req: any) {
    return this.marketplaceService.verify(id, this.userId(req));
  }

  @Patch(':id/reject')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  reject(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RejectListingDto, @Req() req: any) {
    return this.marketplaceService.reject(id, this.userId(req), dto.reason);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  deactivate(@Param('id', ParseUUIDPipe) id: string, @Req() req: any) {
    return this.marketplaceService.deactivate(id, this.userId(req));
  }

  private userId(req: { user?: { userId?: string; id?: string } }): string {
    const userId = req.user?.userId || req.user?.id;
    if (!userId) {
      throw new UnauthorizedException('Authenticated user required');
    }
    return userId;
  }
}
