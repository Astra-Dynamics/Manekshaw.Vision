import React, { useState, useEffect, useCallback, useRef } from 'react';
import { LandingPage } from './components/LandingPage';
import { AuthProvider, useAuth } from './context/AuthContext';
import { getSafeRedirectUrl, isExternalUrl } from './lib/redirect';
import { getSharedThemeCookie, setSharedThemeCookie } from './services/supabaseClient';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ThemeMode } from './types';

// Runs inside AuthProvider so /auth/callback waits for Supabase session exchange
const AuthCallbackRedirect: React.FC<{ onDone: (returnTo: string) => void }> = ({ onDone }) => {
  const { user, loading } = useAuth();
  const doneRef = useRef(false);

  const finish = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    let returnTo = '/dashboard';
    try {
      const saved = getSafeRedirectUrl(sessionStorage.getItem('manvis_oauth_return_to'));
      sessionStorage.removeItem('manvis_oauth_return_to');
      if (saved) {
        returnTo = saved;
      }
    } catch {
      // Ignore storage errors
    }
    onDone(returnTo);
  }, [onDone]);

  useEffect(() => {
    if (user || !loading) {
      finish();
      return;
    }
    const timer = setTimeout(finish, 5000);
    return () => clearTimeout(timer);
  }, [user, loading, finish]);

  return (
    <div className="w-full min-h-screen bg-[#06090e] flex items-center justify-center font-mono text-xs text-sky-400">
      <div className="flex flex-col items-center gap-2">
        <div className="w-8 h-8 rounded-full border-2 border-sky-400/20 border-t-sky-400 animate-spin" />
        <span>COMPLETING SIGN IN...</span>
      </div>
    </div>
  );
};

// Code-split / Lazy-loaded components for optimal initial landing bundle
const TacticalDashboard = React.lazy(() => import('./components/TacticalDashboard').then(m => ({ default: m.TacticalDashboard })));
const AuthModal = React.lazy(() => import('./components/AuthModal').then(m => ({ default: m.AuthModal })));
const AuthPage = React.lazy(() => import('./components/AuthPage').then(m => ({ default: m.AuthPage })));
const StatusDiag = React.lazy(() => import('./pages/StatusDiag').then(m => ({ default: m.StatusDiag })));
const PrivacyPolicy = React.lazy(() => import('./pages/PrivacyPolicy').then(m => ({ default: m.PrivacyPolicy })));
const TermsOfService = React.lazy(() => import('./pages/TermsOfService').then(m => ({ default: m.TermsOfService })));
const AboutPage = React.lazy(() => import('./pages/AboutPage').then(m => ({ default: m.AboutPage })));
const SdgsPage = React.lazy(() => import('./pages/SdgsPage').then(m => ({ default: m.SdgsPage })));
const FaqPage = React.lazy(() => import('./pages/FaqPage').then(m => ({ default: m.FaqPage })));
const TheatrePage = React.lazy(() => import('./pages/TheatrePage').then(m => ({ default: m.TheatrePage })));
const NotFoundPage = React.lazy(() => import('./pages/NotFoundPage').then(m => ({ default: m.NotFoundPage })));

export const App: React.FC = () => {
  // Routing State: '/' for Landing Page, '/dashboard' for live map
  const [currentPath, setCurrentPath] = useState<string>(() => window.location.pathname);
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const fromCookie = getSharedThemeCookie();
      if (fromCookie) return fromCookie;
      return (localStorage.getItem('manvis_theme_mode') as ThemeMode) || 'dark';
    } catch {
      return 'dark';
    }
  });

  // Keep DOM root theme attributes synchronized with zero-FOUT pre-paint script
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('theme-switching');
    root.setAttribute('data-theme', theme);
    root.classList.toggle('dark', theme === 'dark');
    root.classList.toggle('light', theme === 'light');
    document.body.className = theme === 'light' ? 'light-theme' : 'dark-theme';
    document.body.style.background = theme === 'light' ? '#faf9f5' : '#090b0f';
    setSharedThemeCookie(theme);
    try {
      localStorage.setItem('manvis_theme_mode', theme);
      localStorage.setItem('manvis_theme', theme);
    } catch {
      // Ignore storage errors
    }
    const raf = window.requestAnimationFrame(() => root.classList.remove('theme-switching'));
    return () => window.cancelAnimationFrame(raf);
  }, [theme]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);
  const [authModalMode, setAuthModalMode] = useState<'signin' | 'signup'>('signin');
  const [authReturnTo, setAuthReturnTo] = useState<string>(() => {
    try {
      const fromQuery = getSafeRedirectUrl(new URLSearchParams(window.location.search).get('redirect'));
      if (fromQuery) {
        sessionStorage.setItem('manvis_oauth_return_to', fromQuery);
        return fromQuery;
      }
      const saved = getSafeRedirectUrl(sessionStorage.getItem('manvis_oauth_return_to'));
      if (saved) return saved;
    } catch {
      // Ignore storage errors
    }
    return '/dashboard';
  });

  // Canonical casing & duplicate redirects
  useEffect(() => {
    if (window.location.pathname === '/Dashboard') {
      window.history.replaceState({}, '', '/dashboard');
      setCurrentPath('/dashboard');
    }
    if (window.location.pathname.toLowerCase() === '/methodology') {
      window.history.replaceState({}, '', '/about');
      setCurrentPath('/about');
    }
    if (window.location.pathname.toLowerCase() === '/faqs') {
      window.history.replaceState({}, '', '/faq');
      setCurrentPath('/faq');
    }
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      setCurrentPath(window.location.pathname);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const isDashboard = currentPath.toLowerCase().startsWith('/dashboard');
  const isTheatre =
    currentPath.toLowerCase().startsWith('/theatre') ||
    currentPath.toLowerCase().startsWith('/forums');
  const isAuthPage = ['/login', '/signin', '/signup', '/auth'].includes(currentPath.toLowerCase());

  const [forumsReturnTo, setForumsReturnTo] = useState<string>(() => {
    try {
      const saved = sessionStorage.getItem('manvis_forums_return_to');
      if (
        saved &&
        saved.startsWith('/') &&
        !saved.startsWith('//') &&
        !saved.toLowerCase().startsWith('/theatre') &&
        !saved.toLowerCase().startsWith('/forums')
      ) {
        return saved;
      }
    } catch {
      // Ignore storage errors
    }
    return '/';
  });

  // Mark /login, /signup, and /theatre as noindex, follow without blocking in robots.txt
  useEffect(() => {
    let robotsMeta = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
    if (isAuthPage || isTheatre) {
      if (!robotsMeta) {
        robotsMeta = document.createElement('meta');
        robotsMeta.setAttribute('name', 'robots');
        document.head.appendChild(robotsMeta);
      }
      robotsMeta.setAttribute('content', 'noindex, follow');
    } else if (robotsMeta) {
      robotsMeta.setAttribute('content', 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1');
    }
  }, [isAuthPage, isTheatre]);

  // Capture validated ?redirect= on universal auth routes (/login, /signin, /signup, /auth)
  useEffect(() => {
    if (!isAuthPage) return;
    try {
      const param = new URLSearchParams(window.location.search).get('redirect');
      const safe = getSafeRedirectUrl(param);
      if (safe) {
        setAuthReturnTo(safe);
        sessionStorage.setItem('manvis_oauth_return_to', safe);
      }
    } catch {
      // Ignore URL parsing errors
    }
  }, [isAuthPage]);

  const handleAuthCallbackDone = useCallback((returnTo: string) => {
    if (isExternalUrl(returnTo)) {
      window.location.assign(returnTo);
      return;
    }
    window.history.replaceState({}, '', returnTo);
    setCurrentPath(returnTo.split('?')[0].split('#')[0] || '/');
  }, []);

  const handleLaunchDashboard = useCallback(() => {
    window.history.pushState({}, '', '/dashboard');
    setCurrentPath('/dashboard');
    window.scrollTo(0, 0);
  }, []);

  const handleNavigateTheatre = useCallback(() => {
    const fromPath = window.location.pathname || '/';
    const lowerFrom = fromPath.toLowerCase();
    if (!lowerFrom.startsWith('/theatre') && !lowerFrom.startsWith('/forums')) {
      setForumsReturnTo(fromPath);
      try {
        sessionStorage.setItem('manvis_forums_return_to', fromPath);
      } catch {
        // Ignore storage errors
      }
    }
    window.history.pushState({}, '', '/forums');
    setCurrentPath('/forums');
    window.scrollTo(0, 0);
  }, []);

  const handleNavigateBackFromForums = useCallback(() => {
    let target = forumsReturnTo;
    if (!target || target.toLowerCase().startsWith('/theatre') || target.toLowerCase().startsWith('/forums')) {
      try {
        if (document.referrer) {
          const refUrl = new URL(document.referrer);
          if (refUrl.origin === window.location.origin) {
            const refPath = refUrl.pathname || '/';
            const lowerRef = refPath.toLowerCase();
            if (!lowerRef.startsWith('/theatre') && !lowerRef.startsWith('/forums')) {
              target = refPath;
            }
          }
        }
      } catch {
        // Ignore URL parsing errors
      }
    }
    if (!target || !target.startsWith('/') || target.startsWith('//')) {
      target = '/';
    }
    window.history.pushState({}, '', target);
    setCurrentPath(target);
    window.scrollTo(0, 0);
  }, [forumsReturnTo]);

  const handleNavigate = useCallback((path: string) => {
    window.history.pushState({}, '', path);
    setCurrentPath(path.split('?')[0].split('#')[0] || '/');
    window.scrollTo(0, 0);
  }, []);

  const handleNavigateHome = useCallback(() => {
    handleNavigate('/');
  }, [handleNavigate]);

  const handleNavigateLogin = useCallback((mode: 'signin' | 'signup' = 'signin') => {
    const fromFull = `${window.location.pathname || '/'}${window.location.search || ''}${window.location.hash || ''}`;
    const lowerFrom = (window.location.pathname || '/').toLowerCase();
    const safeReturn =
      ['/login', '/signin', '/signup', '/auth', '/auth/callback'].includes(lowerFrom)
        ? authReturnTo
        : fromFull;
    setAuthReturnTo(safeReturn);
    try {
      sessionStorage.setItem('manvis_oauth_return_to', safeReturn);
    } catch {
      // Ignore storage errors
    }
    const target = mode === 'signup' ? '/signup' : '/login';
    window.history.pushState({}, '', target);
    setCurrentPath(target);
    window.scrollTo(0, 0);
  }, [authReturnTo]);

  const handleAuthBack = useCallback(() => {
    const safe = getSafeRedirectUrl(authReturnTo) || '/';
    if (isExternalUrl(safe)) {
      window.location.assign(safe);
      return;
    }
    window.history.pushState({}, '', safe);
    setCurrentPath(safe.split('?')[0].split('#')[0] || '/');
    window.scrollTo(0, 0);
  }, [authReturnTo]);

  const handleAuthSuccess = useCallback(() => {
    const safe = getSafeRedirectUrl(authReturnTo) || '/dashboard';
    try {
      sessionStorage.removeItem('manvis_oauth_return_to');
    } catch {
      // Ignore storage errors
    }
    if (isExternalUrl(safe)) {
      window.location.assign(safe);
      return;
    }
    window.history.pushState({}, '', safe);
    setCurrentPath(safe.split('?')[0].split('#')[0] || '/');
    window.scrollTo(0, 0);
  }, [authReturnTo]);

  const handleOpenAuth = useCallback((mode: 'signin' | 'signup' = 'signin') => {
    setAuthModalMode(mode);
    setIsAuthModalOpen(true);
  }, []);

  const pageFallback = (
    <div className="w-full min-h-screen bg-[#06090e] flex items-center justify-center font-mono text-xs text-sky-400">
      <div className="flex flex-col items-center gap-2">
        <div className="w-8 h-8 rounded-full border-2 border-sky-400/20 border-t-sky-400 animate-spin" />
        <span>LOADING SECTOR MODULE...</span>
      </div>
    </div>
  );

  const dashboardFallback = (
    <div className="w-full h-full min-h-screen bg-[#06090e] flex items-center justify-center font-mono text-xs text-sky-400">
      <div className="flex flex-col items-center gap-2">
        <div className="w-8 h-8 rounded-full border-2 border-sky-400/20 border-t-sky-400 animate-spin" />
        <span>INITIALIZING TACTICAL VECTOR TILES & TELEMETRY...</span>
      </div>
    </div>
  );

  const renderRoute = () => {
  if (currentPath.toLowerCase().startsWith('/auth/callback')) {
    return <AuthCallbackRedirect onDone={handleAuthCallbackDone} />;
  }

  if (isAuthPage) {
    return (
      <React.Suspense fallback={pageFallback}>
        <AuthPage
          initialMode={currentPath.toLowerCase() === '/signup' ? 'signup' : 'signin'}
          onNavigateHome={handleNavigateHome}
          onNavigateDashboard={handleLaunchDashboard}
          onAuthSuccess={handleAuthSuccess}
          onBack={handleAuthBack}
        />
      </React.Suspense>
    );
  }

  if (currentPath.toLowerCase() === '/privacy' || currentPath.toLowerCase() === '/privacy-policy') {
    return (
      <React.Suspense fallback={pageFallback}>
        <PrivacyPolicy
          onNavigateHome={handleNavigateHome}
          onNavigateDashboard={handleLaunchDashboard}
        />
      </React.Suspense>
    );
  }

  if (currentPath.toLowerCase() === '/terms' || currentPath.toLowerCase() === '/terms-of-service') {
    return (
      <React.Suspense fallback={pageFallback}>
        <TermsOfService
          onNavigateHome={handleNavigateHome}
          onNavigateDashboard={handleLaunchDashboard}
        />
      </React.Suspense>
    );
  }

  if (currentPath.toLowerCase() === '/status') {
    return (
      <React.Suspense fallback={pageFallback}>
        <StatusDiag
          onNavigateHome={handleNavigateHome}
          onNavigateDashboard={handleLaunchDashboard}
          theme={theme}
        />
      </React.Suspense>
    );
  }

  if (currentPath.toLowerCase() === '/about' || currentPath.toLowerCase() === '/methodology') {
    return (
      <React.Suspense fallback={pageFallback}>
        <AboutPage
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onNavigate={handleNavigate}
          onNavigateDashboard={handleLaunchDashboard}
          onNavigateTheatre={handleNavigateTheatre}
          onNavigateLogin={handleNavigateLogin}
        />
      </React.Suspense>
    );
  }

  if (currentPath.toLowerCase() === '/sdgs') {
    return (
      <React.Suspense fallback={pageFallback}>
        <SdgsPage
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onNavigate={handleNavigate}
          onNavigateDashboard={handleLaunchDashboard}
          onNavigateTheatre={handleNavigateTheatre}
          onNavigateLogin={handleNavigateLogin}
        />
      </React.Suspense>
    );
  }

  if (currentPath.toLowerCase() === '/faq' || currentPath.toLowerCase() === '/faqs') {
    return (
      <React.Suspense fallback={pageFallback}>
        <FaqPage
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onNavigate={handleNavigate}
          onNavigateDashboard={handleLaunchDashboard}
          onNavigateTheatre={handleNavigateTheatre}
          onNavigateLogin={handleNavigateLogin}
        />
      </React.Suspense>
    );
  }

  if (isTheatre) {
    return (
      <React.Suspense fallback={pageFallback}>
        <TheatrePage
          onNavigateHome={handleNavigateHome}
          onNavigateDashboard={handleLaunchDashboard}
          onNavigateBack={handleNavigateBackFromForums}
        />
      </React.Suspense>
    );
  }

  const isHome = currentPath === '/' || currentPath === '';
  if (!isDashboard && !isHome) {
    return (
      <React.Suspense fallback={pageFallback}>
        <NotFoundPage
          onNavigateHome={handleNavigateHome}
          onNavigateDashboard={handleLaunchDashboard}
        />
      </React.Suspense>
    );
  }

  if (!isDashboard) {
    return (
      <div className="w-full min-h-screen overflow-y-auto">
        <LandingPage
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onNavigate={handleNavigate}
          onLaunchDashboard={handleLaunchDashboard}
          onNavigateTheatre={handleNavigateTheatre}
          onOpenAuthModal={() => handleOpenAuth('signin')}
          onNavigateLogin={handleNavigateLogin}
        />
        <React.Suspense fallback={null}>
          {isAuthModalOpen && (
            <AuthModal
              isOpen={isAuthModalOpen}
              onClose={() => setIsAuthModalOpen(false)}
              defaultMode={authModalMode}
            />
          )}
        </React.Suspense>
      </div>
    );
  }

  return (
    <React.Suspense fallback={dashboardFallback}>
      <TacticalDashboard
        onNavigateHome={handleNavigateHome}
        onNavigateLogin={handleNavigateLogin}
      />
    </React.Suspense>
  );
  };

  return (
    <ErrorBoundary>
      {currentPath !== '/' && currentPath !== '' && (
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[99999] focus:px-3 focus:py-2 focus:rounded focus:bg-sky-500 focus:text-slate-950 focus:font-mono focus:text-xs focus:font-bold focus:outline-none focus:ring-2 focus:ring-white"
        >
          Skip to content
        </a>
      )}
      <AuthProvider>{renderRoute()}</AuthProvider>
    </ErrorBoundary>
  );
};

export default App;
