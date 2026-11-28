import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { TrainingTrack } from '../training-catalog';

/**
 * Certificate for passing a course. One per user and course; passing again
 * renews it (new score, issue and expiry dates).
 */
@Entity('training_certificates')
@Index(['userId', 'courseId'], { unique: true })
export class TrainingCertificate {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  userId: string;

  @Column()
  courseId: string;

  @Column({ type: 'varchar' })
  track: TrainingTrack;

  /** Name shown on the public certificate, e.g. "Ada O.". */
  @Column()
  holderName: string;

  /** Score out of 100. */
  @Column({ type: 'int' })
  score: number;

  @Column({ type: 'timestamptz' })
  issuedAt: Date;

  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
