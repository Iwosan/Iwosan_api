jest.unmock('@stellar/stellar-sdk');

import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as StellarSdk from '@stellar/stellar-sdk';
import { createHash } from 'crypto';
import { Repository } from 'typeorm';
import { ListingKind, MarketplaceListing, TradeMode } from './entities/marketplace-listing.entity';
import { MarketplaceOrder } from './entities/marketplace-order.entity';
import {
  canonicalListingJson,
  listingDetailsHash,
  MarketplaceOnChainService,
  toStroops,
} from './marketplace-onchain.service';

const CONTRACT_ID = StellarSdk.StrKey.encodeContract(Buffer.alloc(32, 7));

function makeListing(overrides: Partial<MarketplaceListing> = {}): MarketplaceListing {
  return {
    id: 'listing-uuid',
    sellerId: 'seller-uuid',
    sellerStellarAddress: StellarSdk.Keypair.random().publicKey(),
    kind: ListingKind.EQUIPMENT,
    mode: TradeMode.RENTAL,
    title: 'Ultrasound machine',
    description: 'Portable unit',
    unitPrice: '20.5',
    currency: 'USDC',
    stock: 0,
    location: 'Lagos',
    regulatoryNumber: null,
    onChainListingId: null,
    verified: true,
    rejectionReason: null,
    reviewedBy: null,
    active: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

/** Raw simulation shape returned by Soroban RPC before the SDK parses it. */
function simulationResponse() {
  return {
    latestLedger: 1,
    transactionData: new StellarSdk.SorobanDataBuilder().build().toXDR('base64'),
    minResourceFee: '0',
    cost: { cpuInsns: '0', memBytes: '0' },
    results: [
      {
        xdr: StellarSdk.nativeToScVal(42n, { type: 'u64' }).toXDR('base64'),
        auth: [],
      },
    ],
    events: [],
  };
}

describe('MarketplaceOnChainService', () => {
  const repo = {
    findOne: jest.fn(),
    save: jest.fn(),
  };
  const config = {
    get: (key: string, fallback?: string) => {
      if (key === 'STELLAR_MARKETPLACE_CONTRACT_ID') {
        return CONTRACT_ID;
      }
      if (key === 'STELLAR_NETWORK') {
        return 'testnet';
      }
      return fallback;
    },
  };

  let service: MarketplaceOnChainService;
  let server: {
    simulateTransaction: jest.Mock;
    sendTransaction: jest.Mock;
    getTransaction: jest.Mock;
  };
  let horizon: { loadAccount: jest.Mock };

  function buildSignedEnvelope(listing: MarketplaceListing, contractId = CONTRACT_ID): string {
    const transaction = new StellarSdk.TransactionBuilder(
      new StellarSdk.Account(listing.sellerStellarAddress, '1'),
      { fee: StellarSdk.BASE_FEE, networkPassphrase: StellarSdk.Networks.TESTNET },
    )
      .addOperation(new StellarSdk.Contract(contractId).call('create_listing'))
      .setTimeout(30)
      .build();
    return transaction.toXDR();
  }

  beforeEach(() => {
    jest.resetAllMocks();
    server = {
      simulateTransaction: jest.fn().mockResolvedValue(simulationResponse()),
      sendTransaction: jest.fn().mockResolvedValue({ status: 'PENDING', hash: 'abc123' }),
      getTransaction: jest.fn().mockResolvedValue({
        status: StellarSdk.SorobanRpc.Api.GetTransactionStatus.SUCCESS,
        returnValue: StellarSdk.nativeToScVal(42n, { type: 'u64' }),
      }),
    };
    horizon = {
      loadAccount: jest
        .fn()
        .mockResolvedValue(new StellarSdk.Account(StellarSdk.Keypair.random().publicKey(), '1')),
    };
    repo.save.mockImplementation((value: MarketplaceListing) => Promise.resolve(value));

    service = new MarketplaceOnChainService(
      config as unknown as ConfigService,
      repo as unknown as Repository<MarketplaceListing>,
      { findOne: jest.fn(), save: jest.fn() } as unknown as Repository<MarketplaceOrder>,
    );
    Object.assign(service, { server, horizon });
  });

  describe('canonical details hash', () => {
    it('hashes a stable, alphabetically ordered JSON document', () => {
      const listing = makeListing();
      const json = canonicalListingJson(listing);

      expect(json).toBe(
        JSON.stringify({
          currency: 'USDC',
          description: 'Portable unit',
          kind: ListingKind.EQUIPMENT,
          location: 'Lagos',
          mode: TradeMode.RENTAL,
          regulatoryNumber: null,
          seller: listing.sellerStellarAddress,
          stock: 0,
          title: 'Ultrasound machine',
          unitPrice: '20.5',
        }),
      );
      expect(listingDetailsHash(listing)).toBe(
        createHash('sha256').update(json, 'utf8').digest('hex'),
      );
    });

    it('does not change when the same listing is hashed again', () => {
      const listing = makeListing();
      expect(listingDetailsHash(listing)).toBe(listingDetailsHash(makeListing(listing)));
    });
  });

  describe('toStroops', () => {
    it('converts decimal token amounts to stroops', () => {
      expect(toStroops('20.5')).toBe(205_000_000n);
      expect(toStroops('0.0000001')).toBe(1n);
    });

    it('rejects zero and over-precise amounts', () => {
      expect(() => toStroops('0')).toThrow(BadRequestException);
      expect(() => toStroops('1.12345678')).toThrow(BadRequestException);
      expect(() => toStroops('abc')).toThrow(BadRequestException);
    });
  });

  describe('buildCreateListingTransaction', () => {
    it('returns a simulated envelope committing the details hash', async () => {
      const listing = makeListing();
      repo.findOne.mockResolvedValue(listing);
      horizon.loadAccount.mockResolvedValue(
        new StellarSdk.Account(listing.sellerStellarAddress, '1'),
      );

      const result = await service.buildCreateListingTransaction(listing.id, listing.sellerId);

      expect(result.listingId).toBe(listing.id);
      expect(result.detailsHash).toBe(listingDetailsHash(listing));
      expect(result.networkPassphrase).toBe(StellarSdk.Networks.TESTNET);
      expect(server.simulateTransaction).toHaveBeenCalledTimes(1);
      expect(horizon.loadAccount).toHaveBeenCalledWith(listing.sellerStellarAddress);

      const envelope = StellarSdk.TransactionBuilder.fromXDR(
        result.xdr,
        StellarSdk.Networks.TESTNET,
      ) as StellarSdk.Transaction;
      const operation = envelope.operations[0] as StellarSdk.Operation.InvokeHostFunction;
      const invocation = operation.func.invokeContract();
      const args = invocation.args().map((arg): unknown => StellarSdk.scValToNative(arg));

      expect(invocation.functionName().toString()).toBe('create_listing');
      expect(args).toEqual([
        listing.sellerStellarAddress,
        ['Equipment'],
        ['Rental'],
        'Ultrasound machine',
        Buffer.from(result.detailsHash, 'hex'),
        205_000_000n,
        0,
      ]);
      expect(operation.auth ?? []).toHaveLength(0);
    });

    it('rejects listings owned by another seller', async () => {
      repo.findOne.mockResolvedValue(makeListing());

      await expect(
        service.buildCreateListingTransaction('listing-uuid', 'someone-else'),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('rejects unknown listings', async () => {
      repo.findOne.mockResolvedValue(null);

      await expect(
        service.buildCreateListingTransaction('missing', 'seller-uuid'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('refuses to register a listing twice', async () => {
      repo.findOne.mockResolvedValue(makeListing({ onChainListingId: '3' }));

      await expect(
        service.buildCreateListingTransaction('listing-uuid', 'seller-uuid'),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('fails when the seller account is not funded', async () => {
      repo.findOne.mockResolvedValue(makeListing());
      horizon.loadAccount.mockRejectedValue(new Error('Account not found'));

      await expect(
        service.buildCreateListingTransaction('listing-uuid', 'seller-uuid'),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('fails when the contract simulation rejects the listing', async () => {
      repo.findOne.mockResolvedValue(makeListing());
      server.simulateTransaction.mockResolvedValue({ error: 'host invocation failed' });

      await expect(
        service.buildCreateListingTransaction('listing-uuid', 'seller-uuid'),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('requires a configured marketplace contract', async () => {
      Object.assign(service, { contractId: '' });

      await expect(
        service.buildCreateListingTransaction('listing-uuid', 'seller-uuid'),
      ).rejects.toBeInstanceOf(ServiceUnavailableException);
    });
  });

  describe('submitCreateListingTransaction', () => {
    it('stores the listing id returned by a successful create_listing call', async () => {
      const listing = makeListing();
      repo.findOne.mockResolvedValue(listing);

      const result = await service.submitCreateListingTransaction(
        listing.id,
        listing.sellerId,
        buildSignedEnvelope(listing),
      );

      expect(result.onChainListingId).toBe('42');
      expect(listing.onChainListingId).toBe('42');
      expect(repo.save).toHaveBeenCalledWith(listing);
      expect(server.sendTransaction).toHaveBeenCalledTimes(1);
    });

    it('leaves onChainListingId empty when the transaction fails on-chain', async () => {
      const listing = makeListing();
      repo.findOne.mockResolvedValue(listing);
      server.getTransaction.mockResolvedValue({
        status: StellarSdk.SorobanRpc.Api.GetTransactionStatus.FAILED,
      });

      await expect(
        service.submitCreateListingTransaction(
          listing.id,
          listing.sellerId,
          buildSignedEnvelope(listing),
        ),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(listing.onChainListingId).toBeNull();
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('leaves onChainListingId empty when Soroban RPC rejects the submission', async () => {
      const listing = makeListing();
      repo.findOne.mockResolvedValue(listing);
      server.sendTransaction.mockResolvedValue({ status: 'ERROR', hash: 'abc123' });

      await expect(
        service.submitCreateListingTransaction(
          listing.id,
          listing.sellerId,
          buildSignedEnvelope(listing),
        ),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(listing.onChainListingId).toBeNull();
      expect(server.getTransaction).not.toHaveBeenCalled();
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('rejects an envelope that does not invoke create_listing', async () => {
      const listing = makeListing();
      repo.findOne.mockResolvedValue(listing);
      const transaction = new StellarSdk.TransactionBuilder(
        new StellarSdk.Account(listing.sellerStellarAddress, '1'),
        { fee: StellarSdk.BASE_FEE, networkPassphrase: StellarSdk.Networks.TESTNET },
      )
        .addOperation(new StellarSdk.Contract(CONTRACT_ID).call('get_listing'))
        .setTimeout(30)
        .build();

      await expect(
        service.submitCreateListingTransaction(listing.id, listing.sellerId, transaction.toXDR()),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects an envelope for a different contract', async () => {
      const listing = makeListing();
      repo.findOne.mockResolvedValue(listing);
      const otherContract = StellarSdk.StrKey.encodeContract(Buffer.alloc(32, 9));

      await expect(
        service.submitCreateListingTransaction(
          listing.id,
          listing.sellerId,
          buildSignedEnvelope(listing, otherContract),
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects malformed signed XDR', async () => {
      const listing = makeListing();
      repo.findOne.mockResolvedValue(listing);

      await expect(
        service.submitCreateListingTransaction(listing.id, listing.sellerId, 'not-an-envelope'),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects a signed envelope whose source is a different account', async () => {
      const listing = makeListing();
      repo.findOne.mockResolvedValue(listing);
      const other = StellarSdk.Keypair.random();
      const transaction = new StellarSdk.TransactionBuilder(
        new StellarSdk.Account(other.publicKey(), '1'),
        { fee: StellarSdk.BASE_FEE, networkPassphrase: StellarSdk.Networks.TESTNET },
      )
        .addOperation(new StellarSdk.Contract(CONTRACT_ID).call('create_listing'))
        .setTimeout(30)
        .build();

      await expect(
        service.submitCreateListingTransaction(listing.id, listing.sellerId, transaction.toXDR()),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('fails when the listing id is never confirmed', async () => {
      const listing = makeListing();
      repo.findOne.mockResolvedValue(listing);
      server.getTransaction.mockResolvedValue({
        status: StellarSdk.SorobanRpc.Api.GetTransactionStatus.SUCCESS,
      });

      await expect(
        service.submitCreateListingTransaction(
          listing.id,
          listing.sellerId,
          buildSignedEnvelope(listing),
        ),
      ).rejects.toBeInstanceOf(BadGatewayException);
      expect(repo.save).not.toHaveBeenCalled();
    });
  });
});
