import React, { useState, useRef, useEffect } from 'react';
import { MessageSquare, X, Send, Lock, Sparkles, Loader2, Trash2 } from 'lucide-react';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { supabase } from '../services/supabaseClient';
import { ThemeMode } from '../types';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
}

interface ManVisAssistantProps {
  theme: ThemeMode;
  currentPath: string;
  onOpenAuthModal: () => void;
}

const QUICK_PROMPTS = [
  'Latest intel updates',
  'How do Tactical Layers work?',
  'Account & workspace support',
];

const ManVisAssistantInner: React.FC<ManVisAssistantProps> = ({
  theme: initialTheme,
  currentPath,
  onOpenAuthModal,
}) => {
  const [isLight, setIsLight] = useState<boolean>(() =>
    typeof document !== 'undefined'
      ? document.body.classList.contains('light-theme') || initialTheme === 'light'
      : initialTheme === 'light'
  );

  useEffect(() => {
    const syncTheme = () => {
      if (document.body.classList.contains('light-theme')) setIsLight(true);
      else if (document.body.classList.contains('dark-theme')) setIsLight(false);
      else setIsLight(initialTheme === 'light');
    };
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, [initialTheme]);
  const { user, loading: authLoading } = useAuth();
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState<string>('');
  const [isSending, setIsSending] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Allow Header or other components to toggle the assistant drawer
  useEffect(() => {
    const handleToggle = () => setIsOpen((prev) => !prev);
    const handleOpen = () => setIsOpen(true);
    window.addEventListener('manvis-toggle-assistant', handleToggle);
    window.addEventListener('manvis-open-assistant', handleOpen);
    return () => {
      window.removeEventListener('manvis-toggle-assistant', handleToggle);
      window.removeEventListener('manvis-open-assistant', handleOpen);
    };
  }, []);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [isOpen]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isSending, error]);

  const sendMessage = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text || isSending || !user) return;

    setError(null);
    if (!textOverride) setInput('');

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: text,
    };

    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    setIsSending(true);

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (!accessToken) {
        throw new Error('Session expired. Please sign in again.');
      }

      const historyPayload = messages.slice(-6).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          message: text,
          history: historyPayload,
          route: currentPath,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || `Request failed (${res.status})`);
      }

      if (typeof data.remaining === 'number') {
        setRemaining(data.remaining);
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: data.reply || 'No response received.',
        },
      ]);
    } catch (err: any) {
      setError(err?.message || 'Unable to reach ManVis Assistant.');
    } finally {
      setIsSending(false);
    }
  };

  const isDashboard = currentPath.toLowerCase().startsWith('/dashboard');

  return (
    <div
      className={`fixed z-[2400] ${
        isDashboard ? 'bottom-4 left-4' : 'bottom-5 right-5'
      } font-sans`}
    >
      {/* Floating Trigger Pill */}
      {!isOpen && (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-label="Open ManVis Assistant"
          title="ManVis Assistant (Updates, Queries & Support)"
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-full border text-xs font-semibold transition-all cursor-pointer shadow-lg ${
            isLight
              ? 'bg-[var(--surface)] border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent-text)]'
              : 'bg-[#0B101B]/95 border-sky-500/40 text-slate-100 hover:border-sky-400 hover:text-sky-300 shadow-[0_0_18px_rgba(14,165,233,0.2)]'
          }`}
        >
          <MessageSquare
            size={14}
            className={isLight ? 'text-[var(--accent-text)]' : 'text-sky-400'}
          />
          <span>ManVis Help</span>
        </button>
      )}

      {/* Assistant Drawer */}
      {isOpen && (
        <div
          className={`w-[340px] sm:w-[370px] max-w-[calc(100vw-2rem)] h-[460px] max-h-[calc(100vh-5rem)] rounded-lg border flex flex-col overflow-hidden shadow-2xl animate-fade-in ${
            isLight
              ? 'bg-[var(--surface)] border-[var(--border-strong)] text-[var(--text-primary)]'
              : 'bg-[#0B101B] border-sky-500/35 text-slate-100'
          }`}
        >
          {/* Header */}
          <div
            className={`px-3.5 py-2.5 border-b flex items-center justify-between shrink-0 ${
              isLight
                ? 'bg-[var(--bg-panel)] border-[var(--border-subtle)]'
                : 'bg-[#070b14] border-sky-500/20'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles
                size={14}
                className={isLight ? 'text-[var(--accent-text)] shrink-0' : 'text-sky-400 shrink-0'}
              />
              <div className="min-w-0">
                <div className="text-xs font-bold tracking-wide truncate">
                  MANVIS ASSISTANT
                </div>
                <div
                  className={`text-[9.5px] font-mono truncate ${
                    isLight ? 'text-[var(--text-tertiary)]' : 'text-slate-400'
                  }`}
                >
                  UPDATES • QUERIES • SUPPORT
                  {remaining !== null ? ` • ${remaining} left` : ''}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setMessages([]);
                    setError(null);
                  }}
                  title="Clear conversation"
                  className="p-1 rounded hover:bg-white/10 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <Trash2 size={13} />
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close ManVis Assistant"
                className="p-1 rounded hover:bg-white/10 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>
          </div>

          {/* Body */}
          {authLoading ? (
            <div className="flex-1 flex items-center justify-center text-xs text-[var(--text-muted)]">
              <Loader2 size={16} className="animate-spin mr-2" />
              Checking operator session...
            </div>
          ) : !user ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center px-6 py-8 space-y-3">
              <div
                className={`w-10 h-10 rounded-full flex items-center justify-center border ${
                  isLight
                    ? 'bg-[var(--accent-soft)] border-[var(--accent)]/30 text-[var(--accent-text)]'
                    : 'bg-sky-500/10 border-sky-500/30 text-sky-400'
                }`}
              >
                <Lock size={18} />
              </div>
              <div className="text-sm font-semibold">Signed-in Operators Only</div>
              <p
                className={`text-xs leading-relaxed ${
                  isLight ? 'text-[var(--text-secondary)]' : 'text-slate-400'
                }`}
              >
                Sign in or create a free Manekshaw.Vision account to ask about live updates,
                platform queries, and support.
              </p>
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  onOpenAuthModal();
                }}
                className={`px-4 py-2 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                  isLight
                    ? 'bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white'
                    : 'bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold'
                }`}
              >
                Sign In / Sign Up
              </button>
            </div>
          ) : (
            <>
              <div
                ref={scrollRef}
                className="flex-1 overflow-y-auto p-3 space-y-2.5 feed-scrollbar text-xs"
              >
                {messages.length === 0 && (
                  <div className="space-y-2.5 pt-1">
                    <div
                      className={`p-2.5 rounded-md border leading-relaxed ${
                        isLight
                          ? 'bg-[var(--bg-sunken)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                          : 'bg-slate-900/70 border-slate-800 text-slate-300'
                      }`}
                    >
                      Ask me about <strong>ManVis updates</strong> (latest dispatches & hotspots),{' '}
                      <strong>platform queries</strong> (layers, tabs, shortcuts), or{' '}
                      <strong>account/technical support</strong>.
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {QUICK_PROMPTS.map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => sendMessage(q)}
                          className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors cursor-pointer ${
                            isLight
                              ? 'bg-[var(--surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent-text)]'
                              : 'bg-slate-900 border-slate-700/80 text-slate-300 hover:border-sky-500/50 hover:text-sky-300'
                          }`}
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[85%] px-3 py-2 rounded-lg leading-relaxed whitespace-pre-wrap break-words ${
                        m.role === 'user'
                          ? isLight
                            ? 'bg-[var(--accent)] text-white'
                            : 'bg-sky-500 text-slate-950 font-medium'
                          : isLight
                          ? 'bg-[var(--bg-sunken)] border border-[var(--border-subtle)] text-[var(--text-primary)]'
                          : 'bg-slate-900/90 border border-slate-800 text-slate-200'
                      }`}
                    >
                      {m.content}
                    </div>
                  </div>
                ))}

                {isSending && (
                  <div className="flex justify-start">
                    <div
                      className={`px-3 py-2 rounded-lg border flex items-center gap-2 ${
                        isLight
                          ? 'bg-[var(--bg-sunken)] border-[var(--border-subtle)] text-[var(--text-muted)]'
                          : 'bg-slate-900/90 border-slate-800 text-slate-400'
                      }`}
                    >
                      <Loader2 size={12} className="animate-spin" />
                      <span>Checking ManVis intel...</span>
                    </div>
                  </div>
                )}

                {error && (
                  <div className="p-2 rounded border border-rose-500/30 bg-rose-500/10 text-rose-400 text-[11px]">
                    {error}
                  </div>
                )}
              </div>

              {/* Input Bar */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendMessage();
                }}
                className={`p-2.5 border-t flex items-center gap-2 shrink-0 ${
                  isLight
                    ? 'bg-[var(--bg-panel)] border-[var(--border-subtle)]'
                    : 'bg-[#070b14] border-sky-500/20'
                }`}
              >
                <input
                  ref={inputRef}
                  type="text"
                  value={input}
                  maxLength={600}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Ask about ManVis updates, queries, support..."
                  className={`flex-1 min-w-0 px-2.5 py-1.5 rounded-md border text-xs outline-none ${
                    isLight
                      ? 'bg-[var(--surface)] border-[var(--border-strong)] text-[var(--text-primary)] focus:border-[var(--accent)]'
                      : 'bg-slate-900 border-slate-700 text-slate-100 placeholder:text-slate-500 focus:border-sky-500'
                  }`}
                />
                <button
                  type="submit"
                  disabled={!input.trim() || isSending}
                  aria-label="Send message"
                  className={`p-1.5 rounded-md transition-colors cursor-pointer disabled:opacity-40 shrink-0 ${
                    isLight
                      ? 'bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white'
                      : 'bg-sky-500 hover:bg-sky-400 text-slate-950'
                  }`}
                >
                  <Send size={14} />
                </button>
              </form>
            </>
          )}
        </div>
      )}
    </div>
  );
};

export const ManVisAssistant: React.FC<ManVisAssistantProps> = (props) => (
  <AuthProvider>
    <ManVisAssistantInner {...props} />
  </AuthProvider>
);
