import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { MarketplaceOrder, MarketplaceOrderStatus } from './entities/marketplace-order.entity';
import { MarketplaceDisputesService } from './marketplace-disputes.service';

const BUYER = 'GBUYER';
const SELLER = 'GSELLER';
const ADMIN = 'GADMIN';

function makeOrder(overrides: Partial<MarketplaceOrder> = {}): MarketplaceOrder {
  return {
    id: 'order-uuid',
    onChainOrderId: '7',
    onChainListingId: '3',
    buyerAddress: BUYER,
    sellerAddress: SELLER,
    units: 2,
    amount: '300',
    currency: 'USDC',
    status: MarketplaceOrderStatus.ESCROWED,
    disputed: false,
    disputedAt: null,
    disputedBy: null,
    disputeDescription: null,
    evidenceCids: [],
    evidenceHash: null,
    disputeResolvedAt: null,
    disputeRelease: null,
    paymentStatus: 'unpaid' as MarketplaceOrder['paymentStatus'],
    paidAt: null,
    batchId: null,
    txHash: null,
    ledger: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function pdfFile(): Express.Multer.File {
  return {
    buffer: Buffer.from('%PDF-1.7 evidence'),
    mimetype: 'application/pdf',
    size: 18,
    originalname: 'receipt.pdf',
  } as Express.Multer.File;
}

describe('MarketplaceDisputesService', () => {
  let service: MarketplaceDisputesService;
  let orders: { findOne: jest.Mock; find: jest.Mock; save: jest.Mock };
  let users: { createQueryBuilder: jest.Mock };
  let ipfs: { upload: jest.Mock };
  let onChain: { buildResolveDisputeTransaction: jest.Mock };

  const mockUserAddress = (address: string | null) => {
    const builder = {
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue({ id: 'user-1', stellarPublicKey: address }),
    };
    users.createQueryBuilder.mockReturnValue(builder);
  };

  beforeEach(() => {
    orders = {
      findOne: jest.fn(),
      find: jest.fn(),
      save: jest.fn((order: MarketplaceOrder) => Promise.resolve(order)),
    };
    users = { createQueryBuilder: jest.fn() };
    let cid = 0;
    ipfs = { upload: jest.fn(() => Promise.resolve(`bafy-evidence-${++cid}`)) };
    onChain = {
      buildResolveDisputeTransaction: jest.fn(
        (order: MarketplaceOrder, admin: string, release: boolean) =>
          Promise.resolve({ orderId: order.id, xdr: 'AAAA', release }),
      ),
    };
    service = new MarketplaceDisputesService(
      orders as any,
      users as any,
      ipfs as any,
      onChain as any,
    );
  });

  describe('open', () => {
    it('stores the description and evidence and returns the evidence hash', async () => {
      orders.findOne.mockResolvedValueOnce(makeOrder());
      mockUserAddress(BUYER);

      const result = await service.open(
        'order-uuid',
        'user-1',
        {
          description: 'The oxygen concentrator arrived broken.',
        },
        [pdfFile()],
      );

      expect(ipfs.upload).toHaveBeenCalledTimes(1);
      expect(result.order.disputed).toBe(true);
      expect(result.order.disputedBy).toBe(BUYER);
      expect(result.order.evidenceCids).toEqual(['bafy-evidence-1']);
      expect(result.evidenceHash).toMatch(/^[0-9a-f]{64}$/);
      expect(result.order.evidenceHash).toBe(result.evidenceHash);
      expect(result.evidenceUrls).toEqual(['https://ipfs.io/ipfs/bafy-evidence-1']);
    });

    it('lets the seller open a dispute too', async () => {
      orders.findOne.mockResolvedValueOnce(makeOrder());
      mockUserAddress(SELLER);

      const result = await service.open('order-uuid', 'user-1', {
        description: 'Buyer will not confirm receipt.',
      });

      expect(result.order.disputedBy).toBe(SELLER);
    });

    it('refuses a caller who is not a party to the order', async () => {
      orders.findOne.mockResolvedValueOnce(makeOrder());
      mockUserAddress('GSTRANGER');

      await expect(
        service.open('order-uuid', 'user-1', { description: 'Not mine' }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('refuses an order whose escrow is already settled', async () => {
      orders.findOne.mockResolvedValueOnce(makeOrder({ status: MarketplaceOrderStatus.RELEASED }));
      mockUserAddress(BUYER);

      await expect(
        service.open('order-uuid', 'user-1', { description: 'Too late' }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('refuses a second dispute on the same order', async () => {
      orders.findOne.mockResolvedValueOnce(makeOrder({ disputed: true }));
      mockUserAddress(BUYER);

      await expect(
        service.open('order-uuid', 'user-1', { description: 'Again' }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects evidence that is not an image or a PDF', async () => {
      orders.findOne.mockResolvedValueOnce(makeOrder());
      mockUserAddress(BUYER);

      await expect(
        service.open('order-uuid', 'user-1', { description: 'Bad file' }, [
          {
            buffer: Buffer.from('#!/bin/sh'),
            mimetype: 'application/x-sh',
            size: 9,
            originalname: 'evil.sh',
          } as Express.Multer.File,
        ]),
      ).rejects.toBeTruthy();
      expect(ipfs.upload).not.toHaveBeenCalled();
    });

    it('returns 404 for an unknown order', async () => {
      orders.findOne.mockResolvedValueOnce(null);

      await expect(service.open('missing', 'user-1', { description: 'x' })).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('findQueue', () => {
    it('returns every dispute, or only open or resolved ones', async () => {
      const open = makeOrder({ id: 'open' });
      const resolved = makeOrder({
        id: 'resolved',
        status: MarketplaceOrderStatus.REFUNDED,
        disputeResolvedAt: new Date(),
      });
      orders.find.mockResolvedValue([open, resolved]);

      await expect(service.findQueue()).resolves.toHaveLength(2);
      await expect(service.findQueue('open')).resolves.toEqual([open]);
      await expect(service.findQueue('resolved')).resolves.toEqual([resolved]);
    });
  });

  describe('buildResolution', () => {
    it('builds the resolve_dispute transaction for the admin', async () => {
      const order = makeOrder({ disputed: true });
      orders.findOne.mockResolvedValueOnce(order);
      mockUserAddress(ADMIN);

      const result = await service.buildResolution('order-uuid', 'admin-1', true);

      expect(onChain.buildResolveDisputeTransaction).toHaveBeenCalledWith(order, ADMIN, true);
      expect(result.release).toBe(true);
    });

    it('refuses an order that is not disputed', async () => {
      orders.findOne.mockResolvedValueOnce(makeOrder());
      mockUserAddress(ADMIN);

      await expect(service.buildResolution('order-uuid', 'admin-1', true)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('refuses an order whose escrow is already settled', async () => {
      orders.findOne.mockResolvedValueOnce(
        makeOrder({ disputed: true, status: MarketplaceOrderStatus.RELEASED }),
      );
      mockUserAddress(ADMIN);

      await expect(service.buildResolution('order-uuid', 'admin-1', false)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(onChain.buildResolveDisputeTransaction).not.toHaveBeenCalled();
    });
  });
});
