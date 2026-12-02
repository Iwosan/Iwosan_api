import { NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { NotificationsService } from '../notifications/services/notifications.service';
import { ListingReviewStatus } from './dto/admin-listing.dto';
import { ListingKind, MarketplaceListing, TradeMode } from './entities/marketplace-listing.entity';
import { MarketplaceReviewsService } from './marketplace-reviews.service';
import { MarketplaceService } from './marketplace.service';

function makeListing(overrides: Partial<MarketplaceListing> = {}): MarketplaceListing {
  return {
    id: 'listing-uuid',
    sellerId: 'seller-uuid',
    sellerStellarAddress: 'GSELLER123',
    kind: ListingKind.ORTHODOX_DRUG,
    mode: TradeMode.SALE,
    title: 'Amoxicillin 500mg',
    description: 'Sealed packs',
    unitPrice: '20',
    currency: 'USDC',
    stock: 10,
    location: 'Lagos',
    regulatoryNumber: 'NAFDAC-123',
    onChainListingId: '3',
    verified: false,
    rejectionReason: null,
    reviewedBy: null,
    active: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe('MarketplaceService admin verification queue', () => {
  const repo = {
    create: jest.fn(),
    save: jest.fn(),
    find: jest.fn(),
    findOne: jest.fn(),
  };
  const reviews = { ratingsFor: jest.fn() };
  const notifications = { sendProviderEmailNotification: jest.fn() };

  let service: MarketplaceService;

  function lastFindOptions(): { where: Record<string, unknown> } {
    const calls = repo.find.mock.calls as unknown as [{ where: Record<string, unknown> }][];
    return calls[calls.length - 1][0];
  }

  beforeEach(() => {
    jest.resetAllMocks();
    reviews.ratingsFor.mockResolvedValue(new Map());
    notifications.sendProviderEmailNotification.mockResolvedValue(undefined);
    service = new MarketplaceService(
      repo as unknown as Repository<MarketplaceListing>,
      reviews as unknown as MarketplaceReviewsService,
      notifications as unknown as NotificationsService,
    );
  });

  it('returns only undecided listings for status=pending', async () => {
    repo.find.mockResolvedValue([makeListing()]);

    await service.findForAdmin({ status: ListingReviewStatus.PENDING });

    const options = lastFindOptions();
    expect(options.where.verified).toBe(false);
    expect(options.where.rejectionReason).toBeDefined();
  });

  it('filters rejected listings by rejection reason', async () => {
    repo.find.mockResolvedValue([]);

    await service.findForAdmin({ status: ListingReviewStatus.REJECTED });

    const options = lastFindOptions();
    expect(options.where.rejectionReason).toBeDefined();
    expect(options.where).not.toHaveProperty('verified');
  });

  it('returns every listing when no status is given', async () => {
    repo.find.mockResolvedValue([]);

    await service.findForAdmin({});

    expect(lastFindOptions().where).toEqual({});
  });

  it('approves a listing, records the reviewer and notifies the seller', async () => {
    const listing = makeListing({ rejectionReason: 'Blurry NAFDAC photo' });
    repo.findOne.mockResolvedValue(listing);
    repo.save.mockImplementation((value) => Promise.resolve(value as MarketplaceListing));

    const saved = await service.verify(listing.id, 'admin-1');

    expect(saved.verified).toBe(true);
    expect(saved.rejectionReason).toBeNull();
    expect(saved.reviewedBy).toBe('admin-1');
    expect(notifications.sendProviderEmailNotification).toHaveBeenCalledWith(
      listing.sellerId,
      expect.stringContaining('approved'),
      expect.stringContaining(listing.title),
    );
  });

  it('rejects a listing with a reason and tells the seller why', async () => {
    const listing = makeListing();
    repo.findOne.mockResolvedValue(listing);
    repo.save.mockImplementation((value) => Promise.resolve(value as MarketplaceListing));

    const saved = await service.reject(listing.id, 'admin-2', 'Licence expired');

    expect(saved.verified).toBe(false);
    expect(saved.rejectionReason).toBe('Licence expired');
    expect(saved.reviewedBy).toBe('admin-2');
    expect(notifications.sendProviderEmailNotification).toHaveBeenCalledWith(
      listing.sellerId,
      expect.stringContaining('not approved'),
      expect.stringContaining('Licence expired'),
    );
  });

  it('still saves the review when the seller cannot be notified', async () => {
    const listing = makeListing();
    repo.findOne.mockResolvedValue(listing);
    repo.save.mockImplementation((value) => Promise.resolve(value as MarketplaceListing));
    notifications.sendProviderEmailNotification.mockRejectedValue(new Error('mail down'));

    await expect(service.reject(listing.id, 'admin-2', 'Missing number')).resolves.toMatchObject({
      rejectionReason: 'Missing number',
    });
  });

  it('throws when reviewing a listing that does not exist', async () => {
    repo.findOne.mockResolvedValue(null);

    await expect(service.verify('missing', 'admin-1')).rejects.toBeInstanceOf(NotFoundException);
  });
});
