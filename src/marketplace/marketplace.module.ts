import { Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../auth/entities/user.entity';
import { NotificationsModule } from '../notifications/notifications.module';
import { IpfsService } from '../records/services/ipfs.service';
import { MarketplaceListing } from './entities/marketplace-listing.entity';
import { MarketplaceOrder } from './entities/marketplace-order.entity';
import { MarketplaceReview } from './entities/marketplace-review.entity';
import { ListingImagesService } from './listing-images.service';
import { MarketplaceContractReader } from './marketplace-contract.reader';
import { MarketplaceDisputesService } from './marketplace-disputes.service';
import {
  MarketplaceAdminDisputesController,
  MarketplaceDisputesController,
} from './marketplace-disputes.controller';
import { MarketplaceOrdersController } from './marketplace-orders.controller';
import { MarketplaceOrdersService } from './marketplace-orders.service';
import { MarketplaceQuotesController } from './marketplace-quotes.controller';
import { MarketplaceQuotesService } from './marketplace-quotes.service';
import { MarketplaceReviewsService } from './marketplace-reviews.service';
import { MarketplaceAdminController } from './marketplace-admin.controller';
import { MarketplaceController } from './marketplace.controller';
import { MarketplaceOnChainService } from './marketplace-onchain.service';
import { MarketplaceService } from './marketplace.service';
import { PriceService } from './price.service';
import { ReflectorOracleClient } from './reflector-oracle.client';

@Module({
  imports: [
    TypeOrmModule.forFeature([MarketplaceListing, MarketplaceOrder, MarketplaceReview, User]),
    HttpModule.register({ timeout: 10000, maxRedirects: 5 }),
    NotificationsModule,
  ],
  controllers: [
    MarketplaceController,
    MarketplaceAdminController,
    MarketplaceDisputesController,
    MarketplaceAdminDisputesController,
    MarketplaceQuotesController,
    MarketplaceOrdersController,
  ],
  providers: [
    MarketplaceService,
    ListingImagesService,
    // The shared IPFS client, reused for listing photos.
    IpfsService,
    MarketplaceOnChainService,
    MarketplaceDisputesService,
    MarketplaceQuotesService,
    MarketplaceReviewsService,
    MarketplaceOrdersService,
    MarketplaceContractReader,
    PriceService,
    ReflectorOracleClient,
  ],
  exports: [
    MarketplaceService,
    MarketplaceOnChainService,
    MarketplaceQuotesService,
    MarketplaceReviewsService,
    MarketplaceOrdersService,
    MarketplaceContractReader,
    PriceService,
  ],
})
export class MarketplaceModule {}
