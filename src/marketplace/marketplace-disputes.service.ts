import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash } from 'crypto';
import { Repository } from 'typeorm';
import { User } from '../auth/entities/user.entity';
import { IpfsService } from '../records/services/ipfs.service';
import { OpenDisputeDto } from './dto/dispute.dto';
import { MarketplaceOrder, MarketplaceOrderStatus } from './entities/marketplace-order.entity';
import {
  MarketplaceOnChainService,
  ResolveDisputeTransaction,
} from './marketplace-onchain.service';

export const MAX_DISPUTE_EVIDENCE_FILES = 5;
export const MAX_DISPUTE_EVIDENCE_BYTES = 10 * 1024 * 1024;

const EVIDENCE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

/** Public gateway URL for an evidence CID. */
function evidenceUrl(cid: string): string {
  const gateway = (process.env.IPFS_GATEWAY || 'https://ipfs.io/ipfs').replace(/\/+$/, '');
  return `${gateway}/${cid}`;
}

export interface DisputeResult {
  order: MarketplaceOrder;
  /** SHA-256 of the evidence manifest: the `evidence_hash` contract argument. */
  evidenceHash: string;
  evidenceUrls: string[];
}

/**
 * Buyer/seller disputes for escrowed marketplace orders.
 *
 * Opening a dispute stores the description and evidence on IPFS and hashes the
 * manifest so the parties can call the contract with the same `evidence_hash`.
 * The verification desk reads the queue and builds the `resolve_dispute`
 * transaction for its own wallet to sign.
 */
@Injectable()
export class MarketplaceDisputesService {
  constructor(
    @InjectRepository(MarketplaceOrder)
    private readonly orders: Repository<MarketplaceOrder>,
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly ipfsService: IpfsService,
    private readonly onChainService: MarketplaceOnChainService,
  ) {}

  /**
   * Open a dispute on an escrowed order. Either party may do so; the first
   * dispute wins, later ones are refused so the evidence stays intact.
   */
  async open(
    orderId: string,
    userId: string,
    dto: OpenDisputeDto,
    files: Express.Multer.File[] = [],
  ): Promise<DisputeResult> {
    const order = await this.orders.findOne({
      where: { id: orderId },
      relations: { listing: true },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }

    const address = await this.stellarAddressFor(userId);
    if (!address || (address !== order.buyerAddress && address !== order.sellerAddress)) {
      throw new ForbiddenException('Only the buyer or seller can dispute this order');
    }
    if (order.status !== MarketplaceOrderStatus.ESCROWED) {
      throw new BadRequestException('Only an escrowed order can be disputed');
    }
    if (order.disputed) {
      throw new BadRequestException('This order already has a dispute');
    }
    if (files.length > MAX_DISPUTE_EVIDENCE_FILES) {
      throw new BadRequestException(
        `At most ${MAX_DISPUTE_EVIDENCE_FILES} evidence files are allowed`,
      );
    }

    const evidenceCids: string[] = [];
    for (const file of files) {
      this.assertEvidenceFile(file);
      evidenceCids.push(await this.ipfsService.upload(file.buffer));
    }

    const evidenceHash = this.hashEvidence(order.id, dto.description, evidenceCids);

    order.disputed = true;
    order.disputedAt = new Date();
    order.disputedBy = address;
    order.disputeDescription = dto.description;
    order.evidenceCids = evidenceCids;
    order.evidenceHash = evidenceHash;
    const saved = await this.orders.save(order);

    return {
      order: saved,
      evidenceHash,
      evidenceUrls: evidenceCids.map(evidenceUrl),
    };
  }

  /** The admin queue: disputes still escrowed (`open`) or already settled. */
  async findQueue(status?: 'open' | 'resolved'): Promise<MarketplaceOrder[]> {
    const disputes = await this.orders.find({
      where: { disputed: true },
      relations: { listing: true },
      order: { disputedAt: 'DESC' },
      take: 200,
    });
    if (!status) {
      return disputes;
    }
    const open = status === 'open';
    return disputes.filter((order) => (order.status === MarketplaceOrderStatus.ESCROWED) === open);
  }

  /** Build the unsigned `resolve_dispute` envelope for the admin's wallet. */
  async buildResolution(
    orderId: string,
    adminId: string,
    release: boolean,
  ): Promise<ResolveDisputeTransaction> {
    const order = await this.orders.findOne({ where: { id: orderId } });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    if (!order.disputed) {
      throw new BadRequestException('Order has no dispute to resolve');
    }
    if (order.status !== MarketplaceOrderStatus.ESCROWED) {
      throw new BadRequestException('The escrow for this order is already settled');
    }

    const adminAddress = await this.stellarAddressFor(adminId);
    if (!adminAddress) {
      throw new BadRequestException('The admin account has no Stellar address');
    }

    return this.onChainService.buildResolveDisputeTransaction(order, adminAddress, release);
  }

  /** Evidence files are documents or photos, not arbitrary uploads. */
  private assertEvidenceFile(file: Express.Multer.File): void {
    if (!file?.buffer) {
      throw new BadRequestException('No evidence file provided');
    }
    if (file.size > MAX_DISPUTE_EVIDENCE_BYTES) {
      throw new BadRequestException(
        `Each evidence file must be at most ${MAX_DISPUTE_EVIDENCE_BYTES / (1024 * 1024)} MB`,
      );
    }
    const mimeType = file.mimetype;
    const isPdf =
      mimeType === 'application/pdf' && file.buffer.subarray(0, 4).toString('latin1') === '%PDF';
    if (isPdf) {
      return;
    }
    if (!EVIDENCE_MIME_TYPES.includes(mimeType)) {
      throw new UnsupportedMediaTypeException('Evidence must be a JPEG, PNG, WebP image or a PDF');
    }
  }

  /**
   * Canonical evidence manifest. Hashing the order, description and CIDs (in
   * upload order) makes `evidence_hash` verifiable by the other party.
   */
  private hashEvidence(orderId: string, description: string, cids: string[]): string {
    return createHash('sha256')
      .update(JSON.stringify({ orderId, description, evidence: cids }), 'utf8')
      .digest('hex');
  }

  /** Stellar keys are excluded by default, so load the column explicitly. */
  private async stellarAddressFor(userId: string): Promise<string | null> {
    const user = await this.users
      .createQueryBuilder('user')
      .addSelect('user.stellarPublicKey')
      .where('user.id = :userId', { userId })
      .getOne();

    if (!user) {
      throw new NotFoundException('Authenticated user not found');
    }
    return user.stellarPublicKey || null;
  }
}
