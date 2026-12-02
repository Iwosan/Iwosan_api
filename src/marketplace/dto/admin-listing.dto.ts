import { Transform } from 'class-transformer';
import { IsEnum, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

/** Review state of a marketplace listing in the admin verification queue. */
export enum ListingReviewStatus {
  PENDING = 'pending',
  VERIFIED = 'verified',
  REJECTED = 'rejected',
}

export class AdminListingsQueryDto {
  /**
   * Filter by review state. `pending` is the verification backlog: listings
   * that no admin has approved or rejected yet.
   */
  @IsOptional()
  @Transform(({ value }): unknown => (typeof value === 'string' ? value.toLowerCase() : value))
  @IsEnum(ListingReviewStatus)
  status?: ListingReviewStatus;
}

export class RejectListingDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason: string;
}
