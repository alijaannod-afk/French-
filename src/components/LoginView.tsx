import { useState, type FormEvent } from 'react';
import { ArrowRight, BookOpen, CheckCircle2, Clock, Sparkles } from 'lucide-react';
import { TEXTBOOK_LIST } from '../data/curriculum';
import { validateStudentName } from '../lib/progressStats';

interface LoginViewProps {
  onLogin: (name: string) => Promise<void>;
  isSubmitting: boolean;
  serverError: string | null;
}

export function LoginView({ onLogin, isSubmitting, serverError }: LoginViewProps) {
  const [name, setName] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const check = validateStudentName(name);
    if (!check.valid) {
      setLocalError(check.error ?? 'Խնդրում ենք մուտքագրել Ձեր անունը։');
      return;
    }
    setLocalError(null);
    await onLogin(check.trimmed);
  };

  const displayError = localError ?? serverError;

  return (
    <div className="min-h-screen bg-canvas text-ink">
      {/* Subtle Top Academic Bar */}
      <div className="border-b border-hairline bg-surface">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between px-4 sm:px-6 lg:px-10">
          <div className="flex items-center gap-2.5">
            <span aria-hidden="true" className="inline-block h-5 w-1 rounded-xs bg-ufar-crimson" />
            <span className="font-editorial text-base font-bold text-ufar-navy sm:text-lg">
              UFAR Հասարակագիտություն
            </span>
          </div>
          <span className="hidden text-xs font-medium text-ink-muted sm:inline">
            Ընդունելության քննության նախապատրաստական հարթակ
          </span>
        </div>
      </div>

      <main className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 sm:py-12 lg:px-10 lg:py-16">
        <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-12 lg:gap-12">
          {/* Left Column: Editorial Introduction & Official Exam Structure */}
          <section className="lg:col-span-7">
            <p className="text-xs font-semibold uppercase tracking-wider text-ufar-crimson">
              Հայաստանում Ֆրանսիական համալսարան · Ընդունելության քննություն
            </p>
            <h1 className="mt-3 font-editorial text-3xl font-bold leading-tight text-ufar-navy sm:text-4xl lg:text-[42px]">
              Համակարգված պատրաստություն «Հասարակագիտություն» առարկայի քննությանը
            </h1>
            <p className="mt-4 max-w-2xl text-base leading-7 text-ink-muted">
              Ամբողջ ակադեմիական բովանդակությունը կազմված է քննական 3 պաշտոնական դասագրքերի և
              UFAR-ի իրական թեստերի հիման վրա՝ պահպանելով 100-միավորանոց ձևաչափը, վերլուծական
              բարդությունն ու դասագրքային ճշգրիտ հղումները։
            </p>

            {/* Official Exam Blueprint Strip */}
            <div className="mt-8 grid grid-cols-1 gap-4 border-y border-hairline py-6 sm:grid-cols-3">
              <div>
                <p className="font-sans text-2xl font-bold text-ufar-navy tabular-nums">
                  75 հարց
                </p>
                <p className="mt-1 text-sm font-medium text-ink">100 առավելագույն միավոր</p>
                <p className="mt-0.5 text-xs text-ink-muted">
                  60×1մ · 10×2մ · 5×4մ համապատասխանեցում
                </p>
              </div>
              <div>
                <p className="font-sans text-2xl font-bold text-ufar-navy tabular-nums">
                  2 ժ 30 ր
                </p>
                <p className="mt-1 text-sm font-medium text-ink">Իրական քննական ռեժիմ</p>
                <p className="mt-0.5 text-xs text-ink-muted">
                  Ինչպես նաև 45-րոպեանոց էքսպրես տարբերակ
                </p>
              </div>
              <div>
                <p className="font-sans text-2xl font-bold text-ufar-navy tabular-nums">
                  3 դասագիրք
                </p>
                <p className="mt-1 text-sm font-medium text-ink">9, 10 և 11-րդ դասարաններ</p>
                <p className="mt-0.5 text-xs text-ink-muted">
                  Ուղիղ PDF էջերի հղումներով և կոնսպեկտներով
                </p>
              </div>
            </div>

            {/* Key Capabilities */}
            <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div className="flex items-start gap-3">
                <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-ufar-navy" aria-hidden="true" />
                <div>
                  <h2 className="font-sans text-sm font-semibold text-ufar-navy">
                    Gemini AI անհատական ուսուցիչ
                  </h2>
                  <p className="mt-1 text-sm leading-6 text-ink-muted">
                    Ակնթարթորեն բացատրում է յուրաքանչյուր սխալ՝ մատնանշելով դասագրքի էջը, և
                    գեներացնում է նոր, չկրկնվող հարցեր։
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <Clock className="mt-0.5 h-5 w-5 shrink-0 text-ufar-navy" aria-hidden="true" />
                <div>
                  <h2 className="font-sans text-sm font-semibold text-ufar-navy">
                    Ավտոմատ պահպանում սերվերում
                  </h2>
                  <p className="mt-1 text-sm leading-6 text-ink-muted">
                    Մուտք գործեք միայն Ձեր անունով՝ առանց գաղտնաբառի։ Առաջադիմությունն ու սխալների
                    բանկը պահպանվում են ավտոմատ։
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-ufar-navy" aria-hidden="true" />
                <div>
                  <h2 className="font-sans text-sm font-semibold text-ufar-navy">
                    Սխալների բանկ և կրկնություն
                  </h2>
                  <p className="mt-1 text-sm leading-6 text-ink-muted">
                    Բոլոր բաց թողնված հարցերը հավաքվում են մեկ տեղում՝ կրկին լուծելու և
                    վերջնականապես ամրապնդելու համար։
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <BookOpen className="mt-0.5 h-5 w-5 shrink-0 text-ufar-navy" aria-hidden="true" />
                <div>
                  <h2 className="font-sans text-sm font-semibold text-ufar-navy">
                    Կոնսպեկտների գրադարան
                  </h2>
                  <p className="mt-1 text-sm leading-6 text-ink-muted">
                    Յուրաքանչյուր դասի հակիրճ տեսական ամփոփումը, եզրույթներն ու ուղիղ անցումը
                    դասագրքի կոնկրետ PDF էջին։
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* Right Column: Name-Only Login Card */}
          <section className="lg:col-span-5">
            <div className="rounded-lg border border-hairline bg-surface p-6 shadow-xs sm:p-8">
              <h2 className="font-editorial text-2xl font-bold text-ufar-navy">
                Մուտք հարթակ
              </h2>
              <p className="mt-2 text-sm leading-6 text-ink-muted">
                Գրեք Ձեր անունը՝ ուսումնառությունը սկսելու կամ նախորդ առաջադիմությունը
                վերականգնելու համար։ Գաղտնաբառ չի պահանջվում։
              </p>

              <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
                <div>
                  <label
                    htmlFor="student-name-input"
                    className="block text-sm font-medium text-ufar-navy"
                  >
                    Դիմորդի անուն (կամ անուն և ազգանուն)
                  </label>
                  <input
                    id="student-name-input"
                    name="studentName"
                    type="text"
                    autoComplete="name"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (localError) setLocalError(null);
                    }}
                    placeholder="Օրինակ՝ Անի Մարտիրոսյան"
                    aria-invalid={Boolean(displayError)}
                    aria-describedby={displayError ? 'student-name-error' : undefined}
                    className="mt-2 block min-h-12 w-full rounded-md border border-hairline bg-canvas px-4 text-base text-ink placeholder:text-ink-muted/70 focus:border-ufar-navy focus:bg-surface focus:outline-none"
                  />
                  {displayError && (
                    <p
                      id="student-name-error"
                      role="alert"
                      className="mt-2 text-sm font-medium text-ufar-crimson"
                    >
                      {displayError}
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-md bg-ufar-navy px-5 text-sm font-semibold text-white transition-colors hover:bg-ufar-navy-hover disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <span>{isSubmitting ? 'Բեռնվում է պրոֆիլը...' : 'Սկսել կամ շարունակել'}</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </form>

              <div className="mt-6 border-t border-hairline pt-5">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                  Քննական ծրագրի 3 հիմնական դասագրքերը
                </p>
                <ul className="mt-3 space-y-2.5">
                  {TEXTBOOK_LIST.map((book) => (
                    <li key={book.id} className="text-xs leading-5 text-ink-muted">
                      <span className="font-semibold text-ufar-navy">{book.shortTitle}</span> ·{' '}
                      {book.authors} ({book.publisherYear})
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
