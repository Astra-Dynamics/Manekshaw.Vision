import React, { useState, useMemo, useEffect } from 'react';
import {
  Eye,
  EyeOff,
  AlertCircle,
  CheckCircle2,
  ArrowLeft,
  ChevronRight,
  Moon,
  Sun,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ThemeMode } from '../types';
import { getPasswordConditions } from './PasswordRequirements';
import { GoogleSignInButton } from './GoogleSignInButton';
import { GithubSignInButton } from './GithubSignInButton';

interface AuthPageProps {
  onNavigateHome: () => void;
  onNavigateDashboard: () => void;
  onAuthSuccess?: () => void;
  initialMode?: 'signin' | 'signup' | 'forgot';
}

const AuthPageInner: React.FC<AuthPageProps> = ({
  onNavigateHome,
  onNavigateDashboard,
  onAuthSuccess,
  initialMode = 'signin'
}) => {
  const { signIn, signUp, signInWithGoogle, signInWithGithub, resetPassword, isConfigured } = useAuth();
  const handleCompleteAuth = onAuthSuccess || onNavigateDashboard;
  const [mode, setMode] = useState<'signin' | 'signup' | 'forgot'>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, gx: 50, gy: 40 });

  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      return (localStorage.getItem('manvis_theme_mode') as ThemeMode) || 'dark';
    } catch {
      return 'dark';
    }
  });
  const isLight = theme === 'light';
  const toggleTheme = () => {
    setTheme((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem('manvis_theme_mode', next);
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const isSignUp = mode === 'signup';
  const conditions = useMemo(
    () => getPasswordConditions(password, fullName, isSignUp),
    [password, fullName, isSignUp]
  );
  const allConditionsMet = conditions.every((c) => c.satisfied);
  const [shakeActive, setShakeActive] = useState(false);

  const triggerShake = () => {
    setShakeActive(false);
    requestAnimationFrame(() => {
      setShakeActive(true);
    });
  };

  useEffect(() => {
    if (shakeActive) {
      const timer = setTimeout(() => setShakeActive(false), 400);
      return () => clearTimeout(timer);
    }
  }, [shakeActive]);

  const handlePortraitMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    setTilt({
      rx: (0.5 - py) * 12,
      ry: (px - 0.5) * 14,
      gx: px * 100,
      gy: py * 100,
    });
  };

  const handlePortraitLeave = () => {
    setTilt({ rx: 0, ry: 0, gx: 50, gy: 40 });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!email.trim()) {
      setErrorMsg('Enter an email address');
      return;
    }

    if (mode === 'forgot') {
      setLoading(true);
      try {
        const { error } = await resetPassword(email.trim());
        if (error) {
          setErrorMsg(error.message || 'Could not send reset link. Try again.');
        } else {
          setSuccessMsg('A password reset link has been sent to your email.');
        }
      } catch (err: any) {
        setErrorMsg(err.message || 'An error occurred.');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!password.trim()) {
      setErrorMsg('Enter a password');
      triggerShake();
      return;
    }

    if (mode === 'signup' && !allConditionsMet) {
      setErrorMsg('Please satisfy all password conditions before proceeding.');
      triggerShake();
      return;
    }

    setLoading(true);

    try {
      if (mode === 'signin') {
        const { error } = await signIn(email.trim(), password);
        if (error) {
          setErrorMsg(error.message || 'Incorrect email or password');
        } else {
          setSuccessMsg('Signed in successfully');
          setTimeout(() => {
            handleCompleteAuth();
          }, 600);
        }
      } else {
        if (!fullName.trim()) {
          setErrorMsg('Enter your name');
          setLoading(false);
          return;
        }

        const { error, user } = await signUp(email.trim(), password, fullName.trim());
        if (error) {
          setErrorMsg(error.message || 'Could not create account');
        } else {
          if (user && !user.confirmed_at && user.identities?.length) {
            setSuccessMsg('Account created. Check your email to confirm your account.');
          } else {
            setSuccessMsg('Account created successfully');
            setTimeout(() => {
              handleCompleteAuth();
            }, 800);
          }
        }
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'An unexpected error occurred');
    } finally {
      setLoading(false);
    }
  };

  const ui = isLight
    ? {
        page: 'bg-[#FAF9F5] text-[#1F1E1D]',
        card: 'bg-white border-[#E8E6DC] shadow-[0_24px_64px_-24px_rgba(31,30,29,0.16)]',
        showcase: 'bg-[#F5F4ED] border-[#E8E6DC]',
        input: 'bg-[#FAF9F5] border-[#D6D3C6] text-[#1F1E1D] placeholder-[#75746E] focus:border-[#C6613F] focus:ring-[#C6613F]/30',
        label: 'text-[#5E5D59]',
        muted: 'text-[#75746E]',
        divider: 'border-[#E8E6DC]',
        dividerText: 'bg-white text-[#75746E]',
        accent: 'text-[#A6492A]',
        accentBtn: 'bg-[#C6613F] hover:bg-[#B5552F] text-white',
        iconBtn: 'border-[#E8E6DC] bg-white text-[#5E5D59] hover:text-[#1F1E1D] hover:border-[#D6D3C6]',
        ringColor: 'rgba(198,97,63,0.22)',
        ringDash: 'rgba(31,30,29,0.14)',
        gridLine: 'rgba(31,30,29,0.045)',
        sheen: 'rgba(255,255,255,0.45)',
      }
    : {
        page: 'bg-[#090B0F] text-[#F1F5F9]',
        card: 'bg-[#0F1218] border-white/[0.08] shadow-[0_28px_80px_-24px_rgba(0,0,0,0.85)]',
        showcase: 'bg-[#0B0E14] border-white/[0.07]',
        input: 'bg-[#151922] border-white/[0.12] text-[#F1F5F9] placeholder-[#64748B] focus:border-[#60A5FA] focus:ring-[#60A5FA]/25',
        label: 'text-[#CBD5E1]',
        muted: 'text-[#64748B]',
        divider: 'border-white/[0.08]',
        dividerText: 'bg-[#0F1218] text-[#64748B]',
        accent: 'text-[#60A5FA]',
        accentBtn: 'bg-[#3B82F6] hover:bg-[#60A5FA] text-white',
        iconBtn: 'border-white/[0.08] bg-[#131720] text-[#94A3B8] hover:text-[#F1F5F9] hover:border-white/[0.16]',
        ringColor: 'rgba(96,165,250,0.28)',
        ringDash: 'rgba(255,255,255,0.12)',
        gridLine: 'rgba(255,255,255,0.03)',
        sheen: 'rgba(96,165,250,0.18)',
      };

  const switchMode = (next: 'signin' | 'signup' | 'forgot') => {
    setMode(next);
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  return (
    <div className={`min-h-screen w-full flex flex-col font-sans transition-colors relative overflow-hidden ${ui.page}`}>
      {/* Subtle architectural background grid */}
      <div
        className="pointer-events-none fixed inset-0"
        aria-hidden="true"
        style={{
          backgroundImage: `linear-gradient(to right, ${ui.gridLine} 1px, transparent 1px), linear-gradient(to bottom, ${ui.gridLine} 1px, transparent 1px)`,
          backgroundSize: '64px 64px',
        }}
      />

      {/* Minimal Top Bar */}
      <header className="relative z-10 w-full px-5 sm:px-8 py-4 flex items-center justify-between">
        <button
          type="button"
          onClick={onNavigateHome}
          className={`inline-flex items-center gap-2 text-xs font-mono transition-colors cursor-pointer group ${ui.muted} hover:opacity-90`}
        >
          <ArrowLeft size={14} className="group-hover:-translate-x-0.5 transition-transform" />
          <span>Back</span>
        </button>

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={isLight ? 'Switch to dark mode' : 'Switch to light mode'}
          title={isLight ? 'Switch to dark mode' : 'Switch to dark mode'}
          className={`inline-flex items-center justify-center w-8 h-8 rounded-lg border transition-colors cursor-pointer ${ui.iconBtn}`}
        >
          {isLight ? <Moon size={14} strokeWidth={1.75} /> : <Sun size={14} strokeWidth={1.75} />}
        </button>
      </header>

      {/* Main Split Card */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 pb-6 pt-1">
        <div className={`w-full max-w-[960px] rounded-2xl border overflow-hidden grid grid-cols-1 lg:grid-cols-12 transition-colors ${ui.card}`}>
          {/* Left Column: Auth Form */}
          <div className={`lg:col-span-6 flex flex-col justify-center ${mode === 'signup' ? 'p-6 sm:px-8 sm:py-6' : 'p-7 sm:p-10'}`}>
            {/* Brand with Field Marshal Sam Manekshaw portrait */}
            <div className={`flex items-center gap-3 ${mode === 'signup' ? 'mb-4' : 'mb-7'}`}>
              <div className={`w-9 h-9 rounded-lg overflow-hidden border shrink-0 ${ui.divider}`}>
                <img
                  src="/logo.webp"
                  alt="Field Marshal Sam Manekshaw"
                  className="w-full h-full object-cover object-top"
                />
              </div>
              <span className="font-mono font-bold text-[13px] tracking-[0.09em]">
                MANEKSHAW<span className={ui.accent}>.</span>VISION
              </span>
            </div>

            {/* Heading */}
            <div className={mode === 'signup' ? 'mb-4' : 'mb-6'}>
              <h1 className="text-2xl font-semibold tracking-tight">
                {mode === 'signin'
                  ? 'Welcome back'
                  : mode === 'signup'
                  ? 'Create an account'
                  : 'Reset password'}
              </h1>
              <p className={`text-sm mt-1 ${ui.muted}`}>
                {mode === 'signin'
                  ? 'Sign in to continue to Manekshaw.Vision.'
                  : mode === 'signup'
                  ? 'Set up your account in a few seconds.'
                  : 'Enter your email and we will send a reset link.'}
              </p>
            </div>

            {!isConfigured && (
              <div className="mb-3 p-2 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-400 text-xs">
                Auth service is not configured in this environment.
              </div>
            )}

            {errorMsg && (
              <div className="mb-3 flex items-start gap-2 p-2 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-400 text-xs leading-relaxed">
                <AlertCircle size={14} className="shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {successMsg && (
              <div className="mb-3 flex items-start gap-2 p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-400 text-xs leading-relaxed">
                <CheckCircle2 size={14} className="shrink-0 mt-0.5" />
                <span>{successMsg}</span>
              </div>
            )}

            {/* OAuth Providers */}
            {mode !== 'forgot' && (
              <div className={mode === 'signup' ? 'mb-3.5' : 'mb-5'}>
                <div className={mode === 'signup' ? 'grid grid-cols-1 sm:grid-cols-2 gap-2' : 'space-y-2.5'}>
                  <GoogleSignInButton
                    onSuccess={() => {
                      setSuccessMsg('Signed in successfully');
                      setTimeout(() => handleCompleteAuth(), 600);
                    }}
                    onError={(msg) => setErrorMsg(msg)}
                    fallbackSignIn={signInWithGoogle}
                  />
                  <GithubSignInButton
                    onSuccess={() => {
                      setSuccessMsg('Signed in successfully');
                      setTimeout(() => handleCompleteAuth(), 600);
                    }}
                    onError={(msg) => setErrorMsg(msg)}
                    fallbackSignIn={signInWithGithub}
                  />
                </div>
                <div className={`relative ${mode === 'signup' ? 'pt-3 pb-0.5' : 'pt-3 pb-1'}`}>
                  <div className="absolute inset-0 top-2 flex items-center">
                    <div className={`w-full border-t ${ui.divider}`} />
                  </div>
                  <div className="relative flex justify-center text-[10px] uppercase font-mono tracking-widest">
                    <span className={`px-3 ${ui.dividerText}`}>or email</span>
                  </div>
                </div>
              </div>
            )}

            {/* Form */}
            <form onSubmit={handleSubmit} className={mode === 'signup' ? 'space-y-2.5' : 'space-y-3.5'}>
              {mode === 'signup' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className={`block text-xs font-medium mb-1 ${ui.label}`}>
                      Name
                    </label>
                    <input
                      type="text"
                      required
                      autoFocus
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Your name"
                      className={`w-full px-3 py-2 text-sm border rounded-lg outline-none focus:ring-2 transition-colors ${ui.input}`}
                    />
                  </div>
                  <div>
                    <label className={`block text-xs font-medium mb-1 ${ui.label}`}>
                      Email
                    </label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com"
                      className={`w-full px-3 py-2 text-sm border rounded-lg outline-none focus:ring-2 transition-colors ${ui.input}`}
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label className={`block text-xs font-medium mb-1.5 ${ui.label}`}>
                    Email
                  </label>
                  <input
                    type="email"
                    required
                    autoFocus
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    className={`w-full px-3.5 py-2.5 text-sm border rounded-lg outline-none focus:ring-2 transition-colors ${ui.input}`}
                  />
                </div>
              )}

              {mode !== 'forgot' && (
                <div>
                  <div className={`flex items-center justify-between ${mode === 'signup' ? 'mb-1' : 'mb-1.5'}`}>
                    <label className={`text-xs font-medium ${ui.label}`}>
                      Password
                    </label>
                    {mode === 'signin' && (
                      <button
                        type="button"
                        onClick={() => switchMode('forgot')}
                        className={`text-xs font-medium hover:underline cursor-pointer ${ui.accent}`}
                      >
                        Forgot?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className={`w-full pr-10 text-sm border rounded-lg outline-none focus:ring-2 transition-colors ${
                        mode === 'signup' ? 'px-3 py-2' : 'px-3.5 py-2.5'
                      } ${ui.input}`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className={`absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer ${ui.muted}`}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>
              )}

              {mode === 'signup' && (
                <div
                  className={`rounded-lg border px-2.5 py-2 ${ui.divider} ${
                    isLight ? 'bg-[#FAF9F5]' : 'bg-[#0B0E14]'
                  } ${shakeActive ? 'animate-shake' : ''}`}
                >
                  <div className="grid grid-cols-2 gap-x-2 gap-y-1">
                    {conditions.map((c) => (
                      <span
                        key={c.id}
                        className={`inline-flex items-center gap-1.5 text-[10.5px] font-mono truncate ${
                          c.satisfied ? 'text-emerald-400' : isLight ? 'text-[#75746E]' : 'text-[#94A3B8]'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            c.satisfied ? 'bg-emerald-400' : 'bg-amber-400/80'
                          }`}
                        />
                        <span className="truncate">{c.label.replace(/^At least /, '')}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className={`w-full py-2.5 px-4 rounded-lg text-sm font-semibold transition-all disabled:opacity-50 cursor-pointer ${
                  mode === 'signup' ? 'mt-0.5' : 'mt-1'
                } ${ui.accentBtn}`}
              >
                {loading
                  ? 'Please wait...'
                  : mode === 'signin'
                  ? 'Sign in'
                  : mode === 'signup'
                  ? 'Create account'
                  : 'Send reset link'}
              </button>
            </form>

            {/* Mode Switch */}
            <div className={`${mode === 'signup' ? 'mt-4 pt-3.5' : 'mt-6 pt-5'} border-t flex items-center justify-between text-xs ${ui.divider}`}>
              {mode === 'signin' ? (
                <>
                  <span className={ui.muted}>New here?</span>
                  <button
                    type="button"
                    onClick={() => switchMode('signup')}
                    className={`font-semibold inline-flex items-center gap-0.5 hover:underline cursor-pointer ${ui.accent}`}
                  >
                    <span>Create account</span>
                    <ChevronRight size={13} />
                  </button>
                </>
              ) : (
                <>
                  <span className={ui.muted}>Already have an account?</span>
                  <button
                    type="button"
                    onClick={() => switchMode('signin')}
                    className={`font-semibold inline-flex items-center gap-0.5 hover:underline cursor-pointer ${ui.accent}`}
                  >
                    <span>Sign in</span>
                    <ChevronRight size={13} />
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Right Column: Interactive 3D-Tilt Portrait Showcase */}
          <div
            onMouseMove={handlePortraitMove}
            onMouseLeave={handlePortraitLeave}
            className={`hidden lg:flex lg:col-span-6 border-l flex-col items-center justify-center p-10 relative overflow-hidden ${ui.showcase}`}
          >
            {/* Slowly orbiting meridian rings */}
            <svg
              className="pointer-events-none absolute inset-0 w-full h-full"
              viewBox="0 0 460 540"
              aria-hidden="true"
            >
              <g style={{ transformOrigin: '230px 235px', animation: 'auth-orbit 48s linear infinite' }}>
                <circle cx="230" cy="235" r="185" fill="none" stroke={ui.ringDash} strokeWidth="1" strokeDasharray="3 8" />
                <circle cx="230" cy="50" r="2.5" fill={ui.ringColor} />
                <circle cx="415" cy="235" r="2" fill={ui.ringColor} />
              </g>
              <g style={{ transformOrigin: '230px 235px', animation: 'auth-orbit-rev 64s linear infinite' }}>
                <circle cx="230" cy="235" r="152" fill="none" stroke={ui.ringColor} strokeWidth="1" strokeDasharray="24 14" />
                <circle cx="230" cy="387" r="2.5" fill={ui.ringColor} />
              </g>
              <line x1="230" y1="30" x2="230" y2="440" stroke={ui.gridLine} strokeWidth="1" />
              <line x1="25" y1="235" x2="435" y2="235" stroke={ui.gridLine} strokeWidth="1" />
            </svg>

            {/* 3D-Tilt Portrait Card */}
            <div
              className="relative z-10 w-[238px] aspect-[317/391] rounded-2xl overflow-hidden border transition-transform duration-200 ease-out"
              style={{
                borderColor: isLight ? 'rgba(31,30,29,0.14)' : 'rgba(255,255,255,0.14)',
                boxShadow: isLight
                  ? '0 28px 50px -20px rgba(31,30,29,0.32)'
                  : '0 32px 60px -18px rgba(0,0,0,0.85), 0 0 0 1px rgba(96,165,250,0.15)',
                transform: `perspective(1100px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg) translateZ(16px)`,
                animation: tilt.rx === 0 && tilt.ry === 0 ? 'auth-float 7s ease-in-out infinite' : 'none',
              }}
            >
              <img
                src="/logo.webp"
                width="317"
                height="391"
                alt="Field Marshal Sam Manekshaw, MC"
                className="w-full h-full object-cover object-top select-none"
                draggable={false}
              />
              {/* Subtle specular sheen reacting to cursor */}
              <div
                className="pointer-events-none absolute inset-0 transition-opacity duration-200"
                style={{
                  background: `radial-gradient(circle at ${tilt.gx}% ${tilt.gy}%, ${ui.sheen}, transparent 58%)`,
                  opacity: 0.75,
                }}
              />
              {/* Gentle bottom vignette */}
              <div
                className="pointer-events-none absolute inset-x-0 bottom-0 h-20"
                style={{
                  background: isLight
                    ? 'linear-gradient(to top, rgba(31,30,29,0.45), transparent)'
                    : 'linear-gradient(to top, rgba(9,11,15,0.75), transparent)',
                }}
              />
              <div className="absolute bottom-3 left-3.5 right-3.5 text-white">
                <div className="text-[11px] font-mono uppercase tracking-widest opacity-85">
                  1914 — 2008
                </div>
                <div className="text-xs font-semibold tracking-tight">
                  Field Marshal Sam Manekshaw, MC
                </div>
              </div>
            </div>

            {/* Quiet Tribute Quote */}
            <blockquote className="relative z-10 max-w-[330px] text-center mt-8 space-y-2">
              <p
                className="text-[13.5px] leading-relaxed italic"
                style={{ fontFamily: 'var(--font-serif, Georgia, serif)' }}
              >
                “Professional knowledge and professional competence are the main attributes of leadership.”
              </p>
              <cite className={`block not-italic font-mono text-[10px] uppercase tracking-[0.14em] ${ui.muted}`}>
                Sam Bahadur
              </cite>
            </blockquote>
          </div>
        </div>
      </main>

      <style>{`
        @keyframes auth-orbit {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes auth-orbit-rev {
          from { transform: rotate(360deg); }
          to { transform: rotate(0deg); }
        }
        @keyframes auth-float {
          0%, 100% { transform: perspective(1100px) translateY(0px); }
          50% { transform: perspective(1100px) translateY(-7px); }
        }
        @media (prefers-reduced-motion: reduce) {
          @keyframes auth-orbit { from, to { transform: none; } }
          @keyframes auth-orbit-rev { from, to { transform: none; } }
          @keyframes auth-float { from, to { transform: none; } }
        }
      `}</style>
    </div>
  );
};

export const AuthPage: React.FC<AuthPageProps> = (props) => (
  <AuthPageInner {...props} />
);

export default AuthPage;
