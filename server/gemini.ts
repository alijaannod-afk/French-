import { GoogleGenAI, Type } from '@google/genai';
import {
  CHAPTERS,
  LESSON_NOTES,
  TEXTBOOKS,
  getChapterById,
  getTextbookPdfPageUrl,
} from '../src/data/curriculum.ts';
import type {
  AiExplanationResult,
  AiStudyGuidanceResult,
  ExamQuestion,
  ExamSection,
  MistakeRecord,
  UserAnswerValue,
} from '../src/types/curriculum.ts';
import { extractTextbookPageText } from './pdfExtractor.ts';

const GEMINI_MODEL = 'gemini-4-hydrogen';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY-ը կարգավորված չէ սերվերում։ Խնդրում ենք ավելացնել բանալին AI Studio-ի Secrets բաժնում։',
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: unknown }).status)
          : undefined;
      const retryable = status === 429 || (status !== undefined && status >= 500);
      if (!retryable || attempt === maxRetries) {
        break;
      }
      const delayMs = 600 * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('Gemini արհեստական բանականության հետ կապի ժամանակավոր խափանում։');
}

function formatQuestionForPrompt(question: ExamQuestion): string {
  if (question.type === 'mcq') {
    const opts = question.options.map((o) => `${o.key}) ${o.text}`).join('\n');
    return `Հարց (${question.section}-ին/րդ հատված, ${question.points} միավոր):\n${question.prompt}\nՏարբերակներ:\n${opts}\nՃիշտ պատասխան՝ ${question.correctOption}`;
  }
  const left = question.leftItems.map((l) => `${l.id}. ${l.text}`).join('\n');
  const right = question.rightItems.map((r) => `${r.id}) ${r.text}`).join('\n');
  const pairs = Object.entries(question.correctPairs)
    .map(([k, v]) => `${k} → ${v}`)
    .join(', ');
  return `Համապատասխանեցման առաջադրանք (3-րդ հատված, 4 միավոր):\n${question.prompt}\nՁախ սյունակ:\n${left}\nԱջ սյունակ:\n${right}\nՃիշտ զույգեր՝ ${pairs}`;
}

function formatUserAnswerForPrompt(question: ExamQuestion, answer: UserAnswerValue): string {
  if (question.type === 'mcq' && answer.type === 'mcq') {
    const pickedOpt = question.options.find((o) => o.key === answer.selected);
    return `Դիմորդը ընտրել է՝ ${answer.selected}) ${pickedOpt?.text ?? ''}`;
  }
  if (question.type === 'matching' && answer.type === 'matching') {
    const pairs = (['1', '2', '3', '4'] as const)
      .map((k) => `${k} → ${answer.pairs[k] ?? 'չի նշվել'}`)
      .join(', ');
    return `Դիմորդի նշած զույգերը՝ ${pairs}`;
  }
  return 'Դիմորդը պատասխան չի նշել։';
}

export async function explainMistakeWithGemini(
  question: ExamQuestion,
  userAnswer: UserAnswerValue,
): Promise<AiExplanationResult> {
  const ai = getAiClient();
  const book = TEXTBOOKS[question.textbookId];
  const chapter = getChapterById(question.chapterId);
  const extracted = await extractTextbookPageText(question.textbookId, question.pageNumber, true);

  const systemInstruction = `Դուք Հայաստանում Ֆրանսիական համալսարանի (UFAR) «Հասարակագիտություն» առարկայի ընդունելության քննության փորձառու դասախոս-փորձագետ եք։
Ձեր պատասխանը պետք է լինի ամբողջությամբ գրագետ, հստակ և ակադեմիական հայերենով։
Հիմնվեք բացառապես ՀՀ հասարակագիտության պաշտոնական 9-րդ, 10-րդ և 11-րդ դասարանների դասագրքերի և ներկայացված դասագրքային հատվածի վրա։
Պարզաբանեք՝
1. Ինչու է դիմորդի ընտրած տարբերակը սխալ (կամ թերի)։
2. Ինչու է ճիշտ պատասխանը ճիշտ՝ հստակ փաստարկով։
3. Հիշելու կարճ ու գործնական մեթոդ (memoryTip) քննության համար։
4. Հարակից թեմա կամ հասկացություն, որը պետք է կրկնել (followUpConcept)։`;

  const userPrompt = `${formatQuestionForPrompt(question)}

${formatUserAnswerForPrompt(question, userAnswer)}

Հիմնական բացատրություն՝ ${question.explanation}
Դասագիրք՝ ${book.shortTitle} (${book.authors})
Գլուխ՝ ${chapter ? `${chapter.number}. ${chapter.title}` : question.topicTitle}
Էջ՝ ${question.pageNumber}

Դասագրքի տվյալ էջի հատվածը՝
${extracted.text || 'Դասագրքի էջի տեքստը հասանելի չէ, օգտագործիր ներկայացված հիմնական բացատրությունն ու թեման։'}`;

  const rawText = await withRetry(async () => {
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: userPrompt,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            whyWrong: {
              type: Type.STRING,
              description: 'Մանրամասն բացատրություն հայերենով, թե ինչու է դիմորդի պատասխանը սխալ կամ թերի',
            },
            whyCorrect: {
              type: Type.STRING,
              description: 'Հստակ ակադեմիական հիմնավորում հայերենով, թե ինչու է ճիշտ պատասխանը ճիշտ',
            },
            memoryTip: {
              type: Type.STRING,
              description: 'Կարճ, հեշտ հիշվող քննական հուշում հայերենով',
            },
            followUpConcept: {
              type: Type.STRING,
              description: 'Հարակից կարևոր հասկացություն կամ ենթաթեմա, որը խորհուրդ է տրվում կրկնել',
            },
          },
          required: ['whyWrong', 'whyCorrect', 'memoryTip', 'followUpConcept'],
        },
      },
    });
    return response.text ?? '';
  });

  const parsed = JSON.parse(rawText) as {
    whyWrong: string;
    whyCorrect: string;
    memoryTip: string;
    followUpConcept: string;
  };

  return {
    whyWrong: parsed.whyWrong,
    whyCorrect: parsed.whyCorrect,
    memoryTip: parsed.memoryTip,
    followUpConcept: parsed.followUpConcept,
    textbookReference: {
      textbookTitle: book.shortTitle,
      chapterTitle: chapter ? `${chapter.number}. ${chapter.title}` : question.topicTitle,
      pageNumber: question.pageNumber,
      pdfUrl: getTextbookPdfPageUrl(question.textbookId, question.pageNumber),
    },
  };
}

export async function generateChapterQuestionWithGemini(params: {
  chapterId: string;
  preferredSection: ExamSection;
  existingPrompts: string[];
}): Promise<ExamQuestion> {
  const ai = getAiClient();
  const chapter = getChapterById(params.chapterId);
  if (!chapter) {
    throw new Error('Ընտրված գլուխը չի գտնվել։');
  }

  const book = TEXTBOOKS[chapter.textbookId];
  const chapterLessons = LESSON_NOTES.filter((l) => l.chapterId === chapter.id);
  const randomPageOffset = Math.floor(
    Math.random() * Math.max(1, chapter.pageEnd - chapter.pageStart + 1),
  );
  const targetPage = Math.min(chapter.pageEnd, chapter.pageStart + randomPageOffset);
  const extracted = await extractTextbookPageText(chapter.textbookId, targetPage, true);

  const lessonsContext = chapterLessons
    .map(
      (l) =>
        `${l.code} «${l.title}» (էջ ${l.pageStart}–${l.pageEnd}): ${l.summary} Հիմնական կետեր՝ ${l.keyPoints.join(' ')}`,
    )
    .join('\n\n');

  const avoidList = params.existingPrompts
    .slice(0, 20)
    .map((p, idx) => `${idx + 1}. ${p}`)
    .join('\n');

  const isMatching = params.preferredSection === 3;
  const lessonId = chapterLessons[0]?.id ?? chapter.lessonIds[0] ?? `${chapter.id}-l1`;

  if (isMatching) {
    const systemInstruction = `Դուք Հայաստանում Ֆրանսիական համալսարանի (UFAR) «Հասարակագիտություն» ընդունելության քննության թեստերի հեղինակ եք։
Կազմեք 1 ԲԱՑԱՐՁԱԿ ՆՈՐ, չկրկնվող 3-րդ հատվածի (4 միավորանոց) համապատասխանեցման առաջադրանք՝ 4 ձախ կետով (1, 2, 3, 4) և 4 աջ կետով (ա, բ, գ, դ), որտեղ յուրաքանչյուր ձախ կետ համապատասխանում է ճիշտ մեկ յուրահատուկ աջ կետի (մեկ-առ-մեկ համապատասխանություն)։
Ամբողջ տեքստը պետք է լինի գրագետ հայերենով և խիստ համապատասխանի տրված դասագրքի գլխին։`;

    const userPrompt = `Դասագիրք՝ ${book.shortTitle}
Գլուխ՝ ${chapter.number}. ${chapter.title} (էջ ${chapter.pageStart}–${chapter.pageEnd})

Գլխի ամփոփում՝
${lessonsContext}

Դասագրքի էջ ${targetPage}-ի հատված՝
${extracted.text || 'Օգտագործիր գլխի ամփոփումը։'}

Արդեն գոյություն ունեցող հարցեր (ՄԻ ԿՐԿՆԻՐ դրանք)՝
${avoidList || 'Չկան'}`;

    const rawText = await withRetry(async () => {
      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: userPrompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              prompt: { type: Type.STRING, description: 'Համապատասխանեցման առաջադրանքի հստակ ձևակերպում հայերենով' },
              pageNumber: { type: Type.INTEGER, description: `Դասագրքի էջի համարը (${chapter.pageStart}-ից ${chapter.pageEnd})` },
              left1: { type: Type.STRING },
              left2: { type: Type.STRING },
              left3: { type: Type.STRING },
              left4: { type: Type.STRING },
              rightA: { type: Type.STRING },
              rightB: { type: Type.STRING },
              rightG: { type: Type.STRING },
              rightD: { type: Type.STRING },
              match1: { type: Type.STRING, enum: ['ա', 'բ', 'գ', 'դ'] },
              match2: { type: Type.STRING, enum: ['ա', 'բ', 'գ', 'դ'] },
              match3: { type: Type.STRING, enum: ['ա', 'բ', 'գ', 'դ'] },
              match4: { type: Type.STRING, enum: ['ա', 'բ', 'գ', 'դ'] },
              explanation: { type: Type.STRING, description: 'Հակիրճ բացատրություն հայերենով՝ բոլոր 4 զույգերի հիմնավորմամբ' },
            },
            required: [
              'prompt',
              'pageNumber',
              'left1',
              'left2',
              'left3',
              'left4',
              'rightA',
              'rightB',
              'rightG',
              'rightD',
              'match1',
              'match2',
              'match3',
              'match4',
              'explanation',
            ],
          },
        },
      });
      return response.text ?? '';
    });

    const parsed = JSON.parse(rawText) as {
      prompt: string;
      pageNumber: number;
      left1: string;
      left2: string;
      left3: string;
      left4: string;
      rightA: string;
      rightB: string;
      rightG: string;
      rightD: string;
      match1: 'ա' | 'բ' | 'գ' | 'դ';
      match2: 'ա' | 'բ' | 'գ' | 'դ';
      match3: 'ա' | 'բ' | 'գ' | 'դ';
      match4: 'ա' | 'բ' | 'գ' | 'դ';
      explanation: string;
    };

    const clampedPage = Math.max(
      chapter.pageStart,
      Math.min(chapter.pageEnd, Number(parsed.pageNumber) || targetPage),
    );

    return {
      id: `ai-m-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      type: 'matching',
      section: 3,
      points: 4,
      difficulty: 'matching',
      textbookId: chapter.textbookId,
      chapterId: chapter.id,
      lessonId,
      topicTitle: chapter.title,
      pageNumber: clampedPage,
      sourceLabel: `Gemini AI · ${book.shortTitle}, էջ ${clampedPage}`,
      prompt: parsed.prompt,
      leftItems: [
        { id: '1', text: parsed.left1 },
        { id: '2', text: parsed.left2 },
        { id: '3', text: parsed.left3 },
        { id: '4', text: parsed.left4 },
      ],
      rightItems: [
        { id: 'ա', text: parsed.rightA },
        { id: 'բ', text: parsed.rightB },
        { id: 'գ', text: parsed.rightG },
        { id: 'դ', text: parsed.rightD },
      ],
      correctPairs: {
        '1': parsed.match1,
        '2': parsed.match2,
        '3': parsed.match3,
        '4': parsed.match4,
      },
      explanation: parsed.explanation,
      isAiGenerated: true,
    };
  }

  // MCQ Section 1 (1 pt) or Section 2 (2 pt analytical/case study)
  const isAnalytical = params.preferredSection === 2;
  const systemInstruction = `Դուք Հայաստանում Ֆրանսիական համալսարանի (UFAR) «Հասարակագիտություն» ընդունելության քննության թեստերի հեղինակ եք։
Կազմեք 1 ԲԱՑԱՐՁԱԿ ՆՈՐ, չկրկնվող ${
    isAnalytical
      ? '2-րդ հատվածի (2 միավորանոց) վերլուծական կամ իրավիճակային (case study)'
      : '1-ին հատվածի (1 միավորանոց) տեսական-փաստական'
  } թեստային հարց՝ 4 տարբերակով (ա, բ, գ, դ), որոնցից ՄԻԱՅՆ ՄԵԿՆ է աներկբա ճիշտ։
Ամբողջ տեքստը պետք է լինի գրագետ հայերենով, պահպանի UFAR-ի իրական բարդության մակարդակը և խիստ հիմնվի տրված դասագրքի նյութի վրա։`;

  const userPrompt = `Դասագիրք՝ ${book.shortTitle}
Գլուխ՝ ${chapter.number}. ${chapter.title} (էջ ${chapter.pageStart}–${chapter.pageEnd})

Գլխի ամփոփում՝
${lessonsContext}

Դասագրքի էջ ${targetPage}-ի հատված՝
${extracted.text || 'Օգտագործիր գլխի ամփոփումը։'}

Արդեն գոյություն ունեցող հարցեր (ՄԻ ԿՐԿՆԻՐ դրանք)՝
${avoidList || 'Չկան'}`;

  const rawText = await withRetry(async () => {
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: userPrompt,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            prompt: { type: Type.STRING, description: 'Հարցի հստակ ձևակերպումը հայերենով' },
            optionA: { type: Type.STRING, description: 'ա տարբերակի տեքստը (առանց «ա)» նախածանցի)' },
            optionB: { type: Type.STRING, description: 'բ տարբերակի տեքստը (առանց «բ)» նախածանցի)' },
            optionG: { type: Type.STRING, description: 'գ տարբերակի տեքստը (առանց «գ)» նախածանցի)' },
            optionD: { type: Type.STRING, description: 'դ տարբերակի տեքստը (առանց «դ)» նախածանցի)' },
            correctOption: { type: Type.STRING, enum: ['ա', 'բ', 'գ', 'դ'] },
            pageNumber: { type: Type.INTEGER, description: `Դասագրքի էջի համարը (${chapter.pageStart}-ից ${chapter.pageEnd})` },
            explanation: { type: Type.STRING, description: 'Մանրամասն բացատրություն հայերենով՝ ինչու է ճիշտ ընտրված տարբերակը' },
          },
          required: [
            'prompt',
            'optionA',
            'optionB',
            'optionG',
            'optionD',
            'correctOption',
            'pageNumber',
            'explanation',
          ],
        },
      },
    });
    return response.text ?? '';
  });

  const parsed = JSON.parse(rawText) as {
    prompt: string;
    optionA: string;
    optionB: string;
    optionG: string;
    optionD: string;
    correctOption: 'ա' | 'բ' | 'գ' | 'դ';
    pageNumber: number;
    explanation: string;
  };

  const clampedPage = Math.max(
    chapter.pageStart,
    Math.min(chapter.pageEnd, Number(parsed.pageNumber) || targetPage),
  );

  return {
    id: `ai-q-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    type: 'mcq',
    section: isAnalytical ? 2 : 1,
    points: isAnalytical ? 2 : 1,
    difficulty: isAnalytical ? 'analytical' : 'basic',
    textbookId: chapter.textbookId,
    chapterId: chapter.id,
    lessonId,
    topicTitle: chapter.title,
    pageNumber: clampedPage,
    sourceLabel: `Gemini AI · ${book.shortTitle}, էջ ${clampedPage}`,
    prompt: parsed.prompt,
    options: [
      { key: 'ա', text: parsed.optionA },
      { key: 'բ', text: parsed.optionB },
      { key: 'գ', text: parsed.optionG },
      { key: 'դ', text: parsed.optionD },
    ],
    correctOption: parsed.correctOption,
    explanation: parsed.explanation,
    isAiGenerated: true,
  };
}

export async function generateStudyGuidanceWithGemini(params: {
  studentName: string;
  activeMistakes: MistakeRecord[];
}): Promise<AiStudyGuidanceResult> {
  const ai = getAiClient();
  if (params.activeMistakes.length === 0) {
    throw new Error('Ակտիվ սխալներ չկան ուղղորդում կազմելու համար։');
  }

  const mistakesSummary = params.activeMistakes
    .slice(0, 12)
    .map((m, i) => {
      const book = TEXTBOOKS[m.questionSnapshot.textbookId];
      const ch = CHAPTERS.find((c) => c.id === m.questionSnapshot.chapterId);
      return `${i + 1}. [${book.shortTitle}, ${ch ? `${ch.number}. ${ch.title}` : m.questionSnapshot.topicTitle}, էջ ${m.questionSnapshot.pageNumber}] (սխալվել է ${m.wrongCount} անգամ) — ${m.questionSnapshot.prompt}`;
    })
    .join('\n');

  const systemInstruction = `Դուք Հայաստանում Ֆրանսիական համալսարանի (UFAR) «Հասարակագիտություն» քննության անհատական մենթոր-դասախոս եք։
Վերլուծեք դիմորդի կրկնվող սխալները և տրամադրեք գործնական, հստակ, հայերենով կազմված տեսական ուղղորդում՝ նշելով կոնկրետ գլուխներն ու դասագրքերի էջերը։`;

  const userPrompt = `Դիմորդ՝ ${params.studentName}
Դիմորդի ակտիվ սխալները «Սխալների բանկից»՝
${mistakesSummary}

Կազմիր անհատական տեսական ուղղորդում և գործողությունների կարճ պլան։`;

  const rawText = await withRetry(async () => {
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: userPrompt,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: {
              type: Type.STRING,
              description: '2-3 նախադասությամբ ընդհանուր վերլուծություն դիմորդի հիմնական թույլ կողմերի մասին',
            },
            priorityTopics: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  chapterId: { type: Type.STRING },
                  topicTitle: { type: Type.STRING },
                  textbookTitle: { type: Type.STRING },
                  pageNumber: { type: Type.INTEGER },
                  advice: { type: Type.STRING },
                },
                required: ['chapterId', 'topicTitle', 'textbookTitle', 'pageNumber', 'advice'],
              },
            },
            actionPlan: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: '3-4 հստակ, հերթական քայլ քննությանը պատրաստվելու համար',
            },
          },
          required: ['summary', 'priorityTopics', 'actionPlan'],
        },
      },
    });
    return response.text ?? '';
  });

  const parsed = JSON.parse(rawText) as AiStudyGuidanceResult;

  // Normalize chapterIds against actual curriculum chapters so links always work
  const validChapterIds = new Set(CHAPTERS.map((c) => c.id));
  const fallbackChapterId = params.activeMistakes[0].questionSnapshot.chapterId;

  return {
    summary: parsed.summary,
    priorityTopics: (parsed.priorityTopics ?? []).slice(0, 4).map((item, idx) => {
      const matchedMistake = params.activeMistakes[idx] ?? params.activeMistakes[0];
      return {
        chapterId: validChapterIds.has(item.chapterId)
          ? item.chapterId
          : matchedMistake.questionSnapshot.chapterId || fallbackChapterId,
        topicTitle: item.topicTitle,
        textbookTitle: item.textbookTitle,
        pageNumber: Number(item.pageNumber) || matchedMistake.questionSnapshot.pageNumber,
        advice: item.advice,
      };
    }),
    actionPlan: (parsed.actionPlan ?? []).slice(0, 5),
  };
}
