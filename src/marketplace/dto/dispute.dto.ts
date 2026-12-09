import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class OpenDisputeDto {
  /** What went wrong, as told to the Iwosan verification desk. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  description: string;
}

export class ResolveDisputeDto {
  /** `true` pays the seller, `false` refunds the buyer. */
  @IsBoolean()
  release: boolean;
}

export class ListDisputesQueryDto {
  /** Only open disputes (still escrowed) or only resolved ones. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.toLowerCase() : value,
  )
  @IsIn(['open', 'resolved'])
  status?: 'open' | 'resolved';
}
