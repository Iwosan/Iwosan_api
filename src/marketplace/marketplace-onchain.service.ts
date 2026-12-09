import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import * as StellarSdk from '@stellar/stellar-sdk';
import { createHash } from 'crypto';
import { Repository } from 'typeorm';
import { describeError } from '../common/utils/describe-error.util';
import { ListingKind, MarketplaceListing, TradeMode } from './entities/marketplace-listing.entity';
import { MarketplaceOrder } from './entities/marketplace-order.entity';

/** Contract enum variant names for each listing kind. */
const CONTRACT_KIND: Record<ListingKind, string> = {
  [ListingKind.EQUIPMENT]: 'Equipment',
  [ListingKind.ORTHODOX_DRUG]: 'OrthodoxDrug',
  [ListingKind.NATIVE_DRUG]: 'NativeDrug',
  [ListingKind.PERSONNEL]: 'Personnel',
};

/** Contract enum variant names for each trade mode. */
const CONTRACT_MODE: Record<TradeMode, string> = {
  [TradeMode.SALE]: 'Sale',
  [TradeMode.RENTAL]: 'Rental',
  [TradeMode.HIRE]: 'Hire',
};

const STROOPS_PER_UNIT = 10_000_000n;
const UNIT_PRICE_DECIMALS = 7;
const DEFAULT_POLL_INTERVAL_MS = 1_000;
const DEFAULT_SUBMISSION_TIMEOUT_MS = 30_000;

/** The unsigned `create_listing` envelope the seller has to sign. */
export interface CreateListingTransaction {
  listingId: string;
  /** Unsigned, prepared (simulated) transaction envelope. */
  xdr: string;
  /** SHA-256 of the canonical listing JSON, hex encoded. */
  detailsHash: string;
  networkPassphrase: string;
}

/** The unsigned `resolve_dispute` envelope the admin has to sign. */
export interface ResolveDisputeTransaction {
  orderId: string;
  onChainOrderId: string;
  release: boolean;
  /** Unsigned, prepared (simulated) transaction envelope. */
  xdr: string;
  networkPassphrase: string;
}

/** Result of a `create_listing` transaction that reached the ledger. */
export interface SubmittedListing {
  listingId: string;
  transactionHash: string;
  onChainListingId: string;
}

/** Fields of a listing that are committed to on-chain, in a fixed order. */
export interface CanonicalListingDetails {
  currency: string;
  description: string | null;
  kind: ListingKind;
  location: string | null;
  mode: TradeMode;
  regulatoryNumber: string | null;
  seller: string;
  stock: number;
  title: string;
  unitPrice: string;
}

/**
 * Canonical JSON for the off-chain listing details. Keys are always in the
 * same order, so the same listing always produces the same hash.
 */
export function canonicalListingJson(listing: MarketplaceListing): string {
  const details: CanonicalListingDetails = {
    currency: listing.currency,
    description: listing.description ?? null,
    kind: listing.kind,
    location: listing.location ?? null,
    mode: listing.mode,
    regulatoryNumber: listing.regulatoryNumber ?? null,
    seller: listing.sellerStellarAddress,
    stock: listing.stock,
    title: listing.title,
    unitPrice: listing.unitPrice,
  };
  return JSON.stringify(details);
}

/** `details_hash` stored by the contract: SHA-256 of the canonical JSON. */
export function listingDetailsHash(listing: MarketplaceListing): string {
  return createHash('sha256').update(canonicalListingJson(listing), 'utf8').digest('hex');
}

/** Decimal token amount (e.g. `20.5`) to the token's integer stroops. */
export function toStroops(amount: string): bigint {
  const value = (amount ?? '').trim();
  if (!new RegExp(`^\\d+(\\.\\d{1,${UNIT_PRICE_DECIMALS}})?$`).test(value)) {
    throw new BadRequestException(`unitPrice ${amount} is not a valid amount`);
  }
  const [whole, fraction = ''] = value.split('.');
  const stroops =
    BigInt(whole) * STROOPS_PER_UNIT + BigInt(fraction.padEnd(UNIT_PRICE_DECIMALS, '0'));
  if (stroops <= 0n) {
    throw new BadRequestException('unitPrice must be greater than zero');
  }
  return stroops;
}

/**
 * Bridges off-chain listings to the `iwosan-marketplace` contract.
 *
 * The seller's account is the transaction source, so the API builds a
 * simulated `create_listing` envelope for the seller to sign and then submits
 * it unchanged. The contract's returned listing id is only stored after the
 * transaction succeeds on the ledger.
 */
@Injectable()
export class MarketplaceOnChainService {
  private readonly logger = new Logger(MarketplaceOnChainService.name);
  private readonly server: StellarSdk.SorobanRpc.Server;
  private readonly horizon: StellarSdk.Horizon.Server;
  private readonly networkPassphrase: string;
  private readonly contractId: string;
  private readonly pollIntervalMs = DEFAULT_POLL_INTERVAL_MS;
  private readonly submissionTimeoutMs = DEFAULT_SUBMISSION_TIMEOUT_MS;

  constructor(
    private readonly config: ConfigService,
    @InjectRepository(MarketplaceListing)
    private readonly listings: Repository<MarketplaceListing>,
    @InjectRepository(MarketplaceOrder)
    private readonly orders: Repository<MarketplaceOrder>,
  ) {
    const isMainnet = this.config.get<string>('STELLAR_NETWORK', 'testnet') === 'mainnet';
    this.server = new StellarSdk.SorobanRpc.Server(
      this.config.get<string>(
        'SOROBAN_RPC_URL',
        isMainnet
          ? 'https://soroban-rpc.mainnet.stellar.gateway.fm'
          : 'https://soroban-testnet.stellar.org',
      ),
      { allowHttp: false },
    );
    this.horizon = new StellarSdk.Horizon.Server(
      this.config.get<string>(
        'STELLAR_HORIZON_URL',
        isMainnet ? 'https://horizon.stellar.org' : 'https://horizon-testnet.stellar.org',
      ),
      { allowHttp: false },
    );
    this.networkPassphrase = isMainnet ? StellarSdk.Networks.PUBLIC : StellarSdk.Networks.TESTNET;
    this.contractId = this.config.get<string>('STELLAR_MARKETPLACE_CONTRACT_ID', '');
  }

  /**
   * Build the unsigned `create_listing` transaction for a seller's listing.
   * Soroban simulation fills in the footprint and resource fee so the wallet
   * only has to add signatures.
   */
  async buildCreateListingTransaction(
    listingId: string,
    sellerId: string,
  ): Promise<CreateListingTransaction> {
    this.assertConfigured();
    const listing = await this.loadSellerListing(listingId, sellerId);
    if (listing.onChainListingId) {
      throw new ConflictException('Listing is already registered on-chain');
    }

    const detailsHash = listingDetailsHash(listing);
    const sourceAccount = await this.loadSellerAccount(listing.sellerStellarAddress);
    const transaction = new StellarSdk.TransactionBuilder(sourceAccount, {
      fee: StellarSdk.BASE_FEE,
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(
        new StellarSdk.Contract(this.contractId).call(
          'create_listing',
          ...this.createListingArgs(listing, detailsHash),
        ),
      )
      .setTimeout(60)
      .build();

    let simulation: StellarSdk.SorobanRpc.Api.SimulateTransactionResponse;
    try {
      simulation = await this.server.simulateTransaction(transaction);
    } catch (error: unknown) {
      this.logger.warn(`create_listing simulation request failed: ${describeError(error)}`);
      throw new BadGatewayException('Unable to simulate the listing transaction');
    }

    if (StellarSdk.SorobanRpc.Api.isSimulationError(simulation)) {
      throw new BadRequestException(
        `The marketplace contract rejected the listing: ${simulation.error}`,
      );
    }

    const prepared = StellarSdk.SorobanRpc.assembleTransaction(transaction, simulation).build();
    return {
      listingId: listing.id,
      xdr: prepared.toXDR(),
      detailsHash,
      networkPassphrase: this.networkPassphrase,
    };
  }

  /**
   * Submit the seller-signed envelope. `onChainListingId` is written only after
   * the contract call succeeds, so a failed submission leaves it empty.
   */
  async submitCreateListingTransaction(
    listingId: string,
    sellerId: string,
    signedXdr: string,
  ): Promise<SubmittedListing> {
    this.assertConfigured();
    const listing = await this.loadSellerListing(listingId, sellerId);
    if (listing.onChainListingId) {
      throw new ConflictException('Listing is already registered on-chain');
    }

    const transaction = this.parseSignedTransaction(signedXdr, listing);
    const transactionHash = transaction.hash().toString('hex');

    let submission: StellarSdk.SorobanRpc.Api.SendTransactionResponse;
    try {
      submission = await this.server.sendTransaction(transaction);
    } catch (error: unknown) {
      this.logger.warn(`create_listing submission failed: ${describeError(error)}`);
      throw new BadGatewayException('Unable to submit the listing transaction');
    }

    if (submission.status === 'ERROR') {
      throw new BadRequestException('Soroban RPC rejected the listing transaction');
    }
    if (submission.status === 'TRY_AGAIN_LATER') {
      throw new BadGatewayException('Soroban RPC is busy; retry the listing submission');
    }

    const onChainListingId = await this.waitForCreateListing(submission.hash || transactionHash);

    listing.onChainListingId = onChainListingId;
    const saved = await this.listings.save(listing);
    if (!saved.onChainListingId) {
      throw new BadGatewayException('Unable to store the on-chain listing id');
    }

    return {
      listingId: listing.id,
      transactionHash,
      onChainListingId,
    };
  }

  /**
   * Build the unsigned `resolve_dispute` transaction for an admin. The admin's
   * Stellar account is the source, so the verification desk signs the payout.
   */
  async buildResolveDisputeTransaction(
    order: MarketplaceOrder,
    adminAddress: string,
    release: boolean,
  ): Promise<ResolveDisputeTransaction> {
    this.assertConfigured();
    const sourceAccount = await this.loadSellerAccount(adminAddress);
    const transaction = new StellarSdk.TransactionBuilder(sourceAccount, {
      fee: StellarSdk.BASE_FEE,
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(
        new StellarSdk.Contract(this.contractId).call(
          'resolve_dispute',
          StellarSdk.nativeToScVal(BigInt(order.onChainOrderId), { type: 'u64' }),
          StellarSdk.nativeToScVal(release),
        ),
      )
      .setTimeout(60)
      .build();

    let simulation: StellarSdk.SorobanRpc.Api.SimulateTransactionResponse;
    try {
      simulation = await this.server.simulateTransaction(transaction);
    } catch (error: unknown) {
      this.logger.warn(`resolve_dispute simulation request failed: ${describeError(error)}`);
      throw new BadGatewayException('Unable to simulate the dispute transaction');
    }

    if (StellarSdk.SorobanRpc.Api.isSimulationError(simulation)) {
      throw new BadRequestException(
        `The marketplace contract rejected the resolution: ${simulation.error}`,
      );
    }

    const prepared = StellarSdk.SorobanRpc.assembleTransaction(transaction, simulation).build();
    return {
      orderId: order.id,
      onChainOrderId: order.onChainOrderId,
      release,
      xdr: prepared.toXDR(),
      networkPassphrase: this.networkPassphrase,
    };
  }

  private async loadSellerListing(id: string, sellerId: string): Promise<MarketplaceListing> {
    const listing = await this.listings.findOne({ where: { id } });
    if (!listing) {
      throw new NotFoundException('Listing not found');
    }
    if (listing.sellerId !== sellerId) {
      throw new ForbiddenException('Only the seller can register this listing on-chain');
    }
    return listing;
  }

  private async loadSellerAccount(address: string): Promise<StellarSdk.Account> {
    try {
      return await this.horizon.loadAccount(address);
    } catch (error: unknown) {
      this.logger.warn(`Unable to load seller account ${address}: ${describeError(error)}`);
      throw new BadRequestException(
        'The seller Stellar account is not available on the configured network',
      );
    }
  }

  private createListingArgs(
    listing: MarketplaceListing,
    detailsHash: string,
  ): StellarSdk.xdr.ScVal[] {
    return [
      new StellarSdk.Address(listing.sellerStellarAddress).toScVal(),
      StellarSdk.xdr.ScVal.scvVec([StellarSdk.xdr.ScVal.scvSymbol(CONTRACT_KIND[listing.kind])]),
      StellarSdk.xdr.ScVal.scvVec([StellarSdk.xdr.ScVal.scvSymbol(CONTRACT_MODE[listing.mode])]),
      StellarSdk.nativeToScVal(listing.title, { type: 'string' }),
      StellarSdk.xdr.ScVal.scvBytes(Buffer.from(detailsHash, 'hex')),
      StellarSdk.nativeToScVal(toStroops(listing.unitPrice), { type: 'i128' }),
      StellarSdk.nativeToScVal(listing.stock ?? 0, { type: 'u32' }),
    ];
  }

  /** Reject envelopes that do not call `create_listing` for this seller. */
  private parseSignedTransaction(
    signedXdr: string,
    listing: MarketplaceListing,
  ): StellarSdk.Transaction {
    let parsed: StellarSdk.Transaction | StellarSdk.FeeBumpTransaction;
    try {
      parsed = StellarSdk.TransactionBuilder.fromXDR(signedXdr, this.networkPassphrase);
    } catch {
      throw new BadRequestException('signedXdr is not a valid Stellar transaction envelope');
    }
    if (parsed instanceof StellarSdk.FeeBumpTransaction) {
      throw new BadRequestException('Fee-bump envelopes are not supported');
    }

    const transaction = parsed;
    if (transaction.source !== listing.sellerStellarAddress) {
      throw new BadRequestException('signedXdr was not built for the seller of this listing');
    }

    const operation = transaction.operations[0];
    if (transaction.operations.length !== 1 || operation?.type !== 'invokeHostFunction') {
      throw new BadRequestException('signedXdr must contain a single contract invocation');
    }

    const hostFunction = operation.func;
    if (hostFunction.switch().name !== 'hostFunctionTypeInvokeContract') {
      throw new BadRequestException('signedXdr must invoke a contract function');
    }
    const invocation = hostFunction.invokeContract();
    const expectedContract = StellarSdk.Address.fromString(this.contractId)
      .toScAddress()
      .toXDR('hex');
    if (
      invocation.contractAddress().toXDR('hex') !== expectedContract ||
      invocation.functionName().toString() !== 'create_listing'
    ) {
      throw new BadRequestException(
        'signedXdr does not call create_listing on the marketplace contract',
      );
    }

    return transaction;
  }

  /** Poll Soroban RPC until the transaction is applied, then read the new id. */
  private async waitForCreateListing(transactionHash: string): Promise<string> {
    const deadline = Date.now() + this.submissionTimeoutMs;
    let response = await this.getTransaction(transactionHash);

    while (
      response.status === StellarSdk.SorobanRpc.Api.GetTransactionStatus.NOT_FOUND &&
      Date.now() < deadline
    ) {
      await new Promise((resolve) => setTimeout(resolve, this.pollIntervalMs));
      response = await this.getTransaction(transactionHash);
    }

    if (response.status === StellarSdk.SorobanRpc.Api.GetTransactionStatus.FAILED) {
      throw new BadRequestException(`Transaction ${transactionHash} failed on-chain`);
    }
    if (response.status !== StellarSdk.SorobanRpc.Api.GetTransactionStatus.SUCCESS) {
      throw new BadGatewayException(
        `Transaction ${transactionHash} was not confirmed before the timeout`,
      );
    }

    const returnValue = response.returnValue;
    if (!returnValue) {
      throw new BadGatewayException('The create_listing call did not return a listing id');
    }
    const listingId = StellarSdk.scValToNative(returnValue) as bigint | number | string;
    return String(listingId);
  }

  private async getTransaction(
    transactionHash: string,
  ): Promise<StellarSdk.SorobanRpc.Api.GetTransactionResponse> {
    try {
      return await this.server.getTransaction(transactionHash);
    } catch (error: unknown) {
      this.logger.warn(`Unable to read transaction ${transactionHash}: ${describeError(error)}`);
      throw new BadGatewayException('Unable to read the listing transaction status');
    }
  }

  private assertConfigured(): void {
    if (!this.contractId) {
      throw new ServiceUnavailableException('Marketplace contract is not configured');
    }
  }
}
