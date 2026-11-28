import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../auth/entities/user.entity';
import { TrainingAttempt } from './entities/training-attempt.entity';
import { TrainingCertificate } from './entities/training-certificate.entity';
import {
  TRAINING_COURSES,
  TrainingCourse,
  TrainingLesson,
  TrainingTrack,
} from './training-catalog';

const DAY_MS = 24 * 60 * 60 * 1000;

/** A quiz question as shown before an attempt: no answer, no explanation. */
export interface PublicQuestion {
  id: string;
  question: string;
  options: string[];
}

export interface CourseSummary {
  id: string;
  track: TrainingTrack;
  title: string;
  summary: string;
  durationMinutes: number;
  passScore: number;
  validityDays: number;
  lessonCount: number;
  questionCount: number;
}

export interface CourseDetail extends CourseSummary {
  lessons: TrainingLesson[];
  quiz: PublicQuestion[];
}

export interface PublicCertificate {
  id: string;
  courseId: string;
  courseTitle: string;
  track: TrainingTrack;
  holderName: string;
  score: number;
  issuedAt: Date;
  expiresAt: Date;
  valid: boolean;
}

export interface AttemptResult {
  courseId: string;
  score: number;
  passScore: number;
  passed: boolean;
  correct: number;
  total: number;
  /** Per question: whether it was right, and why. */
  feedback: Array<{ questionId: string; correct: boolean; explanation: string }>;
  certificate: PublicCertificate | null;
}

/**
 * Training for personnel: selling medical equipment, selling orthodox and
 * native drugs, and first aid. Quizzes are graded here so the answers never
 * leave the server.
 */
@Injectable()
export class TrainingService {
  constructor(
    @InjectRepository(TrainingAttempt)
    private readonly attempts: Repository<TrainingAttempt>,
    @InjectRepository(TrainingCertificate)
    private readonly certificates: Repository<TrainingCertificate>,
    @InjectRepository(User)
    private readonly users: Repository<User>,
  ) {}

  listCourses(track?: TrainingTrack): CourseSummary[] {
    return TRAINING_COURSES.filter((course) => !track || course.track === track).map((course) =>
      this.summary(course),
    );
  }

  getCourse(courseId: string): CourseDetail {
    const course = this.findCourse(courseId);
    return {
      ...this.summary(course),
      lessons: course.lessons,
      quiz: course.quiz.map(({ id, question, options }) => ({ id, question, options })),
    };
  }

  async submitAttempt(userId: string, courseId: string, answers: number[]): Promise<AttemptResult> {
    const course = this.findCourse(courseId);
    if (answers.length !== course.quiz.length) {
      throw new BadRequestException(
        `Answer all ${course.quiz.length} questions (received ${answers.length})`,
      );
    }

    const feedback = course.quiz.map((question, index) => ({
      questionId: question.id,
      correct: answers[index] === question.answer,
      explanation: question.explanation,
    }));
    const correct = feedback.filter((item) => item.correct).length;
    const score = Math.round((correct / course.quiz.length) * 100);
    const passed = score >= course.passScore;

    await this.attempts.save(this.attempts.create({ userId, courseId, score, passed, answers }));
    const certificate = passed ? await this.issueCertificate(userId, course, score) : null;

    return {
      courseId,
      score,
      passScore: course.passScore,
      passed,
      correct,
      total: course.quiz.length,
      feedback,
      certificate: certificate ? this.toPublic(certificate) : null,
    };
  }

  async myCertificates(userId: string): Promise<PublicCertificate[]> {
    const certificates = await this.certificates.find({
      where: { userId },
      order: { issuedAt: 'DESC' },
    });
    return certificates.map((certificate) => this.toPublic(certificate));
  }

  /** Public verification, e.g. by an employer. */
  async getCertificate(id: string): Promise<PublicCertificate> {
    const certificate = await this.certificates.findOne({ where: { id } });
    if (!certificate) {
      throw new NotFoundException('Certificate not found');
    }
    return this.toPublic(certificate);
  }

  private async issueCertificate(
    userId: string,
    course: TrainingCourse,
    score: number,
  ): Promise<TrainingCertificate> {
    const issuedAt = new Date();
    const expiresAt = new Date(issuedAt.getTime() + course.validityDays * DAY_MS);
    const existing = await this.certificates.findOne({ where: { userId, courseId: course.id } });
    if (existing) {
      // Passing again renews the certificate.
      existing.score = score;
      existing.issuedAt = issuedAt;
      existing.expiresAt = expiresAt;
      return this.certificates.save(existing);
    }

    return this.certificates.save(
      this.certificates.create({
        userId,
        courseId: course.id,
        track: course.track,
        holderName: await this.holderName(userId),
        score,
        issuedAt,
        expiresAt,
      }),
    );
  }

  /** First name and last initial, so public certificates reveal little. */
  private async holderName(userId: string): Promise<string> {
    const user = await this.users.findOne({ where: { id: userId } });
    const first = user?.firstName?.trim();
    const lastInitial = user?.lastName?.trim().charAt(0);
    if (!first) {
      return 'Iwosan member';
    }
    return lastInitial ? `${first} ${lastInitial.toUpperCase()}.` : first;
  }

  private toPublic(certificate: TrainingCertificate): PublicCertificate {
    const course = TRAINING_COURSES.find((item) => item.id === certificate.courseId);
    return {
      id: certificate.id,
      courseId: certificate.courseId,
      courseTitle: course?.title ?? certificate.courseId,
      track: certificate.track,
      holderName: certificate.holderName,
      score: certificate.score,
      issuedAt: certificate.issuedAt,
      expiresAt: certificate.expiresAt,
      valid: certificate.expiresAt.getTime() > Date.now(),
    };
  }

  private summary(course: TrainingCourse): CourseSummary {
    return {
      id: course.id,
      track: course.track,
      title: course.title,
      summary: course.summary,
      durationMinutes: course.durationMinutes,
      passScore: course.passScore,
      validityDays: course.validityDays,
      lessonCount: course.lessons.length,
      questionCount: course.quiz.length,
    };
  }

  private findCourse(courseId: string): TrainingCourse {
    const course = TRAINING_COURSES.find((item) => item.id === courseId);
    if (!course) {
      throw new NotFoundException('Course not found');
    }
    return course;
  }
}
