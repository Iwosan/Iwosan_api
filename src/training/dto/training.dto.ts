import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayNotEmpty, IsArray, IsEnum, IsInt, IsOptional, Min } from 'class-validator';
import { TrainingTrack } from '../training-catalog';

export class ListCoursesQueryDto {
  @ApiPropertyOptional({ enum: TrainingTrack })
  @IsOptional()
  @IsEnum(TrainingTrack)
  track?: TrainingTrack;
}

export class SubmitAttemptDto {
  @ApiProperty({
    type: [Number],
    description: 'Selected option index for each question, in quiz order',
  })
  @IsArray()
  @ArrayNotEmpty()
  @IsInt({ each: true })
  @Min(0, { each: true })
  answers: number[];
}
