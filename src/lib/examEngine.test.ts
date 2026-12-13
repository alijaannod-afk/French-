import test from 'node:test';
import assert from 'node:assert/strict';
import { CHAPTERS } from '../data/curriculum';
import { STATIC_QUESTIONS } from '../data/questions';
import {
  buildMockExam,
  evaluateMockExam,
  formatExamTimer,
  gradeQuestion,
} from './examEngine';
import {
  computeAverageScore,
  computeWeakTopics,
  normalizeStudentSlug,
  validateStudentName,
} from './progressStats';
import type { MatchingQuestion, McqQuestion, StudentProfile } from '../types/curriculum';

test('UFAR question bank has enough authentic questions for a full 100-point exam without repeats', () => {
  const fullExam = buildMockExam(STATIC_QUESTIONS, 'full', 42);
  assert.equal(fullExam.questions.length, 75);
  assert.equal(fullExam.maxPoints, 100);
  assert.equal(fullExam.durationSeconds, 150 * 60);

  const uniqueIds = new Set(fullExam.questions.map((q) => q.id));
  assert.equal(uniqueIds.size, 75);

  const sec1 = fullExam.questions.filter((q) => q.section === 1);
  const sec2 = fullExam.questions.filter((q) => q.section === 2);
  const sec3 = fullExam.questions.filter((q) => q.section === 3);
  assert.equal(sec1.length, 60);
  assert.equal(sec2.length, 10);
  assert.equal(sec3.length, 5);
});

test('Express mock exam assembles 25 questions worth 40 points in 45 minutes', () => {
  const expressExam = buildMockExam(STATIC_QUESTIONS, 'express', 7);
  assert.equal(expressExam.questions.length, 25);
  assert.equal(expressExam.maxPoints, 40);
  assert.equal(expressExam.durationSeconds, 45 * 60);
});

test('gradeQuestion scores 1pt MCQ, 2pt MCQ, and partial 4pt matching accurately', () => {
  const q1 = STATIC_QUESTIONS.find((q): q is McqQuestion => q.section === 1)!;
  assert.equal(gradeQuestion(q1, { type: 'mcq', selected: q1.correctOption }).earnedPoints, 1);
  assert.equal(gradeQuestion(q1, undefined).earnedPoints, 0);

  const q2 = STATIC_QUESTIONS.find((q): q is McqQuestion => q.section === 2)!;
  assert.equal(gradeQuestion(q2, { type: 'mcq', selected: q2.correctOption }).earnedPoints, 2);

  const q3 = STATIC_QUESTIONS.find((q): q is MatchingQuestion => q.section === 3)!;
  const partialRes = gradeQuestion(q3, {
    type: 'matching',
    pairs: {
      '1': q3.correctPairs['1'],
      '2': q3.correctPairs['2'],
      '3': q3.correctPairs['3'] === 'ա' ? 'բ' : 'ա',
      '4': q3.correctPairs['4'] === 'ա' ? 'բ' : 'ա',
    },
  });
  assert.equal(partialRes.earnedPoints, 2);
  assert.equal(partialRes.maxPoints, 4);
  assert.equal(partialRes.isFullyCorrect, false);

  const fullRes = gradeQuestion(q3, {
    type: 'matching',
    pairs: { ...q3.correctPairs },
  });
  assert.equal(fullRes.earnedPoints, 4);
  assert.equal(fullRes.isFullyCorrect, true);
});

test('evaluateMockExam computes exact 100-point breakdown and missed list', () => {
  const exam = buildMockExam(STATIC_QUESTIONS, 'express', 99);
  const answers: Record<string, any> = {};
  for (const q of exam.questions) {
    if (q.type === 'mcq') {
      answers[q.id] = { type: 'mcq', selected: q.correctOption };
    } else {
      answers[q.id] = { type: 'matching', pairs: { ...q.correctPairs } };
    }
  }
  // Miss the very first question intentionally
  const firstQ = exam.questions[0] as McqQuestion;
  answers[firstQ.id] = {
    type: 'mcq',
    selected: firstQ.correctOption === 'ա' ? 'բ' : 'ա',
  };

  const { attempt } = evaluateMockExam({
    id: 'test-1',
    mode: 'express',
    questions: exam.questions,
    answers,
    startedAt: '2026-01-01T10:00:00Z',
    completedAt: '2026-01-01T10:30:00Z',
    durationSeconds: 1800,
  });

  assert.equal(attempt.totalPoints, 39);
  assert.equal(attempt.maxPoints, 40);
  assert.equal(attempt.percentage, 98);
  assert.deepEqual(attempt.missedQuestionIds, [firstQ.id]);
});

test('Armenian student name validation & slug normalization work cleanly', () => {
  assert.equal(validateStudentName('').valid, false);
  assert.equal(validateStudentName('Ա').valid, false);
  assert.equal(validateStudentName('Անի Մարտիրոսյան').valid, true);
  assert.equal(normalizeStudentSlug('  Անի   Մարտիրոսյան  '), 'անի-մարտիրոսյան');
  assert.equal(formatExamTimer(9000), '02:30:00');
  assert.equal(formatExamTimer(65), '01:05');
});

test('Weak topic ranking prioritizes chapters with most active mistakes', () => {
  const sampleQ = STATIC_QUESTIONS[0];
  const profile: StudentProfile = {
    slug: 'ani',
    displayName: 'Անի',
    createdAt: '2026-01-01T00:00:00Z',
    lastActiveAt: '2026-01-01T00:00:00Z',
    totalAnswered: 5,
    totalCorrect: 3,
    totalPointsEarned: 3,
    totalPointsPossible: 5,
    chapterProgress: {
      [sampleQ.chapterId]: {
        chapterId: sampleQ.chapterId,
        answeredIds: [sampleQ.id],
        correctIds: [],
        attempts: 2,
        lastPracticedAt: '2026-01-01T00:00:00Z',
      },
    },
    mistakes: {
      [sampleQ.id]: {
        questionId: sampleQ.id,
        questionSnapshot: sampleQ,
        lastWrongAnswer: { type: 'mcq', selected: 'ա' },
        wrongCount: 2,
        resolved: false,
        lastMissedAt: '2026-01-01T00:00:00Z',
      },
    },
    examHistory: [],
    aiGeneratedQuestions: [],
  };

  assert.equal(computeAverageScore(profile), 60);
  const weak = computeWeakTopics(profile, CHAPTERS);
  assert.ok(weak.length >= 1);
  assert.equal(weak[0].chapterId, sampleQ.chapterId);
  assert.equal(weak[0].activeMistakes, 1);
});
