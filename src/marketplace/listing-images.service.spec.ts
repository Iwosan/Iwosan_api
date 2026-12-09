import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { MarketplaceListing } from './entities/marketplace-listing.entity';
import { ListingImagesService } from './listing-images.service';

const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0]); // enough for the magic-byte check
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** A minimal JPEG whose APP1 segment carries an EXIF block. */
function jpegWithExif(): Buffer {
  const exif = Buffer.concat([
    Buffer.from('Exif\0\0', 'latin1'),
    Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00]),
  ]);
  const length = Buffer.allocUnsafe(2);
  length.writeUInt16BE(exif.length + 2, 0);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    Buffer.from([0xff, 0xe1]),
    length,
    exif,
    Buffer.from([0xff, 0xd9]),
  ]);
}

function file(buffer: Buffer, mimetype = 'image/jpeg'): Express.Multer.File {
  return {
    buffer,
    mimetype,
    size: buffer.length,
    originalname: 'photo',
  } as Express.Multer.File;
}

function makeListing(overrides: Partial<MarketplaceListing> = {}): MarketplaceListing {
  return {
    id: 'listing-uuid',
    sellerId: 'seller-user-id',
    images: [],
    ...overrides,
  } as MarketplaceListing;
}

describe('ListingImagesService', () => {
  let service: ListingImagesService;
  let listings: { findOne: jest.Mock; save: jest.Mock };
  let ipfs: { upload: jest.Mock };

  beforeEach(() => {
    listings = {
      findOne: jest.fn().mockResolvedValue(makeListing()),
      save: jest.fn((listing: MarketplaceListing) => Promise.resolve(listing)),
    };
    let cid = 0;
    ipfs = {
      upload: jest.fn(() => Promise.resolve(`bafy-cid-${++cid}`)),
    };
    service = new ListingImagesService(listings as any, ipfs as any);
  });

  it('uploads photos for the seller and returns gateway URLs', async () => {
    const result = await service.upload('listing-uuid', 'seller-user-id', [
      file(JPG),
      file(PNG, 'image/png'),
    ]);

    expect(ipfs.upload).toHaveBeenCalledTimes(2);
    expect(result.images).toEqual(['bafy-cid-1', 'bafy-cid-2']);
    expect(result.imageUrls).toEqual([
      'https://ipfs.io/ipfs/bafy-cid-1',
      'https://ipfs.io/ipfs/bafy-cid-2',
    ]);
    expect(listings.save).toHaveBeenCalledWith(
      expect.objectContaining({ images: ['bafy-cid-1', 'bafy-cid-2'] }),
    );
  });

  it('keeps photos that were already uploaded', async () => {
    listings.findOne.mockResolvedValueOnce(makeListing({ images: ['bafy-old'] }));

    const result = await service.upload('listing-uuid', 'seller-user-id', [file(JPG)]);

    expect(result.images).toEqual(['bafy-old', 'bafy-cid-1']);
  });

  it('strips EXIF metadata before uploading', async () => {
    await service.upload('listing-uuid', 'seller-user-id', [file(jpegWithExif())]);

    const calls = ipfs.upload.mock.calls as unknown as [[Buffer]];
    const uploaded = calls[0][0];
    expect(uploaded.toString('latin1')).not.toContain('Exif');
  });

  it('rejects a file that is not an image', async () => {
    const text = Buffer.from('not an image at all');

    await expect(
      service.upload('listing-uuid', 'seller-user-id', [file(text, 'text/plain')]),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(ipfs.upload).not.toHaveBeenCalled();
  });

  it('rejects an image whose content does not match its declared type', async () => {
    await expect(
      service.upload('listing-uuid', 'seller-user-id', [file(PNG, 'image/jpeg')]),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('enforces the five-image limit across uploads', async () => {
    listings.findOne.mockResolvedValueOnce(makeListing({ images: ['a', 'b', 'c', 'd'] }));

    await expect(
      service.upload('listing-uuid', 'seller-user-id', [file(JPG), file(JPG)]),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(ipfs.upload).not.toHaveBeenCalled();
  });

  it('rejects an empty upload', async () => {
    await expect(service.upload('listing-uuid', 'seller-user-id', [])).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('only lets the seller add photos', async () => {
    await expect(
      service.upload('listing-uuid', 'someone-else', [file(JPG)]),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(ipfs.upload).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown listing', async () => {
    listings.findOne.mockResolvedValueOnce(null);

    await expect(service.upload('missing', 'seller-user-id', [file(JPG)])).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
