import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** One quiz attempt by a user, graded on the server. */
@Entity('training_attempts')
export class TrainingAttempt {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  userId: string;

  @Index()
  @Column()
  courseId: string;

  /** Score out of 100. */
  @Column({ type: 'int' })
  score: number;

  @Column()
  passed: boolean;

  /** Selected option index for each question, in quiz order. */
  @Column({ type: 'jsonb' })
  answers: number[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
