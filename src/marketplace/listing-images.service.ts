import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { IpfsService } from '../records/services/ipfs.service';
import { MarketplaceListing } from './entities/marketplace-listing.entity';
import {
  MAX_LISTING_IMAGES,
  assertListingImage,
  imageGatewayUrl,
  stripImageMetadata,
} from './listing-images';

export interface ListingImagesResult {
  /** IPFS CIDs, in upload order. */
  images: string[];
  /** Gateway URLs for the same CIDs. */
  imageUrls: string[];
}

/**
 * Uploads seller photos for a listing to IPFS. Metadata (EXIF/GPS) is stripped
 * in the API so neither IPFS nor the gateway ever sees it.
 */
@Injectable()
export class ListingImagesService {
  constructor(
    @InjectRepository(MarketplaceListing)
    private readonly listings: Repository<MarketplaceListing>,
    private readonly ipfsService: IpfsService,
  ) {}

  async upload(
    listingId: string,
    sellerId: string,
    files: Express.Multer.File[],
  ): Promise<ListingImagesResult> {
    const listing = await this.listings.findOne({ where: { id: listingId } });
    if (!listing) {
      throw new NotFoundException('Listing not found');
    }
    if (listing.sellerId !== sellerId) {
      throw new ForbiddenException('Only the seller can add photos to this listing');
    }
    if (!files || files.length === 0) {
      throw new BadRequestException('At least one image is required');
    }

    const existing = listing.images ?? [];
    if (existing.length + files.length > MAX_LISTING_IMAGES) {
      throw new BadRequestException(
        `A listing can have at most ${MAX_LISTING_IMAGES} images (${existing.length} already uploaded)`,
      );
    }

    const cids: string[] = [];
    for (const file of files) {
      const mimeType = assertListingImage(file);
      const stripped = stripImageMetadata(file.buffer, mimeType);
      cids.push(await this.ipfsService.upload(stripped));
    }

    listing.images = [...existing, ...cids];
    await this.listings.save(listing);

    return {
      images: listing.images,
      imageUrls: listing.images.map(imageGatewayUrl),
    };
  }
}
