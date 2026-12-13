import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getActiveMistakes } from './src/lib/progressStats.ts';
import { getQuestionById, getQuestionsByChapter } from './src/data/questions.ts';
import type {
  ExamQuestion,
  ExamSection,
  MockExamAttempt,
  TextbookId,
  UserAnswerValue,
} from './src/types/curriculum.ts';
import {
  getStudentBySlug,
  loginOrCreateStudent,
  recordMockExamAttempt,
  recordPracticeAnswer,
  resolveStudentMistake,
  saveAiQuestionToStudent,
} from './server/storage.ts';
import { extractTextbookPageText } from './server/pdfExtractor.ts';
import {
  explainMistakeWithGemini,
  generateChapterQuestionWithGemini,
  generateStudyGuidanceWithGemini,
} from './server/gemini.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

function isValidTextbookId(value: unknown): value is TextbookId {
  return value === 'grade9' || value === 'grade10' || value === 'grade11';
}

function isValidUserAnswer(value: unknown): value is UserAnswerValue {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  if (v.type === 'mcq') {
    return v.selected === 'ա' || v.selected === 'բ' || v.selected === 'գ' || v.selected === 'դ';
  }
  if (v.type === 'matching' && v.pairs && typeof v.pairs === 'object') {
    return true;
  }
  return false;
}

async function startServer() {
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // 1. Name-only student login & profile restoration
  app.post('/api/students/login', async (req, res) => {
    try {
      const rawName = typeof req.body?.name === 'string' ? req.body.name : '';
      const result = await loginOrCreateStudent(rawName);
      res.json(result);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Մուտքի սխալ։';
      res.status(400).json({ error: message });
    }
  });

  // 2. Restore profile by slug
  app.get('/api/students/:slug', async (req, res) => {
    try {
      const profile = await getStudentBySlug(req.params.slug);
      if (!profile) {
        res.status(404).json({ error: 'Օգտատիրոջ պրոֆիլը չի գտնվել։' });
        return;
      }
      res.json({ profile });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Տվյալների բեռնման սխալ։';
      res.status(500).json({ error: message });
    }
  });

  // 3. Record practice or mistake-bank answer
  app.post('/api/students/:slug/answer', async (req, res) => {
    try {
      const slug = req.params.slug;
      const questionId = typeof req.body?.questionId === 'string' ? req.body.questionId : '';
      const answer = req.body?.answer;
      const fromMistakesReview = Boolean(req.body?.fromMistakesReview);

      if (!questionId || !isValidUserAnswer(answer)) {
        res.status(400).json({ error: 'Անվավեր հարցի կամ պատասխանի տվյալներ։' });
        return;
      }

      const student = await getStudentBySlug(slug);
      if (!student) {
        res.status(404).json({ error: 'Օգտատիրոջ պրոֆիլը չի գտնվել։' });
        return;
      }

      const question =
        getQuestionById(questionId, student.aiGeneratedQuestions) ??
        student.mistakes[questionId]?.questionSnapshot;
      if (!question) {
        res.status(404).json({ error: 'Հարցը չի գտնվել հարցերի բանկում։' });
        return;
      }

      const result = await recordPracticeAnswer({
        slug,
        question,
        answer,
        fromMistakesReview,
      });
      res.json(result);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Պատասխանի պահպանման սխալ։';
      res.status(400).json({ error: message });
    }
  });

  // 4. Save completed mock exam attempt
  app.post('/api/students/:slug/exam', async (req, res) => {
    try {
      const slug = req.params.slug;
      const attempt = req.body?.attempt as MockExamAttempt | undefined;
      const questionIds = Array.isArray(req.body?.questionIds)
        ? (req.body.questionIds as string[])
        : [];
      const answers =
        req.body?.answers && typeof req.body.answers === 'object'
          ? (req.body.answers as Record<string, UserAnswerValue>)
          : {};

      if (!attempt || typeof attempt.id !== 'string' || questionIds.length === 0) {
        res.status(400).json({ error: 'Քննության արդյունքների տվյալները թերի են։' });
        return;
      }

      const student = await getStudentBySlug(slug);
      if (!student) {
        res.status(404).json({ error: 'Օգտատիրոջ պրոֆիլը չի գտնվել։' });
        return;
      }

      const resolvedQuestions: ExamQuestion[] = [];
      for (const qId of questionIds) {
        const q = getQuestionById(qId, student.aiGeneratedQuestions);
        if (q) resolvedQuestions.push(q);
      }

      const profile = await recordMockExamAttempt({
        slug,
        attempt,
        questions: resolvedQuestions,
        answers,
      });
      res.json({ profile });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Քննության պահպանման սխալ։';
      res.status(400).json({ error: message });
    }
  });

  // 5. Manually mark mistake as resolved
  app.post('/api/students/:slug/mistake/:questionId/resolve', async (req, res) => {
    try {
      const profile = await resolveStudentMistake(req.params.slug, req.params.questionId);
      res.json({ profile });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Սխալը թարմացնելու խափանում։';
      res.status(400).json({ error: message });
    }
  });

  // 6. Textbook PDF page text excerpt
  app.get('/api/pdf/excerpt', async (req, res) => {
    try {
      const textbookId = req.query.textbookId;
      const pageNum = Number(req.query.page);
      if (!isValidTextbookId(textbookId) || !Number.isFinite(pageNum)) {
        res.status(400).json({ error: 'Անվավեր դասագիրք կամ էջի համար։' });
        return;
      }
      const data = await extractTextbookPageText(textbookId, pageNum, false);
      res.json(data);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Դասագրքի էջը ընթերցել չհաջողվեց։';
      res.status(500).json({ error: message });
    }
  });

  // 7. Gemini AI: Instant detailed explanation for wrong answer
  app.post('/api/ai/explain', async (req, res) => {
    try {
      const slug = typeof req.body?.slug === 'string' ? req.body.slug : '';
      const questionId = typeof req.body?.questionId === 'string' ? req.body.questionId : '';
      const userAnswer = req.body?.userAnswer;

      if (!questionId || !isValidUserAnswer(userAnswer)) {
        res.status(400).json({ error: 'Անհրաժեշտ է հարցի և պատասխանի վավեր տվյալ։' });
        return;
      }

      const student = slug ? await getStudentBySlug(slug) : null;
      const question =
        getQuestionById(questionId, student?.aiGeneratedQuestions ?? []) ??
        student?.mistakes[questionId]?.questionSnapshot;

      if (!question) {
        res.status(404).json({ error: 'Հարցը չի գտնվել։' });
        return;
      }

      const explanation = await explainMistakeWithGemini(question, userAnswer);
      res.json({ explanation });
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : 'Gemini AI բացատրությունը ստանալ չհաջողվեց։ Խնդրում ենք կրկին փորձել։';
      res.status(502).json({ error: message });
    }
  });

  // 8. Gemini AI: Dynamic non-repeating chapter question generation
  app.post('/api/ai/generate-question', async (req, res) => {
    try {
      const slug = typeof req.body?.slug === 'string' ? req.body.slug : '';
      const chapterId = typeof req.body?.chapterId === 'string' ? req.body.chapterId : '';
      const preferredSectionRaw = Number(req.body?.preferredSection);
      const preferredSection: ExamSection =
        preferredSectionRaw === 2 || preferredSectionRaw === 3 ? preferredSectionRaw : 1;

      if (!slug || !chapterId) {
        res.status(400).json({ error: 'Անհրաժեշտ է նշել գլուխը և օգտատիրոջ պրոֆիլը։' });
        return;
      }

      const student = await getStudentBySlug(slug);
      if (!student) {
        res.status(404).json({ error: 'Օգտատիրոջ պրոֆիլը չի գտնվել։' });
        return;
      }

      const existing = getQuestionsByChapter(chapterId, student.aiGeneratedQuestions).map(
        (q) => q.prompt,
      );

      const newQuestion = await generateChapterQuestionWithGemini({
        chapterId,
        preferredSection,
        existingPrompts: existing,
      });

      const updatedProfile = await saveAiQuestionToStudent(slug, newQuestion);
      res.json({ question: newQuestion, profile: updatedProfile });
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : 'Նոր հարց գեներացնել չհաջողվեց։ Խնդրում ենք կրկին փորձել։';
      res.status(502).json({ error: message });
    }
  });

  // 9. Gemini AI: Personalized theoretical guidance for repeated mistakes
  app.post('/api/ai/study-guidance', async (req, res) => {
    try {
      const slug = typeof req.body?.slug === 'string' ? req.body.slug : '';
      const student = await getStudentBySlug(slug);
      if (!student) {
        res.status(404).json({ error: 'Օգտատիրոջ պրոֆիլը չի գտնվել։' });
        return;
      }

      const activeMistakes = getActiveMistakes(student);
      if (activeMistakes.length === 0) {
        res.status(400).json({ error: 'Ակտիվ սխալներ չկան անհատական ուղղորդման համար։' });
        return;
      }

      const guidance = await generateStudyGuidanceWithGemini({
        studentName: student.displayName,
        activeMistakes,
      });
      res.json({ guidance });
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : 'Անհատական ուղղորդումը ստանալ չհաջողվեց։ Խնդրում ենք կրկին փորձել։';
      res.status(502).json({ error: message });
    }
  });

  // Serve textbook PDFs from public/assets
  app.use(
    '/assets',
    express.static(path.resolve(__dirname, 'public', 'assets'), {
      maxAge: IS_PROD ? '7d' : 0,
    }),
  );

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`UFAR Social Sciences Prep server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
