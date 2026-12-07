import { IsNotEmpty, IsString } from 'class-validator';

export class SubmitListingOnChainDto {
  /** Base64 transaction envelope signed by the seller. */
  @IsString()
  @IsNotEmpty()
  signedXdr: string;
}
