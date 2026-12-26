import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Sparkles,
  Radar,
  X,
  Minus,
  Send,
  Lock,
  Loader2,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../services/supabaseClient';
import { ThemeMode } from '../types';
import {
  ManVisActionDirective,
  inferManVisDirectiveFromPrompt,
  parseManVisActionReply,
} from '../lib/askManVisActions';

export const ASK_MANVIS_LABEL = 'Ask ManVis';
export const ASK_MANVIS_LOGO = '/ask-manvis-logo.png';

type ViewState = 'open' | 'minimized' | 'hidden';
type DockEdge = 'right' | 'left' | 'top' | 'bottom';

export interface AskManVisContextPayload {
  selectedFeature?: {
    name: string;
    category?: string;
    layer?: string;
    severity?: string;
    description?: string;
  } | null;
  activeLayers: string[];
  timeRange: string;
  visibleFeedCount: number;
  topHeadlines: string[];
}

interface AskManVisProps {
  theme: ThemeMode;
  containerRef: React.RefObject<HTMLDivElement | null>;
  screenContext: AskManVisContextPayload;
  onOpenAuthModal: () => void;
  onApplyAction?: (directive: ManVisActionDirective) => void;
}

interface ChatSource {
  title: string;
  url: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sources?: ChatSource[];
}

interface PersistedPrefs {
  viewState: ViewState;
  edge: DockEdge;
  /** Distance in px along the edge (from bottom for left/right, from right for top/bottom) */
  offset: number;
  windowSize: { width: number; height: number };
}

const STORAGE_KEY = 'manvis_ask_state_v1';
const MARGIN = 16;
const LAUNCHER_SIZE = 44;
const DEFAULT_WIN = { width: 380, height: 520 };
const MIN_WIN = { width: 300, height: 340 };

const STARTER_PROMPTS = [
  'Show naval bases & GPS jamming within 500 km of the Red Sea',
  "Compare India and China's recent border telemetry",
  'Brief me on the last 24 hours',
  'What is happening near the LoC?',
];

function loadPrefs(): PersistedPrefs {
  const fallback: PersistedPrefs = {
    viewState: 'minimized',
    edge: 'right',
    offset: MARGIN,
    windowSize: DEFAULT_WIN,
  };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    const viewState: ViewState =
      parsed.viewState === 'hidden' ? 'hidden' : 'minimized';
    const edge: DockEdge =
      parsed.edge === 'left' || parsed.edge === 'right' || parsed.edge === 'top' || parsed.edge === 'bottom'
        ? parsed.edge
        : 'right';
    const offset = typeof parsed.offset === 'number' && Number.isFinite(parsed.offset) ? parsed.offset : MARGIN;
    const width =
      typeof parsed.windowSize?.width === 'number'
        ? Math.max(MIN_WIN.width, Math.min(560, parsed.windowSize.width))
        : DEFAULT_WIN.width;
    const height =
      typeof parsed.windowSize?.height === 'number'
        ? Math.max(MIN_WIN.height, Math.min(720, parsed.windowSize.height))
        : DEFAULT_WIN.height;
    return { viewState, edge, offset, windowSize: { width, height } };
  } catch {
    return fallback;
  }
}

function savePrefs(prefs: PersistedPrefs) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore missing/blocked storage
  }
}

function renderInlineMarkdown(text: string, isLight: boolean): React.ReactNode[] {
  const tokenRegex = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong
          key={key++}
          className={isLight ? 'font-semibold text-[var(--text-primary)]' : 'font-semibold text-white'}
        >
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(
        <em
          key={key++}
          className={isLight ? 'italic text-[var(--text-secondary)]' : 'italic text-slate-300'}
        >
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={key++}
          className={`px-1 py-0.5 rounded font-mono text-[11px] ${
            isLight ? 'bg-black/5 text-[var(--text-primary)]' : 'bg-white/10 text-sky-300'
          }`}
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return parts;
}

function AssistantMarkdown({ content, isLight }: { content: string; isLight: boolean }) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const raw = lines[i];
    const trimmed = raw.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      blocks.push(
        <hr
          key={key++}
          className={isLight ? 'my-2 border-[var(--border-subtle)]' : 'my-2 border-slate-700/70'}
        />
      );
      i++;
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const cleanHeading = headingMatch[2].replace(/^\*\*(.+)\*\*$/, '$1').trim();
      blocks.push(
        <div
          key={key++}
          className={`${
            level <= 2 ? 'text-[12.5px] font-bold tracking-wide' : 'text-xs font-semibold'
          } ${isLight ? 'text-[var(--accent-text)]' : 'text-sky-300'} pt-1 first:pt-0`}
        >
          {renderInlineMarkdown(cleanHeading, isLight)}
        </div>
      );
      i++;
      continue;
    }

    if (/^(\*|-|•)\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^(\*|-|•)\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^(\*|-|•)\s+/, ''));
        i++;
      }
      blocks.push(
        <ul key={key++} className="space-y-1 pl-3.5 list-disc marker:text-sky-400">
          {items.map((item, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInlineMarkdown(item, isLight)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i++;
      }
      blocks.push(
        <ol key={key++} className="space-y-1 pl-4 list-decimal marker:text-sky-400">
          {items.map((item, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInlineMarkdown(item, isLight)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^(-{3,}|\*{3,})$/.test(lines[i].trim()) &&
      !/^#{1,4}\s+/.test(lines[i].trim()) &&
      !/^(\*|-|•)\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    blocks.push(
      <p key={key++} className="leading-relaxed">
        {paraLines.map((pl, idx) => (
          <React.Fragment key={idx}>
            {idx > 0 && <br />}
            {renderInlineMarkdown(pl, isLight)}
          </React.Fragment>
        ))}
      </p>
    );
  }

  return <div className="space-y-1.5">{blocks}</div>;
}

export const AskManVis: React.FC<AskManVisProps> = ({
  theme,
  containerRef,
  screenContext,
  onOpenAuthModal,
  onApplyAction,
}) => {
  const isLight = theme === 'light';
  const { user, loading: authLoading } = useAuth();

  const [prefs, setPrefs] = useState<PersistedPrefs>(loadPrefs);
  const didDragRef = useRef(false);
  const [containerRect, setContainerRect] = useState<{ width: number; height: number }>({
    width: 900,
    height: 650,
  });
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState<string>('');
  const [isSending, setIsSending] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [hasUnread, setHasUnread] = useState<boolean>(false);
  const [contextEnabled, setContextEnabled] = useState<boolean>(true);
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);
  const [isEdgeRevealed, setIsEdgeRevealed] = useState<boolean>(false);

  const launcherRef = useRef<HTMLButtonElement | null>(null);
  const edgeTabRef = useRef<HTMLButtonElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const viewStateRef = useRef<ViewState>(prefs.viewState);
  viewStateRef.current = prefs.viewState;

  // Persist prefs
  useEffect(() => {
    savePrefs(prefs);
  }, [prefs]);

  // Clear unread when opened
  useEffect(() => {
    if (prefs.viewState === 'open') {
      setHasUnread(false);
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [prefs.viewState]);

  // Track map container dimensions & mobile breakpoint
  useEffect(() => {
    const updateBounds = () => {
      setIsMobile(window.innerWidth < 768);
      if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          setContainerRect({ width: rect.width, height: rect.height });
        }
      }
    };
    updateBounds();

    let ro: ResizeObserver | null = null;
    if (containerRef.current && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(updateBounds);
      ro.observe(containerRef.current);
    }
    window.addEventListener('resize', updateBounds);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateBounds);
    };
  }, [containerRef]);

  // Scroll messages to bottom
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isSending, error]);

  const minimizeWithFocus = useCallback(() => {
    setPrefs((p) => ({ ...p, viewState: 'minimized' }));
    setTimeout(() => launcherRef.current?.focus(), 30);
  }, []);

  // Keyboard shortcuts: Ctrl/Cmd+J toggles open/minimized; Esc minimizes
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTypingElsewhere =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable) &&
        target !== inputRef.current;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j') {
        if (isTypingElsewhere) return;
        e.preventDefault();
        setPrefs((p) => {
          const next: ViewState = p.viewState === 'open' ? 'minimized' : 'open';
          if (next === 'minimized') {
            setTimeout(() => launcherRef.current?.focus(), 30);
          }
          return { ...p, viewState: next };
        });
        return;
      }

      if (e.key === 'Escape' && viewStateRef.current === 'open') {
        e.preventDefault();
        minimizeWithFocus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [minimizeWithFocus]);

  // Compute clamped launcher coordinates inside container
  const getLauncherCoords = useCallback((): { x: number; y: number } => {
    if (dragPos) return dragPos;
    const cw = containerRect.width;
    const ch = containerRect.height;
    const maxX = Math.max(MARGIN, cw - LAUNCHER_SIZE - MARGIN);
    const maxY = Math.max(MARGIN, ch - LAUNCHER_SIZE - MARGIN);

    if (isMobile) {
      return { x: maxX, y: maxY };
    }

    const clampedOffsetX = Math.max(MARGIN, Math.min(maxX, cw - LAUNCHER_SIZE - prefs.offset));
    const clampedOffsetY = Math.max(MARGIN, Math.min(maxY, ch - LAUNCHER_SIZE - prefs.offset));

    switch (prefs.edge) {
      case 'left':
        return { x: MARGIN, y: clampedOffsetY };
      case 'right':
        return { x: maxX, y: clampedOffsetY };
      case 'top':
        return { x: clampedOffsetX, y: MARGIN };
      case 'bottom':
        return { x: clampedOffsetX, y: maxY };
    }
  }, [dragPos, containerRect, isMobile, prefs.edge, prefs.offset]);

  const snapToNearestEdge = useCallback(
    (x: number, y: number) => {
      const cw = containerRect.width;
      const ch = containerRect.height;
      const cx = x + LAUNCHER_SIZE / 2;
      const cy = y + LAUNCHER_SIZE / 2;

      const distances: { edge: DockEdge; dist: number }[] = [
        { edge: 'left', dist: cx },
        { edge: 'right', dist: cw - cx },
        { edge: 'top', dist: cy },
        { edge: 'bottom', dist: ch - cy },
      ];
      distances.sort((a, b) => a.dist - b.dist);
      const nearest = distances[0].edge;

      const maxX = Math.max(MARGIN, cw - LAUNCHER_SIZE - MARGIN);
      const maxY = Math.max(MARGIN, ch - LAUNCHER_SIZE - MARGIN);
      const clampedX = Math.max(MARGIN, Math.min(maxX, x));
      const clampedY = Math.max(MARGIN, Math.min(maxY, y));

      const offset =
        nearest === 'left' || nearest === 'right'
          ? Math.max(MARGIN, ch - LAUNCHER_SIZE - clampedY)
          : Math.max(MARGIN, cw - LAUNCHER_SIZE - clampedX);

      setPrefs((p) => ({ ...p, edge: nearest, offset }));
    },
    [containerRect]
  );

  // Draggable launcher pointer handler
  const handleLauncherPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    didDragRef.current = false;
    if (isMobile || e.button !== 0) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const initial = getLauncherCoords();
    let moved = false;

    const handleMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!moved && Math.hypot(dx, dy) > 4) {
        moved = true;
      }
      if (moved) {
        const maxX = Math.max(MARGIN, containerRect.width - LAUNCHER_SIZE - MARGIN);
        const maxY = Math.max(MARGIN, containerRect.height - LAUNCHER_SIZE - MARGIN);
        setDragPos({
          x: Math.max(MARGIN, Math.min(maxX, initial.x + dx)),
          y: Math.max(MARGIN, Math.min(maxY, initial.y + dy)),
        });
      }
    };

    const handleUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      if (moved) {
        didDragRef.current = true;
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        const maxX = Math.max(MARGIN, containerRect.width - LAUNCHER_SIZE - MARGIN);
        const maxY = Math.max(MARGIN, containerRect.height - LAUNCHER_SIZE - MARGIN);
        const finalX = Math.max(MARGIN, Math.min(maxX, initial.x + dx));
        const finalY = Math.max(MARGIN, Math.min(maxY, initial.y + dy));
        setDragPos(null);
        snapToNearestEdge(finalX, finalY);
      }
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  };

  // Draggable window header pointer handler (desktop only)
  const handleWindowHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isMobile || e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button')) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const initial = getLauncherCoords();
    let moved = false;

    const handleMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!moved && Math.hypot(dx, dy) > 4) moved = true;
      if (moved) {
        const maxX = Math.max(MARGIN, containerRect.width - LAUNCHER_SIZE - MARGIN);
        const maxY = Math.max(MARGIN, containerRect.height - LAUNCHER_SIZE - MARGIN);
        setDragPos({
          x: Math.max(MARGIN, Math.min(maxX, initial.x + dx)),
          y: Math.max(MARGIN, Math.min(maxY, initial.y + dy)),
        });
      }
    };

    const handleUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      if (moved) {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        const maxX = Math.max(MARGIN, containerRect.width - LAUNCHER_SIZE - MARGIN);
        const maxY = Math.max(MARGIN, containerRect.height - LAUNCHER_SIZE - MARGIN);
        const finalX = Math.max(MARGIN, Math.min(maxX, initial.x + dx));
        const finalY = Math.max(MARGIN, Math.min(maxY, initial.y + dy));
        setDragPos(null);
        snapToNearestEdge(finalX, finalY);
      }
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  };

  // Corner resize handler (desktop only)
  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isMobile || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const startW = prefs.windowSize.width;
    const startH = prefs.windowSize.height;
    const dirX = prefs.edge === 'left' ? 1 : -1;
    const dirY = prefs.edge === 'top' ? 1 : -1;

    const handleMove = (ev: PointerEvent) => {
      const maxW = Math.max(MIN_WIN.width, Math.min(560, containerRect.width - MARGIN * 2));
      const maxH = Math.max(MIN_WIN.height, Math.min(720, containerRect.height - MARGIN * 2));
      const nextW = Math.max(MIN_WIN.width, Math.min(maxW, startW + (ev.clientX - startX) * dirX));
      const nextH = Math.max(MIN_WIN.height, Math.min(maxH, startH + (ev.clientY - startY) * dirY));
      setPrefs((p) => ({
        ...p,
        windowSize: { width: Math.round(nextW), height: Math.round(nextH) },
      }));
    };

    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  };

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

    setMessages((prev) => [...prev, userMsg]);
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
          route: '/dashboard',
          context: contextEnabled ? screenContext : undefined,
          stream: true,
        }),
      });

      const contentType = res.headers.get('content-type') || '';

      if (contentType.includes('text/event-stream') && res.body) {
        const assistantId = `a_${Date.now()}`;
        let rawAccumulated = '';
        let collectedSources: ChatSource[] = [];
        let messageAdded = false;

        const upsertAssistant = (displayText: string, sources?: ChatSource[]) => {
          setMessages((prev) => {
            if (!messageAdded) {
              messageAdded = true;
              return [
                ...prev,
                { id: assistantId, role: 'assistant', content: displayText, sources },
              ];
            }
            return prev.map((m) =>
              m.id === assistantId ? { ...m, content: displayText, sources } : m
            );
          });
        };

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() || '';

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith('data:')) continue;
            const jsonStr = trimmed.slice(5).trim();
            if (!jsonStr) continue;

            let evt: any;
            try {
              evt = JSON.parse(jsonStr);
            } catch {
              continue;
            }

            if (evt.type === 'delta' && typeof evt.text === 'string') {
              rawAccumulated += evt.text;
              const visibleSoFar = rawAccumulated.replace(/```manvis_action[\s\S]*$/i, '').trim();
              if (visibleSoFar) {
                upsertAssistant(visibleSoFar, collectedSources.length ? collectedSources : undefined);
              }
            } else if (evt.type === 'sources' && Array.isArray(evt.sources)) {
              collectedSources = evt.sources;
              const visibleSoFar = rawAccumulated.replace(/```manvis_action[\s\S]*$/i, '').trim();
              if (visibleSoFar) {
                upsertAssistant(visibleSoFar, collectedSources);
              }
            } else if (evt.type === 'error') {
              throw new Error(evt.error || 'Assistant temporarily unavailable.');
            }
          }
        }

        const { cleanReply, directive } = parseManVisActionReply(rawAccumulated);
        const resolvedDirective = directive ?? inferManVisDirectiveFromPrompt(text);
        upsertAssistant(
          cleanReply || 'Map updated.',
          collectedSources.length ? collectedSources : undefined
        );

        if (resolvedDirective && onApplyAction) {
          onApplyAction(resolvedDirective);
        }
      } else {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || `Request failed (${res.status})`);
        }

        const { cleanReply, directive } = parseManVisActionReply(data.reply || '');
        const resolvedDirective = directive ?? inferManVisDirectiveFromPrompt(text);
        const sources: ChatSource[] | undefined = Array.isArray(data.sources) && data.sources.length
          ? data.sources
          : undefined;
        setMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now()}`,
            role: 'assistant',
            content: cleanReply || 'Map updated.',
            sources,
          },
        ]);

        if (resolvedDirective && onApplyAction) {
          onApplyAction(resolvedDirective);
        }
      }

      if (viewStateRef.current !== 'open') {
        setHasUnread(true);
      }
    } catch (err: any) {
      const fallbackDirective = inferManVisDirectiveFromPrompt(text);
      if (fallbackDirective && onApplyAction) {
        onApplyAction(fallbackDirective);
        setMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now()}`,
            role: 'assistant',
            content:
              fallbackDirective.briefing?.summary ||
              'Applied local map & telemetry view while AI service is busy.',
          },
        ]);
      } else {
        setError(err?.message || `Unable to reach ${ASK_MANVIS_LABEL}.`);
      }
    } finally {
      setIsSending(false);
    }
  };

  const launcherCoords = getLauncherCoords();

  // Compute clamped window position & dimensions inside container
  const winW = Math.min(prefs.windowSize.width, Math.max(260, containerRect.width - MARGIN * 2));
  const winH = Math.min(prefs.windowSize.height, Math.max(280, containerRect.height - MARGIN * 2));
  const rawWinX =
    prefs.edge === 'left'
      ? launcherCoords.x
      : launcherCoords.x + LAUNCHER_SIZE - winW;
  const rawWinY =
    prefs.edge === 'top'
      ? launcherCoords.y
      : launcherCoords.y + LAUNCHER_SIZE - winH;
  const winX = Math.max(MARGIN, Math.min(Math.max(MARGIN, containerRect.width - winW - MARGIN), rawWinX));
  const winY = Math.max(MARGIN, Math.min(Math.max(MARGIN, containerRect.height - winH - MARGIN), rawWinY));

  // Context summary text
  const contextLabel = [
    screenContext.selectedFeature?.name ? screenContext.selectedFeature.name : null,
    `${screenContext.activeLayers.length} layers`,
    screenContext.timeRange,
    `${screenContext.visibleFeedCount} items`,
  ]
    .filter(Boolean)
    .join(' • ');

  // Edge tab style for 'hidden' state
  const isVerticalEdge = prefs.edge === 'left' || prefs.edge === 'right';
  const edgeTabStyle: React.CSSProperties =
    prefs.edge === 'right'
      ? { right: 0, top: `${launcherCoords.y}px` }
      : prefs.edge === 'left'
      ? { left: 0, top: `${launcherCoords.y}px` }
      : prefs.edge === 'top'
      ? { top: 0, left: `${launcherCoords.x}px` }
      : { bottom: 0, left: `${launcherCoords.x}px` };

  return (
    <>
      {/* 1. Hidden Edge Tab (~14px slim handle, reveals on hover/focus/tap) */}
      {prefs.viewState === 'hidden' && (
        <button
          ref={edgeTabRef}
          type="button"
          onClick={() => {
            setIsEdgeRevealed(false);
            setPrefs((p) => ({ ...p, viewState: 'minimized' }));
            requestAnimationFrame(() => launcherRef.current?.focus());
          }}
          onMouseEnter={() => setIsEdgeRevealed(true)}
          onMouseLeave={() => setIsEdgeRevealed(false)}
          onFocus={() => setIsEdgeRevealed(true)}
          onBlur={() => setIsEdgeRevealed(false)}
          aria-label={`Restore ${ASK_MANVIS_LABEL}`}
          style={edgeTabStyle}
          className={`pointer-events-auto absolute z-30 flex items-center justify-center border transition-colors duration-150 motion-reduce:transition-none cursor-pointer focus:outline-none focus-visible:ring-2 ${
            isLight
              ? 'bg-[var(--surface)] border-[var(--border-strong)] text-[var(--accent-text)] focus-visible:ring-[var(--focus-ring)] shadow-sm'
              : 'bg-[#0B101B]/95 border-sky-500/40 text-sky-400 focus-visible:ring-sky-400 shadow-md'
          } ${
            isVerticalEdge
              ? isEdgeRevealed
                ? 'w-9 h-11 rounded-l-md'
                : 'w-[14px] h-12'
              : isEdgeRevealed
              ? 'h-9 w-12 rounded-t-md'
              : 'h-[14px] w-12'
          } ${
            prefs.edge === 'right'
              ? 'rounded-l-md border-r-0'
              : prefs.edge === 'left'
              ? 'rounded-r-md border-l-0'
              : prefs.edge === 'top'
              ? 'rounded-b-md border-t-0'
              : 'rounded-t-md border-b-0'
          }`}
        >
          <Sparkles size={isEdgeRevealed ? 14 : 10} />
          {hasUnread && (
            <span className="absolute top-1 left-1 w-2 h-2 rounded-full bg-emerald-400" />
          )}
        </button>
      )}

      {/* 2. Minimized Floating Launcher Icon */}
      {prefs.viewState === 'minimized' && (
        <div
          className="pointer-events-auto absolute z-30 group"
          style={{
            left: `${launcherCoords.x}px`,
            top: `${launcherCoords.y}px`,
          }}
        >
          <button
            ref={launcherRef}
            type="button"
            onPointerDown={handleLauncherPointerDown}
            onClick={() => {
              if (didDragRef.current) {
                didDragRef.current = false;
                return;
              }
              setPrefs((p) => ({ ...p, viewState: 'open' }));
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setPrefs((p) => ({ ...p, viewState: 'open' }));
              }
            }}
            aria-label={ASK_MANVIS_LABEL}
            className={`w-11 h-11 rounded-full border flex items-center justify-center transition-colors duration-150 motion-reduce:transition-none cursor-pointer focus:outline-none focus-visible:ring-2 touch-none overflow-hidden ${
              isLight
                ? 'bg-[#eae6dc] border-[var(--border-strong)] hover:border-[var(--accent)] focus-visible:ring-[var(--focus-ring)] shadow-md'
                : 'bg-[#eae6dc] border-sky-400/60 hover:border-sky-300 focus-visible:ring-sky-400 shadow-[0_6px_20px_rgba(0,0,0,0.55)]'
            }`}
          >
            <img
              src={ASK_MANVIS_LOGO}
              alt=""
              draggable={false}
              className="w-8 h-8 object-contain select-none pointer-events-none"
            />
            {hasUnread && (
              <span
                aria-label="Unread reply"
                className="absolute top-0.5 right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#0B101B]"
              />
            )}
          </button>

          {/* Hover/focus hide control */}
          {!isMobile && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setPrefs((p) => ({ ...p, viewState: 'hidden' }));
              }}
              aria-label={`Hide ${ASK_MANVIS_LABEL}`}
              className={`absolute -top-1.5 -left-1.5 w-5 h-5 rounded-full border flex items-center justify-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 ${
                isLight
                  ? 'bg-[var(--surface)] border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white focus-visible:ring-sky-400'
              }`}
            >
              <X size={10} />
            </button>
          )}
        </div>
      )}

      {/* 3. Open Chat Window (kept mounted when minimized/hidden to preserve messages & input) */}
      <div
        role="dialog"
        aria-label={ASK_MANVIS_LABEL}
        aria-hidden={prefs.viewState !== 'open'}
        style={
          isMobile
            ? undefined
            : {
                left: `${winX}px`,
                top: `${winY}px`,
                width: `${winW}px`,
                height: `${winH}px`,
              }
        }
        className={`pointer-events-auto ${
          prefs.viewState === 'open' ? 'flex' : 'hidden'
        } ${
          isMobile
            ? 'absolute left-2 right-2 bottom-2 h-[75vh] max-h-[calc(100%-16px)]'
            : 'absolute'
        } z-40 rounded-[6px] border flex-col overflow-hidden transition-opacity duration-150 motion-reduce:transition-none ${
          isLight
            ? 'bg-[var(--surface)] border-[var(--border-strong)] text-[var(--text-primary)] shadow-xl'
            : 'bg-[#0B101B]/95 border-sky-500/35 text-slate-100 shadow-[0_12px_36px_rgba(0,0,0,0.65)] backdrop-blur-md'
        }`}
      >
        {/* Corner Resize Handle (desktop only) */}
        {!isMobile && (
          <div
            onPointerDown={handleResizePointerDown}
            className={`absolute w-3.5 h-3.5 z-20 ${
              prefs.edge === 'left'
                ? 'top-0 right-0 cursor-nesw-resize'
                : prefs.edge === 'top'
                ? 'bottom-0 left-0 cursor-nesw-resize'
                : 'top-0 left-0 cursor-nwse-resize'
            }`}
          />
        )}

        {/* Draggable Window Header */}
        <div
          onPointerDown={handleWindowHeaderPointerDown}
          style={{ padding: '10px 12px', gap: '8px' }}
          className={`border-b flex items-center justify-between shrink-0 ${
            isMobile ? '' : 'cursor-grab active:cursor-grabbing'
          } ${
            isLight
              ? 'bg-[var(--bg-panel)] border-[var(--border-subtle)]'
              : 'bg-[#070b14] border-[var(--hud-border)]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-6 h-6 rounded-full border flex items-center justify-center shrink-0 overflow-hidden bg-[#eae6dc] ${
                isLight ? 'border-[var(--border-strong)]' : 'border-sky-400/45'
              }`}
            >
              <img
                src={ASK_MANVIS_LOGO}
                alt=""
                draggable={false}
                className="w-5 h-5 object-contain select-none pointer-events-none"
              />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-mono font-bold tracking-wider uppercase truncate">
                {ASK_MANVIS_LABEL}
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
                aria-label="Clear conversation"
                className="p-1 rounded hover:bg-white/10 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
              >
                <Trash2 size={13} />
              </button>
            )}
            <button
              type="button"
              onClick={minimizeWithFocus}
              aria-label={`Minimize ${ASK_MANVIS_LABEL}`}
              className="p-1 rounded hover:bg-white/10 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              <Minus size={14} />
            </button>
            <button
              type="button"
              onClick={() => setPrefs((p) => ({ ...p, viewState: 'hidden' }))}
              aria-label={`Hide ${ASK_MANVIS_LABEL}`}
              className="p-1 rounded hover:bg-white/10 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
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
          <div
            className="flex-1 flex items-center justify-center"
            style={{ padding: '20px 16px' }}
          >
            <div
              style={{
                width: '100%',
                maxWidth: '320px',
                padding: '24px 20px',
                borderRadius: '10px',
                border: isLight ? '1px solid var(--border-subtle)' : '1px solid var(--hud-border)',
                background: isLight ? 'var(--bg-panel)' : 'rgba(255, 255, 255, 0.02)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                textAlign: 'center',
                gap: '14px',
              }}
            >
              <div
                style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '9999px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: isLight ? 'rgba(245, 158, 11, 0.12)' : 'rgba(245, 158, 11, 0.10)',
                  border: isLight
                    ? '1px solid rgba(180, 83, 9, 0.35)'
                    : '1px solid rgba(245, 158, 11, 0.40)',
                  color: isLight ? '#B45309' : '#F59E0B',
                  flexShrink: 0,
                }}
              >
                <Lock size={18} />
              </div>
              <div
                style={{
                  fontSize: '14px',
                  fontWeight: 600,
                  color: isLight ? 'var(--text-primary)' : '#F1F5F9',
                  margin: 0,
                }}
              >
                Signed-in Operators Only
              </div>
              <p
                style={{
                  fontSize: '12px',
                  lineHeight: 1.5,
                  maxWidth: '280px',
                  margin: 0,
                  color: isLight ? 'var(--text-secondary)' : '#94A3B8',
                }}
              >
                Sign in to brief with {ASK_MANVIS_LABEL} using your live map, active layers, and selected dossier.
              </p>
              <button
                type="button"
                onClick={() => {
                  onOpenAuthModal();
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '7px 20px',
                  borderRadius: '6px',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  border: isLight
                    ? '1px solid rgba(180, 83, 9, 0.45)'
                    : '1px solid rgba(245, 158, 11, 0.55)',
                  background: isLight ? 'rgba(245, 158, 11, 0.12)' : 'rgba(245, 158, 11, 0.12)',
                  color: isLight ? '#B45309' : '#FBBF24',
                  transition: 'background-color 150ms ease',
                }}
                className="hover:bg-amber-500/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
              >
                Login
              </button>
            </div>
          </div>
        ) : (
          <>
            <div
              ref={scrollRef}
              className="flex-1 overflow-y-auto p-3 space-y-2.5 feed-scrollbar text-xs"
            >
              {messages.length === 0 && (
                <div className="space-y-2 pt-1">
                  <div
                    className={`text-[10px] font-mono uppercase tracking-wider ${
                      isLight ? 'text-[var(--text-tertiary)]' : 'text-slate-400'
                    }`}
                  >
                    TACTICAL BRIEFING PROMPTS
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {STARTER_PROMPTS.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => sendMessage(q)}
                        className={`text-left px-3 py-2 rounded-[4px] border text-xs font-medium transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 ${
                          isLight
                            ? 'bg-[var(--bg-sunken)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent-text)] focus-visible:ring-[var(--focus-ring)]'
                            : 'bg-slate-900/80 border-slate-800 text-slate-200 hover:border-sky-500/50 hover:text-sky-300 focus-visible:ring-sky-400'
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
                    className={`max-w-[85%] px-3 py-2 rounded-lg leading-relaxed break-words ${
                      m.role === 'user'
                        ? isLight
                          ? 'bg-[var(--accent)] text-white whitespace-pre-wrap'
                          : 'bg-sky-500 text-slate-950 font-medium whitespace-pre-wrap'
                        : isLight
                        ? 'bg-[var(--bg-sunken)] border border-[var(--border-subtle)] text-[var(--text-primary)]'
                        : 'bg-slate-900/90 border border-slate-800 text-slate-200'
                    }`}
                  >
                    {m.role === 'assistant' ? (
                      <>
                        <AssistantMarkdown content={m.content} isLight={isLight} />
                        {m.sources && m.sources.length > 0 && (
                          <div className="mt-2 pt-1.5 border-t border-current/15 flex flex-wrap gap-1">
                            {m.sources.map((s) => (
                              <a
                                key={s.url}
                                href={s.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono border transition-colors ${
                                  isLight
                                    ? 'bg-[var(--surface)] border-[var(--border-subtle)] text-[var(--accent-text)] hover:border-[var(--accent)]'
                                    : 'bg-slate-950/70 border-slate-700/80 text-sky-300 hover:border-sky-400'
                                }`}
                              >
                                <span className="truncate max-w-[160px]">{s.title}</span>
                                <span>↗</span>
                              </a>
                            ))}
                          </div>
                        )}
                      </>
                    ) : (
                      m.content
                    )}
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
                    <span>Analyzing intel...</span>
                  </div>
                </div>
              )}

              {error && (
                <div className="p-2 rounded border border-rose-500/30 bg-rose-500/10 text-rose-400 text-[11px]">
                  {error}
                </div>
              )}
            </div>

            {/* Removable Screen Context Chip */}
            {contextEnabled && (
              <div className="px-3 pt-1.5 pb-0.5 flex items-center">
                <div
                  className={`inline-flex items-center gap-1.5 max-w-full px-2 py-0.5 rounded-[3px] border text-[10px] font-mono ${
                    isLight
                      ? 'bg-[var(--bg-sunken)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                      : 'bg-slate-900/90 border-slate-800 text-slate-300'
                  }`}
                >
                  <Radar size={10} className={isLight ? 'text-[var(--accent-text)] shrink-0' : 'text-sky-400 shrink-0'} />
                  <span className="truncate min-w-0">
                    {contextLabel}
                  </span>
                  <button
                    type="button"
                    onClick={() => setContextEnabled(false)}
                    aria-label="Remove screen context"
                    className="p-0.5 rounded hover:bg-white/10 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
                  >
                    <X size={10} />
                  </button>
                </div>
              </div>
            )}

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
                placeholder="Ask about intel, briefings, or layers..."
                aria-label={ASK_MANVIS_LABEL}
                className={`flex-1 min-w-0 px-2.5 py-1.5 rounded-md border text-xs outline-none focus-visible:ring-2 ${
                  isLight
                    ? 'bg-[var(--surface)] border-[var(--border-strong)] text-[var(--text-primary)] focus:border-[var(--accent)] focus-visible:ring-[var(--focus-ring)]'
                    : 'bg-slate-900 border-slate-700 text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus-visible:ring-sky-400'
                }`}
              />
              <button
                type="submit"
                disabled={!input.trim() || isSending}
                aria-label="Send message"
                className={`p-1.5 rounded-md transition-colors cursor-pointer disabled:opacity-40 shrink-0 focus:outline-none focus-visible:ring-2 ${
                  isLight
                    ? 'bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white focus-visible:ring-[var(--focus-ring)]'
                    : 'bg-sky-500 hover:bg-sky-400 text-slate-950 focus-visible:ring-sky-400'
                }`}
              >
                <Send size={14} />
              </button>
            </form>
          </>
        )}
      </div>
    </>
  );
};
