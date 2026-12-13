import type {
  AiExplanationResult,
  AiStudyGuidanceResult,
  ExamQuestion,
  ExamSection,
  MockExamAttempt,
  StudentProfile,
  TextbookId,
  UserAnswerValue,
} from '../types/curriculum';

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers ?? {}),
    },
    ...options,
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      typeof payload?.error === 'string' && payload.error.trim()
        ? payload.error
        : 'Սերվերի հարցման ժամանակ առաջացավ սխալ։';
    throw new Error(message);
  }
  return payload as T;
}

export function loginStudent(name: string): Promise<{
  profile: StudentProfile;
  isReturning: boolean;
}> {
  return requestJson('/api/students/login', {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
}

export function fetchStudentProfile(slug: string): Promise<{ profile: StudentProfile }> {
  return requestJson(`/api/students/${encodeURIComponent(slug)}`);
}

export function submitPracticeAnswer(params: {
  slug: string;
  questionId: string;
  answer: UserAnswerValue;
  fromMistakesReview?: boolean;
}): Promise<{
  profile: StudentProfile;
  earnedPoints: number;
  maxPoints: number;
  isFullyCorrect: boolean;
}> {
  return requestJson(`/api/students/${encodeURIComponent(params.slug)}/answer`, {
    method: 'POST',
    body: JSON.stringify({
      questionId: params.questionId,
      answer: params.answer,
      fromMistakesReview: Boolean(params.fromMistakesReview),
    }),
  });
}

export function submitMockExam(params: {
  slug: string;
  attempt: MockExamAttempt;
  questionIds: string[];
  answers: Record<string, UserAnswerValue>;
}): Promise<{ profile: StudentProfile }> {
  return requestJson(`/api/students/${encodeURIComponent(params.slug)}/exam`, {
    method: 'POST',
    body: JSON.stringify({
      attempt: params.attempt,
      questionIds: params.questionIds,
      answers: params.answers,
    }),
  });
}

export function markMistakeResolved(
  slug: string,
  questionId: string,
): Promise<{ profile: StudentProfile }> {
  return requestJson(
    `/api/students/${encodeURIComponent(slug)}/mistake/${encodeURIComponent(questionId)}/resolve`,
    {
      method: 'POST',
    },
  );
}

export function requestAiExplanation(params: {
  slug: string;
  questionId: string;
  userAnswer: UserAnswerValue;
}): Promise<{ explanation: AiExplanationResult }> {
  return requestJson('/api/ai/explain', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function generateAiChapterQuestion(params: {
  slug: string;
  chapterId: string;
  preferredSection: ExamSection;
}): Promise<{ question: ExamQuestion; profile: StudentProfile }> {
  return requestJson('/api/ai/generate-question', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function requestAiStudyGuidance(
  slug: string,
): Promise<{ guidance: AiStudyGuidanceResult }> {
  return requestJson('/api/ai/study-guidance', {
    method: 'POST',
    body: JSON.stringify({ slug }),
  });
}

export function fetchTextbookExcerpt(
  textbookId: TextbookId,
  page: number,
): Promise<{
  textbookId: TextbookId;
  bookPage: number;
  pdfPage: number;
  text: string;
}> {
  return requestJson(
    `/api/pdf/excerpt?textbookId=${encodeURIComponent(textbookId)}&page=${encodeURIComponent(String(page))}`,
  );
}
