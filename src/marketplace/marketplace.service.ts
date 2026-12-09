import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, IsNull, Not, Repository } from 'typeorm';
import { NotificationsService } from '../notifications/services/notifications.service';
import { AdminListingsQueryDto, ListingReviewStatus } from './dto/admin-listing.dto';
import { CreateListingDto, ListListingsQueryDto } from './dto/create-listing.dto';
import { ListingKind, MarketplaceListing, TradeMode } from './entities/marketplace-listing.entity';
import { imageGatewayUrl } from './listing-images';
import { ListingRating, MarketplaceReviewsService } from './marketplace-reviews.service';

export type MarketplaceListingResponse = MarketplaceListing &
  ListingRating & {
    /** Gateway URLs for the listing's IPFS photos. */
    imageUrls: string[];
  };

@Injectable()
export class MarketplaceService {
  private readonly logger = new Logger(MarketplaceService.name);

  constructor(
    @InjectRepository(MarketplaceListing)
    private readonly listings: Repository<MarketplaceListing>,
    private readonly reviewsService: MarketplaceReviewsService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async create(sellerId: string, dto: CreateListingDto): Promise<MarketplaceListing> {
    // Same rules as the Soroban contract: personnel are hired, drugs are sold.
    const validMode =
      dto.kind === ListingKind.PERSONNEL
        ? dto.mode === TradeMode.HIRE
        : dto.kind === ListingKind.EQUIPMENT
          ? dto.mode !== TradeMode.HIRE
          : dto.mode === TradeMode.SALE;
    if (!validMode) {
      throw new BadRequestException(`A ${dto.kind} listing cannot use mode ${dto.mode}`);
    }

    const listing = this.listings.create({
      ...dto,
      sellerId,
      // Drugs and personnel need admin verification before they can be ordered.
      verified: dto.kind === ListingKind.EQUIPMENT,
      active: true,
    });
    return this.listings.save(listing);
  }

  /** Public catalogue: only active, verified listings, with their ratings. */
  async findAll(query: ListListingsQueryDto): Promise<MarketplaceListingResponse[]> {
    const listings = await this.listings.find({
      where: {
        active: true,
        verified: true,
        ...(query.kind && { kind: query.kind }),
        ...(query.mode && { mode: query.mode }),
        ...(query.search && { title: ILike(`%${query.search}%`) }),
      },
      order: { createdAt: 'DESC' },
      take: 100,
    });
    const ratings = await this.reviewsService.ratingsFor(listings.map((listing) => listing.id));
    return listings.map((listing) => this.withRating(listing, ratings));
  }

  async findOne(id: string): Promise<MarketplaceListingResponse> {
    const listing = await this.listings.findOne({ where: { id } });
    if (!listing) {
      throw new NotFoundException('Listing not found');
    }
    const ratings = await this.reviewsService.ratingsFor([listing.id]);
    return this.withRating(listing, ratings);
  }

  /**
   * Admin verification queue. Without a status every listing is returned, so
   * the dashboard can also audit past decisions.
   */
  async findForAdmin(query: AdminListingsQueryDto): Promise<MarketplaceListing[]> {
    return this.listings.find({
      where: this.adminFilter(query.status),
      order: { createdAt: 'ASC' },
      take: 200,
    });
  }

  /** Admin approves a listing and tells the seller it can now be ordered. */
  async verify(id: string, reviewedBy: string): Promise<MarketplaceListing> {
    const listing = await this.findOne(id);
    listing.verified = true;
    listing.rejectionReason = null;
    listing.reviewedBy = reviewedBy;
    const saved = await this.listings.save(listing);
    await this.notifySeller(
      saved,
      'Your Iwosan listing has been approved',
      `"${saved.title}" is now verified and visible in the marketplace.`,
    );
    return saved;
  }

  /** Admin rejects a listing with a reason the seller can act on. */
  async reject(id: string, reviewedBy: string, reason: string): Promise<MarketplaceListing> {
    const listing = await this.findOne(id);
    listing.verified = false;
    listing.rejectionReason = reason;
    listing.reviewedBy = reviewedBy;
    const saved = await this.listings.save(listing);
    await this.notifySeller(
      saved,
      'Your Iwosan listing was not approved',
      `"${saved.title}" was rejected: ${reason}`,
    );
    return saved;
  }

  async deactivate(id: string, sellerId: string): Promise<void> {
    const listing = await this.findOne(id);
    if (listing.sellerId !== sellerId) {
      throw new ForbiddenException('Only the seller can deactivate this listing');
    }
    listing.active = false;
    await this.listings.save(listing);
  }

  private adminFilter(status?: ListingReviewStatus) {
    switch (status) {
      case ListingReviewStatus.PENDING:
        // No admin decision yet: neither approved nor rejected.
        return { verified: false, rejectionReason: IsNull() };
      case ListingReviewStatus.VERIFIED:
        return { verified: true };
      case ListingReviewStatus.REJECTED:
        return { rejectionReason: Not(IsNull()) };
      default:
        return {};
    }
  }

  /** Notification delivery must not undo a review that was already saved. */
  private async notifySeller(
    listing: MarketplaceListing,
    subject: string,
    message: string,
  ): Promise<void> {
    try {
      await this.notificationsService.sendProviderEmailNotification(
        listing.sellerId,
        subject,
        message,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Could not notify seller ${listing.sellerId} about listing ${listing.id}: ${message}`,
      );
    }
  }

  private withRating(
    listing: MarketplaceListing,
    ratings: Map<string, ListingRating>,
  ): MarketplaceListingResponse {
    return {
      ...listing,
      averageRating: ratings.get(listing.id)?.averageRating ?? 0,
      reviewCount: ratings.get(listing.id)?.reviewCount ?? 0,
      imageUrls: (listing.images ?? []).map(imageGatewayUrl),
    };
  }
}
