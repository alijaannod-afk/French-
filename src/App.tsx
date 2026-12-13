import { useCallback, useEffect, useState } from 'react';
import { getActiveMistakes } from './lib/progressStats';
import type { StudentProfile, TextbookId } from './types/curriculum';
import { fetchStudentProfile, loginStudent } from './services/api';
import { LoginView } from './components/LoginView';
import { TopBar, type AppView } from './components/TopBar';
import { DashboardView } from './components/DashboardView';
import { ChapterPracticeView } from './components/ChapterPracticeView';
import { MockExamView } from './components/MockExamView';
import { MistakesBankView } from './components/MistakesBankView';
import { StudyNotesView } from './components/StudyNotesView';
import { PdfViewerModal, type PdfViewerTarget } from './components/PdfViewerModal';

const LAST_SLUG_STORAGE_KEY = 'ufar_ss_last_student_slug';

export default function App() {
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [bootstrapping, setBootstrapping] = useState(true);
  const [loginPending, setLoginPending] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<AppView>('dashboard');
  const [practiceTarget, setPracticeTarget] = useState<{
    textbookId: TextbookId;
    chapterId?: string;
  }>({ textbookId: 'grade9' });
  const [pdfTarget, setPdfTarget] = useState<PdfViewerTarget | null>(null);

  const handleLogin = useCallback(async (name: string) => {
    setLoginPending(true);
    setLoginError(null);
    try {
      const res = await loginStudent(name);
      setProfile(res.profile);
      try {
        window.localStorage.setItem(LAST_SLUG_STORAGE_KEY, res.profile.slug);
      } catch {
        // Ignore storage restrictions in private contexts
      }
    } catch (err: unknown) {
      setLoginError(
        err instanceof Error ? err.message : 'Մուտքի ժամանակ առաջացավ սխալ։',
      );
    } finally {
      setLoginPending(false);
    }
  }, []);

  // Restore last student from server on reload (or support ?autostart=1 for automated checks)
  useEffect(() => {
    let active = true;

    async function init() {
      try {
        const params = new URLSearchParams(window.location.search);
        if (params.get('autostart') === '1') {
          const res = await loginStudent('Անի Մարտիրոսյան');
          if (!active) return;
          setProfile(res.profile);
          try {
            window.localStorage.setItem(LAST_SLUG_STORAGE_KEY, res.profile.slug);
          } catch {
            // ignore
          }
          return;
        }

        let savedSlug: string | null = null;
        try {
          savedSlug = window.localStorage.getItem(LAST_SLUG_STORAGE_KEY);
        } catch {
          savedSlug = null;
        }

        if (savedSlug) {
          const res = await fetchStudentProfile(savedSlug);
          if (!active) return;
          setProfile(res.profile);
        }
      } catch {
        // Profile not found or server unavailable -> stay on LoginView cleanly
      } finally {
        if (active) setBootstrapping(false);
      }
    }

    void init();
    return () => {
      active = false;
    };
  }, []);

  const handleLogout = () => {
    setProfile(null);
    setActiveView('dashboard');
    try {
      window.localStorage.removeItem(LAST_SLUG_STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [activeView]);

  const handlePracticeChapter = (chapterId: string, textbookId: TextbookId) => {
    setPracticeTarget({ chapterId, textbookId });
    setActiveView('practice');
  };

  if (bootstrapping) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-4">
        <div className="text-center">
          <p className="font-editorial text-lg font-bold text-ufar-navy">
            UFAR Հասարակագիտություն
          </p>
          <p className="mt-2 text-sm text-ink-muted">Վերականգնվում է Ձեր առաջադիմությունը...</p>
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <LoginView
        onLogin={handleLogin}
        isSubmitting={loginPending}
        serverError={loginError}
      />
    );
  }

  const activeMistakesCount = getActiveMistakes(profile).length;

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <TopBar
        studentName={profile.displayName}
        activeView={activeView}
        activeMistakesCount={activeMistakesCount}
        onNavigate={setActiveView}
        onLogout={handleLogout}
      />

      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 sm:py-8 lg:px-10">
        {activeView === 'dashboard' && (
          <DashboardView
            profile={profile}
            onNavigate={setActiveView}
            onPracticeChapter={handlePracticeChapter}
            onOpenPdf={setPdfTarget}
          />
        )}

        {activeView === 'practice' && (
          <ChapterPracticeView
            key={`${practiceTarget.textbookId}-${practiceTarget.chapterId ?? 'default'}`}
            profile={profile}
            initialTextbookId={practiceTarget.textbookId}
            initialChapterId={practiceTarget.chapterId}
            onProfileUpdate={setProfile}
            onOpenPdf={setPdfTarget}
          />
        )}

        {activeView === 'exam' && (
          <MockExamView
            profile={profile}
            onProfileUpdate={setProfile}
            onOpenPdf={setPdfTarget}
          />
        )}

        {activeView === 'mistakes' && (
          <MistakesBankView
            profile={profile}
            onProfileUpdate={setProfile}
            onPracticeChapter={handlePracticeChapter}
            onOpenPdf={setPdfTarget}
          />
        )}

        {activeView === 'notes' && (
          <StudyNotesView
            onPracticeChapter={handlePracticeChapter}
            onOpenPdf={setPdfTarget}
          />
        )}
      </main>

      <PdfViewerModal target={pdfTarget} onClose={() => setPdfTarget(null)} />
    </div>
  );
}
