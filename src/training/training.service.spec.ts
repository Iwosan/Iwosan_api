import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { User } from '../auth/entities/user.entity';
import { TrainingAttempt } from './entities/training-attempt.entity';
import { TrainingCertificate } from './entities/training-certificate.entity';
import { TRAINING_COURSES, TrainingTrack } from './training-catalog';
import { TrainingService } from './training.service';

const FIRST_AID = TRAINING_COURSES.find((course) => course.track === TrainingTrack.FIRST_AID);
const correctAnswers = () => FIRST_AID.quiz.map((question) => question.answer);
const wrongAnswers = () =>
  FIRST_AID.quiz.map((question) => (question.answer + 1) % question.options.length);

describe('TrainingService', () => {
  let attempts: { create: jest.Mock; save: jest.Mock };
  let certificates: { create: jest.Mock; save: jest.Mock; findOne: jest.Mock; find: jest.Mock };
  let users: { findOne: jest.Mock };
  let service: TrainingService;

  beforeEach(() => {
    attempts = {
      create: jest.fn((values: Partial<TrainingAttempt>) => values),
      save: jest.fn((values: TrainingAttempt) => Promise.resolve(values)),
    };
    certificates = {
      create: jest.fn((values: Partial<TrainingCertificate>) => values),
      save: jest.fn((values: TrainingCertificate) => Promise.resolve({ id: 'cert-1', ...values })),
      findOne: jest.fn().mockResolvedValue(null),
      find: jest.fn().mockResolvedValue([]),
    };
    users = {
      findOne: jest.fn().mockResolvedValue({ firstName: 'Ada', lastName: 'Okafor' }),
    };
    service = new TrainingService(
      attempts as unknown as Repository<TrainingAttempt>,
      certificates as unknown as Repository<TrainingCertificate>,
      users as unknown as Repository<User>,
    );
  });

  it('offers a course in each of the three tracks', () => {
    const tracks = new Set(service.listCourses().map((course) => course.track));

    expect(tracks).toEqual(
      new Set([TrainingTrack.EQUIPMENT_SALES, TrainingTrack.DRUG_SALES, TrainingTrack.FIRST_AID]),
    );
    expect(service.listCourses(TrainingTrack.FIRST_AID)).toHaveLength(1);
  });

  it('never exposes quiz answers or explanations in course details', () => {
    const course = service.getCourse(FIRST_AID.id);

    expect(course.quiz).toHaveLength(FIRST_AID.quiz.length);
    for (const question of course.quiz) {
      expect(Object.keys(question).sort()).toEqual(['id', 'options', 'question']);
    }
  });

  it('every catalogue answer points at an existing option', () => {
    for (const course of TRAINING_COURSES) {
      for (const question of course.quiz) {
        expect(question.answer).toBeGreaterThanOrEqual(0);
        expect(question.answer).toBeLessThan(question.options.length);
      }
    }
  });

  it('returns 404 for an unknown course', () => {
    expect(() => service.getCourse('no-such-course')).toThrow(NotFoundException);
  });

  it('grades a perfect attempt and issues a certificate', async () => {
    const result = await service.submitAttempt('user-1', FIRST_AID.id, correctAnswers());

    expect(result).toMatchObject({ score: 100, passed: true, correct: FIRST_AID.quiz.length });
    expect(result.certificate).toMatchObject({
      courseId: FIRST_AID.id,
      track: TrainingTrack.FIRST_AID,
      holderName: 'Ada O.',
      valid: true,
    });
    expect(attempts.save).toHaveBeenCalledTimes(1);
  });

  it('does not issue a certificate below the pass mark', async () => {
    const result = await service.submitAttempt('user-1', FIRST_AID.id, wrongAnswers());

    expect(result.passed).toBe(false);
    expect(result.score).toBe(0);
    expect(result.certificate).toBeNull();
    expect(certificates.save).not.toHaveBeenCalled();
    expect(result.feedback.every((item) => !item.correct)).toBe(true);
  });

  it('renews an existing certificate instead of creating another', async () => {
    const existing = {
      id: 'cert-1',
      userId: 'user-1',
      courseId: FIRST_AID.id,
      track: TrainingTrack.FIRST_AID,
      holderName: 'Ada O.',
      score: 80,
      issuedAt: new Date('2025-01-01'),
      expiresAt: new Date('2026-01-01'),
    } as TrainingCertificate;
    certificates.findOne.mockResolvedValue(existing);

    const result = await service.submitAttempt('user-1', FIRST_AID.id, correctAnswers());

    expect(certificates.create).not.toHaveBeenCalled();
    expect(result.certificate?.score).toBe(100);
    expect(result.certificate?.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('rejects an attempt that skips questions', async () => {
    await expect(service.submitAttempt('user-1', FIRST_AID.id, [0])).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('marks expired certificates as not valid', async () => {
    certificates.findOne.mockResolvedValue({
      id: 'cert-2',
      courseId: FIRST_AID.id,
      track: TrainingTrack.FIRST_AID,
      holderName: 'Ada O.',
      score: 90,
      issuedAt: new Date('2020-01-01'),
      expiresAt: new Date('2022-01-01'),
    });

    const certificate = await service.getCertificate('cert-2');

    expect(certificate.valid).toBe(false);
    expect(certificate.courseTitle).toBe(FIRST_AID.title);
  });
});
