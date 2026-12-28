import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  ArrowLeft,
  Hash,
  MessageSquare,
  Plus,
  Send,
  Shield,
  ShieldAlert,
  Flag,
  Trash2,
  Ban,
  CheckCircle2,
  X,
  Menu,
  Archive,
  RotateCcw,
  BookOpen,
  UserX,
  Loader2,
  Lock,
  Moon,
  Sun,
  LogOut,
  Users,
} from 'lucide-react';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { supabase, isSupabaseConfigured } from '../services/supabaseClient';
import { AuthModal } from '../components/AuthModal';
import { ThemeMode } from '../types';

interface TheatrePageProps {
  onNavigateHome: () => void;
  onNavigateDashboard: () => void;
  onNavigateBack?: () => void;
}

const AVATAR_PALETTE_DARK = [
  'bg-blue-500/20 text-blue-300 border-blue-500/35',
  'bg-emerald-500/20 text-emerald-300 border-emerald-500/35',
  'bg-amber-500/20 text-amber-300 border-amber-500/35',
  'bg-violet-500/20 text-violet-300 border-violet-500/35',
  'bg-cyan-500/20 text-cyan-300 border-cyan-500/35',
  'bg-rose-500/20 text-rose-300 border-rose-500/35',
];

const AVATAR_PALETTE_LIGHT = [
  'bg-orange-100 text-orange-800 border-orange-200',
  'bg-emerald-100 text-emerald-800 border-emerald-200',
  'bg-sky-100 text-sky-800 border-sky-200',
  'bg-amber-100 text-amber-800 border-amber-200',
  'bg-stone-200 text-stone-800 border-stone-300',
  'bg-rose-100 text-rose-800 border-rose-200',
];

function getAvatarClass(handle: string, isLight: boolean): string {
  let hash = 0;
  for (let i = 0; i < handle.length; i++) {
    hash = (hash * 31 + handle.charCodeAt(i)) | 0;
  }
  const palette = isLight ? AVATAR_PALETTE_LIGHT : AVATAR_PALETTE_DARK;
  return palette[Math.abs(hash) % palette.length];
}

interface TheatreProfile {
  user_id: string;
  handle: string;
  rules_accepted_at: string;
  age_confirmed_at: string;
}

interface TheatreRoom {
  id: string;
  slug: string;
  name: string;
  description: string;
  kind: 'chat' | 'forum';
  is_seeded: boolean;
  is_archived: boolean;
  created_at: string;
}

interface TheatreThread {
  id: string;
  room_id: string;
  author_id: string;
  author_handle: string;
  title: string;
  body: string | null;
  status: 'visible' | 'pending_review' | 'removed' | 'deleted';
  report_count: number;
  created_at: string;
  updated_at: string;
}

interface TheatreMessage {
  id: string;
  room_id: string;
  thread_id: string | null;
  author_id: string;
  author_handle: string;
  body: string | null;
  original_text?: string | null;
  status: 'visible' | 'pending_review' | 'removed' | 'deleted';
  report_count: number;
  created_at: string;
  pending?: boolean;
}

type SocketStatus = 'idle' | 'connecting' | 'live' | 'paused_hidden' | 'unavailable';

const BLOCKED_STORAGE_KEY = 'manvis_theatre_blocked_handles_v1';
const PAGE_SIZE = 50;
const WORKER_HTTP_URL = (import.meta.env.VITE_THEATRE_WORKER_URL || '').replace(/\/$/, '');

function loadBlockedHandles(): string[] {
  try {
    const raw = localStorage.getItem(BLOCKED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveBlockedHandles(handles: string[]) {
  try {
    localStorage.setItem(BLOCKED_STORAGE_KEY, JSON.stringify(handles));
  } catch {
    // Ignore storage errors
  }
}

async function callTheatreApi(actionPayload: Record<string, unknown>) {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw new Error('Sign in required.');

  const res = await fetch('/api/theatre', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(actionPayload),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.error || `Request failed (${res.status})`);
  }
  return json;
}

const TheatreRulesContent: React.FC<{ isLight?: boolean }> = ({ isLight = false }) => (
  <div className={`space-y-3 text-xs leading-relaxed ${isLight ? 'text-[#5E5D59]' : 'text-[#94A3B8]'}`}>
    <div className={`font-mono font-bold uppercase tracking-wider text-[11px] ${isLight ? 'text-[#A6492A]' : 'text-[#60A5FA]'}`}>
      Forums Rules
    </div>
    <ul className="space-y-2 list-disc list-inside">
      <li>Respect others. No harassment, slurs or hate, in any language.</li>
      <li>No fake news. Link a public source for claims, and label opinions as opinions.</li>
      <li>No sensitive defence information. Nothing classified or leaked, and no live or planned troop, convoy, ship or aircraft movements.</li>
      <li>No personal details. Don&apos;t share phone numbers, emails or addresses, yours or anyone else&apos;s.</li>
      <li>No threats, incitement or gore.</li>
      <li>No sexual or NSFW content.</li>
      <li>No impersonation. Don&apos;t pose as military personnel, officials, moderators or other users.</li>
      <li>No spam or ads. Stay on topic.</li>
    </ul>
    <p className={`text-[11px] font-medium ${isLight ? 'text-amber-800' : 'text-amber-300/90'}`}>
      Breaking these rules can get your post removed or your account banned.
    </p>
    <div
      className={`p-2.5 rounded-lg border text-[11px] font-mono ${
        isLight
          ? 'border-[#E8E6DC] bg-[#EFEDE4] text-[#5E5D59]'
          : 'border-white/[0.08] bg-[#151922] text-[#94A3B8]'
      }`}
    >
      <strong className={isLight ? 'text-[#1F1E1D]' : 'text-[#F1F5F9]'}>Support and appeals:</strong>{' '}
      <a
        href="mailto:support.manvis@proton.me"
        className={`hover:underline ${isLight ? 'text-[#A6492A]' : 'text-[#60A5FA]'}`}
      >
        support.manvis@proton.me
      </a>
    </div>
  </div>
);

const TheatreInner: React.FC<TheatrePageProps> = ({
  onNavigateHome,
  onNavigateDashboard,
  onNavigateBack,
}) => {
  const { user, loading: authLoading, isAdmin, signOut } = useAuth();
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      return (localStorage.getItem('manvis_theme_mode') as ThemeMode) || 'dark';
    } catch {
      return 'dark';
    }
  });
  const isLight = theme === 'light';
  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem('manvis_theme_mode', next);
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);
  const handleBack = useCallback(() => {
    if (onNavigateBack) {
      onNavigateBack();
    } else {
      onNavigateHome();
    }
  }, [onNavigateBack, onNavigateHome]);

  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'signin' | 'signup'>('signin');

  // Membership & onboarding
  const [profile, setProfile] = useState<TheatreProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [isBanned, setIsBanned] = useState(false);
  const [banReason, setBanReason] = useState<string | null>(null);
  const [banExpiresAt, setBanExpiresAt] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const loadedUserIdRef = useRef<string | null>(null);
  const [handleInput, setHandleInput] = useState('');
  const [acceptRules, setAcceptRules] = useState(false);
  const [confirm18, setConfirm18] = useState(false);
  const [onboardError, setOnboardError] = useState<string | null>(null);
  const [onboardBusy, setOnboardBusy] = useState(false);

  // Rooms, threads, messages
  const [rooms, setRooms] = useState<TheatreRoom[]>([]);
  const [activeRoomId, setActiveRoomId] = useState<string>('');
  const [mobileRoomsOpen, setMobileRoomsOpen] = useState(false);
  const [threads, setThreads] = useState<TheatreThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<TheatreMessage[]>([]);
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingFeed, setLoadingFeed] = useState(false);

  // Composer & errors
  const [composerText, setComposerText] = useState('');
  const [sending, setSending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // New Thread & New Room forms
  const [showNewThread, setShowNewThread] = useState(false);
  const [newThreadTitle, setNewThreadTitle] = useState('');
  const [newThreadBody, setNewThreadBody] = useState('');
  const [showNewRoom, setShowNewRoom] = useState(false);
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomDesc, setNewRoomDesc] = useState('');
  const [newRoomKind, setNewRoomKind] = useState<'chat' | 'forum'>('chat');

  // Safety: local blocklist, rules modal, admin modal, report flow
  const [blockedHandles, setBlockedHandles] = useState<string[]>(loadBlockedHandles);
  const [showRulesModal, setShowRulesModal] = useState(false);
  const [showAdminModal, setShowAdminModal] = useState(false);
  const [adminQueueData, setAdminQueueData] = useState<any>(null);
  const [adminBusy, setAdminBusy] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [reportedIds, setReportedIds] = useState<string[]>([]);
  const [reportTarget, setReportTarget] = useState<{ type: 'message' | 'thread'; id: string } | null>(null);
  const [reportReason, setReportReason] = useState<string>('harassment_or_hate');
  const [reportBusy, setReportBusy] = useState(false);

  // Moderator deleted-text cache & Global Ban modal
  const [modDeletedMap, setModDeletedMap] = useState<Record<string, string>>({});
  const [banTarget, setBanTarget] = useState<{
    userId: string;
    handle: string;
    roomId: string;
    offendingType?: 'message' | 'thread';
    offendingId?: string;
    offendingText?: string | null;
  } | null>(null);
  const [banModalReason, setBanModalReason] = useState('Violation of Forums rules');
  const [banDurationHours, setBanDurationHours] = useState<number | null>(null);
  const [banRemoveOffending, setBanRemoveOffending] = useState(true);
  const [banBusy, setBanBusy] = useState(false);

  // Realtime WebSocket state
  const [socketStatus, setSocketStatus] = useState<SocketStatus>('idle');
  const wsRef = useRef<WebSocket | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesRef = useRef<TheatreMessage[]>([]);
  messagesRef.current = messages;

  const activeRoom = useMemo(
    () => rooms.find((r) => r.id === activeRoomId) || null,
    [rooms, activeRoomId]
  );

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) || null,
    [threads, activeThreadId]
  );

  // Load Theatre profile & ban/mute status via /api/theatre (only once per userId; never flicker on token refresh)
  const loadTheatreMembership = useCallback(async (userId: string) => {
    if (loadedUserIdRef.current !== userId) {
      setProfileLoading(true);
    }
    try {
      const { data } = await supabase.auth.getSession();
      const token = data?.session?.access_token;
      if (!token) throw new Error('Sign in required.');
      const resRaw = await fetch('/api/theatre', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: 'me' }),
      });
      const res = await resRaw.json().catch(() => ({}));
      if (resRaw.status === 403 && res?.banned) {
        setIsBanned(true);
        setBanReason(res.banReason || res.error || null);
        setBanExpiresAt(res.banExpiresAt || null);
        loadedUserIdRef.current = userId;
        return;
      }
      if (!resRaw.ok && res?.needsProfile) {
        setProfile(null);
        setIsBanned(false);
        loadedUserIdRef.current = userId;
        return;
      }
      if (!resRaw.ok) throw new Error(res?.error || 'Auth check failed');
      setProfile(res.profile || null);
      setIsMuted(Boolean(res.muted));
      setIsBanned(false);
      loadedUserIdRef.current = userId;
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg.toLowerCase().includes('banned')) {
        setIsBanned(true);
        setBanReason(msg);
      } else if (loadedUserIdRef.current !== userId) {
        setProfile(null);
      }
    } finally {
      setProfileLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (!user?.id) {
      loadedUserIdRef.current = null;
      setProfile(null);
      setProfileLoading(false);
      return;
    }
    if (loadedUserIdRef.current === user.id) return;
    loadTheatreMembership(user.id);
  }, [authLoading, user?.id, loadTheatreMembership]);

  // Load rooms once profile is ready
  const loadRooms = useCallback(async () => {
    if (!profile?.user_id || !isSupabaseConfigured) return;
    const { data, error } = await supabase
      .from('rooms')
      .select('id, slug, name, description, kind, is_seeded, is_archived, created_at')
      .order('is_seeded', { ascending: false })
      .order('created_at', { ascending: true });

    if (!error && data) {
      const list = data as TheatreRoom[];
      setRooms(list);
      setActiveRoomId((prev) => prev || (list[0]?.id ?? ''));
    }
  }, [profile?.user_id]);

  useEffect(() => {
    loadRooms();
  }, [loadRooms]);

  // Load room messages or threads (50 at a time from Supabase)
  const loadRoomContent = useCallback(
    async (room: TheatreRoom | null, threadId: string | null) => {
      if (!room || !profile) return;
      setLoadingFeed(true);
      try {
        if (room.kind === 'chat') {
          const { data } = await supabase
            .from('messages')
            .select('id, room_id, thread_id, author_id, author_handle, body, status, report_count, created_at')
            .eq('room_id', room.id)
            .is('thread_id', null)
            .order('created_at', { ascending: false })
            .limit(PAGE_SIZE);

          const rows = ((data || []) as TheatreMessage[]).reverse();
          setMessages(rows);
          setHasOlder((data || []).length === PAGE_SIZE);
        } else if (!threadId) {
          const { data } = await supabase
            .from('threads')
            .select('id, room_id, author_id, author_handle, title, body, status, report_count, created_at, updated_at')
            .eq('room_id', room.id)
            .order('created_at', { ascending: false })
            .limit(PAGE_SIZE);

          setThreads((data || []) as TheatreThread[]);
          setMessages([]);
          setHasOlder(false);
        } else {
          const { data } = await supabase
            .from('messages')
            .select('id, room_id, thread_id, author_id, author_handle, body, status, report_count, created_at')
            .eq('room_id', room.id)
            .eq('thread_id', threadId)
            .order('created_at', { ascending: true })
            .limit(PAGE_SIZE);

          setMessages((data || []) as TheatreMessage[]);
          setHasOlder((data || []).length === PAGE_SIZE);
        }
        if (isAdmin) {
          callTheatreApi({ action: 'admin_room_deleted', roomId: room.id })
            .then((res) => {
              if (res?.deletedBodies) {
                setModDeletedMap((prev) => ({ ...prev, ...res.deletedBodies }));
              }
            })
            .catch(() => {});
        }
      } finally {
        setLoadingFeed(false);
      }
    },
    [profile?.user_id, isAdmin]
  );

  useEffect(() => {
    setActiveThreadId(null);
    setShowNewThread(false);
    setActionError(null);
    if (activeRoom) {
      loadRoomContent(activeRoom, null);
    }
  }, [activeRoom?.id]); // eslint-disable-line react-hooks/exhaustive-deps -- intentional: reload only on room change

  useEffect(() => {
    if (activeRoom?.kind === 'forum') {
      loadRoomContent(activeRoom, activeThreadId);
    }
  }, [activeThreadId]); // eslint-disable-line react-hooks/exhaustive-deps -- intentional: reload only on thread change

  const handleLoadOlder = async () => {
    if (!activeRoom || messages.length === 0) return;
    const oldest = messages[0];
    const query = supabase
      .from('messages')
      .select('id, room_id, thread_id, author_id, author_handle, body, status, report_count, created_at')
      .eq('room_id', activeRoom.id)
      .lt('created_at', oldest.created_at)
      .order('created_at', { ascending: false })
      .limit(PAGE_SIZE);

    if (activeRoom.kind === 'chat') {
      query.is('thread_id', null);
    } else if (activeThreadId) {
      query.eq('thread_id', activeThreadId);
    }

    const { data } = await query;
    const older = ((data || []) as TheatreMessage[]).reverse();
    setMessages((prev) => [...older, ...prev]);
    setHasOlder((data || []).length === PAGE_SIZE);
  };

  // Fetch anything missed on reconnect
  const fetchMissedSinceLast = useCallback(async () => {
    if (!activeRoom || !profile?.user_id) return;
    if (activeRoom.kind === 'chat') {
      const currentMsgs = messagesRef.current.filter((m) => !m.pending);
      const lastTs = currentMsgs.length > 0 ? currentMsgs[currentMsgs.length - 1].created_at : null;
      const q = supabase
        .from('messages')
        .select('id, room_id, thread_id, author_id, author_handle, body, status, report_count, created_at')
        .eq('room_id', activeRoom.id)
        .is('thread_id', null)
        .order('created_at', { ascending: true })
        .limit(PAGE_SIZE);
      if (lastTs) q.gt('created_at', lastTs);
      const { data } = await q;
      if (data && data.length > 0) {
        setMessages((prev) => {
          const seen = new Set(prev.map((m) => m.id));
          const merged = [...prev];
          for (const row of data as TheatreMessage[]) {
            if (!seen.has(row.id)) merged.push(row);
          }
          return merged;
        });
      }
    } else {
      await loadRoomContent(activeRoom, activeThreadId);
    }
  }, [activeRoom, activeThreadId, profile?.user_id, loadRoomContent]);

  // Cloudflare Durable Objects WebSocket lifecycle (closes when tab hidden; reconnects when visible)
  useEffect(() => {
    if (!profile || !activeRoom || !WORKER_HTTP_URL) {
      setSocketStatus(WORKER_HTTP_URL ? 'idle' : 'unavailable');
      return;
    }

    let cancelled = false;
    let reconnectTimer: number | null = null;

    const closeSocket = () => {
      if (wsRef.current) {
        try {
          wsRef.current.close(1000, 'Room or visibility change');
        } catch {
          // Ignore
        }
        wsRef.current = null;
      }
    };

    const connect = async () => {
      if (cancelled) return;
      if (document.visibilityState === 'hidden') {
        setSocketStatus('paused_hidden');
        closeSocket();
        return;
      }

      setSocketStatus('connecting');
      const { data } = await supabase.auth.getSession();
      const token = data?.session?.access_token;
      if (!token || cancelled) {
        setSocketStatus('unavailable');
        return;
      }

      const wsBase = WORKER_HTTP_URL.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:');
      const ws = new WebSocket(
        `${wsBase}/ws?room=${encodeURIComponent(activeRoom.id)}&token=${encodeURIComponent(token)}`
      );
      wsRef.current = ws;

      ws.onopen = () => {
        if (cancelled) return;
        setSocketStatus('live');
        fetchMissedSinceLast();
      };

      ws.onmessage = (ev) => {
        try {
          const payload = JSON.parse(String(ev.data));
          if (payload.type === 'message:new' && payload.message) {
            const incoming = payload.message as TheatreMessage;
            if (activeRoom.kind === 'chat' && !incoming.thread_id) {
              setMessages((prev) =>
                prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]
              );
            } else if (activeRoom.kind === 'forum' && incoming.thread_id === activeThreadId) {
              setMessages((prev) =>
                prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]
              );
            }
          } else if (payload.type === 'message:removed' && payload.messageId) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === payload.messageId
                  ? { ...m, body: null, status: payload.status || 'removed' }
                  : m
              )
            );
          } else if (payload.type === 'thread:new' && payload.thread) {
            const th = payload.thread as TheatreThread;
            setThreads((prev) => (prev.some((t) => t.id === th.id) ? prev : [th, ...prev]));
          } else if (payload.type === 'thread:removed' && payload.threadId) {
            setThreads((prev) =>
              prev.map((t) =>
                t.id === payload.threadId
                  ? { ...t, body: null, status: payload.status || 'removed' }
                  : t
              )
            );
          } else if (payload.type === 'user:banned' && payload.userId === user?.id) {
            setIsBanned(true);
            if (payload.reason) setBanReason(String(payload.reason));
            closeSocket();
          }
        } catch {
          // Ignore invalid socket payloads
        }
      };

      ws.onclose = (ev) => {
        if (cancelled) return;
        if (ev.code === 4003) {
          setIsBanned(true);
          setSocketStatus('unavailable');
          return;
        }
        if (document.visibilityState === 'hidden') {
          setSocketStatus('paused_hidden');
          return;
        }
        setSocketStatus('unavailable');
        reconnectTimer = window.setTimeout(() => {
          connect();
        }, 5000);
      };

      ws.onerror = () => {
        if (!cancelled) setSocketStatus('unavailable');
      };
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        setSocketStatus('paused_hidden');
        closeSocket();
      } else {
        connect();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    connect();

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      closeSocket();
    };
  }, [activeRoom?.id, profile?.user_id]); // eslint-disable-line react-hooks/exhaustive-deps -- intentional: reconnect WS on room/user change

  const handleOnboardSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setOnboardError(null);
    setOnboardBusy(true);
    try {
      const res = await callTheatreApi({
        action: 'create_profile',
        handle: handleInput.trim().toLowerCase(),
        acceptRules,
        confirm18,
      });
      setProfile(res.profile);
    } catch (err: any) {
      setOnboardError(err?.message || 'Unable to create Forums profile.');
    } finally {
      setOnboardBusy(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = composerText.trim();
    if (!activeRoom || !trimmed || !profile || !user) return;
    setActionError(null);

    const optimisticId = `opt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const optimisticMsg: TheatreMessage = {
      id: optimisticId,
      room_id: activeRoom.id,
      thread_id: activeRoom.kind === 'forum' ? activeThreadId : null,
      author_id: user.id,
      author_handle: profile.handle,
      body: trimmed,
      status: 'visible',
      report_count: 0,
      created_at: new Date().toISOString(),
      pending: true,
    };

    // Instant WhatsApp-style optimistic append & clear input
    setComposerText('');
    setMessages((prev) => [...prev, optimisticMsg]);
    requestAnimationFrame(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }));

    try {
      const res = await callTheatreApi({
        action: 'post_message',
        roomId: activeRoom.id,
        threadId: activeRoom.kind === 'forum' ? activeThreadId : null,
        body: trimmed,
      });
      if (res.message) {
        setMessages((prev) => {
          const alreadyFromWs = prev.some((m) => m.id === res.message.id);
          if (alreadyFromWs) {
            return prev.filter((m) => m.id !== optimisticId);
          }
          return prev.map((m) => (m.id === optimisticId ? res.message : m));
        });
      }
    } catch (err: any) {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
      setComposerText((curr) => curr || trimmed);
      setActionError(err?.message || 'Message failed.');
    }
  };

  const handleCreateThread = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRoom || !newThreadTitle.trim() || !newThreadBody.trim()) return;
    setActionError(null);
    setSending(true);
    try {
      const res = await callTheatreApi({
        action: 'create_thread',
        roomId: activeRoom.id,
        title: newThreadTitle.trim(),
        body: newThreadBody.trim(),
      });
      setNewThreadTitle('');
      setNewThreadBody('');
      setShowNewThread(false);
      if (res.thread) {
        setThreads((prev) => [res.thread, ...prev]);
        setActiveThreadId(res.thread.id);
      }
    } catch (err: any) {
      setActionError(err?.message || 'Failed to create thread.');
    } finally {
      setSending(false);
    }
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    setSending(true);
    try {
      const res = await callTheatreApi({
        action: 'create_room',
        name: newRoomName.trim(),
        description: newRoomDesc.trim(),
        kind: newRoomKind,
      });
      setNewRoomName('');
      setNewRoomDesc('');
      setShowNewRoom(false);
      if (res.room) {
        setRooms((prev) => [...prev, res.room]);
        setActiveRoomId(res.room.id);
      }
    } catch (err: any) {
      setActionError(err?.message || 'Failed to create room.');
    } finally {
      setSending(false);
    }
  };

  const handleDeleteOwn = async (messageId: string) => {
    setActionError(null);
    const existingBody = messagesRef.current.find((m) => m.id === messageId)?.body;
    try {
      await callTheatreApi({ action: 'delete_own_message', messageId });
      if (isAdmin && existingBody) {
        setModDeletedMap((prev) => ({ ...prev, [messageId]: existingBody }));
      }
      setMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, body: null, status: 'deleted' } : m))
      );
    } catch (err: any) {
      setActionError(err?.message || 'Unable to delete message.');
    }
  };

  const handleReport = (targetType: 'message' | 'thread', targetId: string) => {
    setActionError(null);
    setActionNotice(null);
    setReportReason('harassment_or_hate');
    setReportTarget({ type: targetType, id: targetId });
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportTarget || reportBusy) return;
    setActionError(null);
    setReportBusy(true);
    try {
      const res = await callTheatreApi({
        action: 'report_item',
        targetType: reportTarget.type,
        targetId: reportTarget.id,
        reason: reportReason,
      });
      setReportedIds((prev) => (prev.includes(reportTarget.id) ? prev : [...prev, reportTarget.id]));
      if (res.hiddenPendingReview) {
        if (reportTarget.type === 'message') {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === reportTarget.id
                ? { ...m, body: null, status: 'pending_review', report_count: res.reportCount ?? 3 }
                : m
            )
          );
        } else {
          setThreads((prev) =>
            prev.map((t) =>
              t.id === reportTarget.id
                ? { ...t, body: null, status: 'pending_review', report_count: res.reportCount ?? 3 }
                : t
            )
          );
        }
        setActionNotice('Item hidden pending administrator review (3/3 reports reached).');
      } else {
        setActionNotice(
          `Report submitted (${res.reportCount ?? 1}/3 toward auto-hide pending review).`
        );
      }
      setReportTarget(null);
    } catch (err: any) {
      setActionError(err?.message || 'Unable to report item.');
      setReportTarget(null);
    } finally {
      setReportBusy(false);
    }
  };

  const toggleBlockHandle = (handle: string) => {
    setBlockedHandles((prev) => {
      const next = prev.includes(handle)
        ? prev.filter((h) => h !== handle)
        : [...prev, handle];
      saveBlockedHandles(next);
      return next;
    });
  };

  const openAdminQueue = async () => {
    setShowAdminModal(true);
    setAdminBusy(true);
    try {
      const data = await callTheatreApi({ action: 'admin_queue' });
      setAdminQueueData(data);
    } catch (err: any) {
      setActionError(err?.message || 'Unable to load moderation queue.');
    } finally {
      setAdminBusy(false);
    }
  };

  const runAdminOp = async (payload: Record<string, unknown>) => {
    setAdminBusy(true);
    try {
      const res = await callTheatreApi({ action: 'admin_action', ...payload });
      if (res?.emailNote) setActionNotice(res.emailNote);
      const data = await callTheatreApi({ action: 'admin_queue' });
      setAdminQueueData(data);
      if (activeRoom) {
        loadRooms();
        loadRoomContent(activeRoom, activeThreadId);
      }
    } catch (err: any) {
      setActionError(err?.message || 'Admin action failed.');
    } finally {
      setAdminBusy(false);
    }
  };

  const handleConfirmGlobalBan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!banTarget || banBusy) return;
    setBanBusy(true);
    setActionError(null);
    try {
      const res = await callTheatreApi({
        action: 'admin_action',
        op: 'ban',
        targetUserId: banTarget.userId,
        roomId: banTarget.roomId,
        hours: banDurationHours,
        reason: banModalReason.trim() || 'Violation of Forums rules',
        offendingType: banTarget.offendingType,
        offendingId: banTarget.offendingId,
        offendingText: banTarget.offendingText,
        removeOffending: banRemoveOffending,
      });
      setActionNotice(
        `@${banTarget.handle} banned across all Theatre rooms & sessions. ${res?.emailNote || ''}`
      );
      setBanTarget(null);
      if (activeRoom) {
        loadRoomContent(activeRoom, activeThreadId);
      }
    } catch (err: any) {
      setActionError(err?.message || 'Unable to ban user.');
    } finally {
      setBanBusy(false);
    }
  };

  // Visible (non-blocked) messages & threads
  const visibleMessages = useMemo(
    () => messages.filter((m) => !blockedHandles.includes(m.author_handle)),
    [messages, blockedHandles]
  );

  const visibleThreads = useMemo(
    () => threads.filter((t) => !blockedHandles.includes(t.author_handle)),
    [threads, blockedHandles]
  );

  // Surface palette matching main dashboard (Dark: Obsidian & Steel-Cobalt / Light: Warm Editorial)
  const ui = isLight
    ? {
        app: 'bg-[#FAF9F5] text-[#1F1E1D]',
        sidebar: 'bg-[#F5F4ED] border-[#E8E6DC]',
        topbar: 'bg-[#F5F4ED] border-[#E8E6DC]',
        card: 'bg-white border-[#E8E6DC]',
        cardHover: 'hover:border-[#D6D3C6] hover:bg-[#FAF9F5]',
        sunken: 'bg-[#EFEDE4] border-[#E8E6DC]',
        input: 'bg-white border-[#D6D3C6] text-[#1F1E1D] placeholder:text-[#75746E] focus:border-[#C6613F]',
        textMuted: 'text-[#5E5D59]',
        textFaint: 'text-[#75746E]',
        accent: 'text-[#A6492A]',
        accentBg: 'bg-[#C6613F] hover:bg-[#B5552F] text-white',
        channelActive: 'bg-[#F6E3DA] text-[#A6492A] border-[#C6613F]/30',
        channelIdle: 'text-[#5E5D59] hover:bg-[#EFEDE4] hover:text-[#1F1E1D] border-transparent',
        iconBtn: 'border-[#E8E6DC] bg-white text-[#5E5D59] hover:text-[#1F1E1D] hover:border-[#D6D3C6]',
        msgHover: 'hover:bg-[#F5F4ED]/80',
        toolbar: 'bg-white border-[#E8E6DC] shadow-sm',
        divider: 'border-[#E8E6DC]',
      }
    : {
        app: 'bg-[#090B0F] text-[#F1F5F9]',
        sidebar: 'bg-[#0F1218] border-white/[0.08]',
        topbar: 'bg-[#0F1218] border-white/[0.08]',
        card: 'bg-[#131720] border-white/[0.08]',
        cardHover: 'hover:border-white/[0.16] hover:bg-[#161B26]',
        sunken: 'bg-[#151922] border-white/[0.08]',
        input: 'bg-[#151922] border-white/[0.12] text-[#F1F5F9] placeholder:text-[#64748B] focus:border-[#60A5FA]',
        textMuted: 'text-[#94A3B8]',
        textFaint: 'text-[#64748B]',
        accent: 'text-[#60A5FA]',
        accentBg: 'bg-[#3B82F6] hover:bg-[#60A5FA] text-white',
        channelActive: 'bg-[#3B82F6]/15 text-[#60A5FA] border-[#60A5FA]/30',
        channelIdle: 'text-[#94A3B8] hover:bg-white/[0.05] hover:text-[#F1F5F9] border-transparent',
        iconBtn: 'border-white/[0.08] bg-[#131720] text-[#94A3B8] hover:text-[#F1F5F9] hover:border-white/[0.16]',
        msgHover: 'hover:bg-[#0F1218]/90',
        toolbar: 'bg-[#161B26] border-white/[0.12] shadow-lg shadow-black/40',
        divider: 'border-white/[0.08]',
      };

  const renderBanModal = () =>
    banTarget && isAdmin ? (
      <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
        <form
          onSubmit={handleConfirmGlobalBan}
          className={`max-w-md w-full p-5 rounded-xl border space-y-3 ${ui.card}`}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-rose-400">
              <Ban size={15} />
              <span>Ban @{banTarget.handle} (All Forums)</span>
            </div>
            <button
              type="button"
              onClick={() => setBanTarget(null)}
              className={`p-1 rounded-md cursor-pointer ${ui.textMuted}`}
              aria-label="Close ban modal"
            >
              <X size={15} />
            </button>
          </div>
          <p className={`text-xs leading-relaxed ${ui.textMuted}`}>
            Blocks this user across all Forums channels and sessions, archives their offending message in the backend moderation log for support appeals, and emails their inbox if configured.
          </p>
          <div>
            <label className={`block text-[10.5px] font-mono uppercase mb-1 ${ui.textFaint}`}>
              Reason
            </label>
            <input
              type="text"
              required
              maxLength={240}
              value={banModalReason}
              onChange={(e) => setBanModalReason(e.target.value)}
              className={`w-full px-3 py-2 rounded-lg border text-xs outline-none ${ui.input}`}
            />
          </div>
          <div>
            <label className={`block text-[10.5px] font-mono uppercase mb-1 ${ui.textFaint}`}>
              Duration
            </label>
            <select
              value={banDurationHours === null ? 'perm' : String(banDurationHours)}
              onChange={(e) =>
                setBanDurationHours(e.target.value === 'perm' ? null : Number(e.target.value))
              }
              className={`w-full px-3 py-2 rounded-lg border text-xs outline-none ${ui.input}`}
            >
              <option value="perm">Permanent (All Sessions)</option>
              <option value="24">24 Hours</option>
              <option value="168">7 Days</option>
            </select>
          </div>
          {banTarget.offendingId && (
            <label className={`flex items-center gap-2 text-xs cursor-pointer ${ui.textMuted}`}>
              <input
                type="checkbox"
                checked={banRemoveOffending}
                onChange={(e) => setBanRemoveOffending(e.target.checked)}
              />
              <span>Also remove this offending {banTarget.offendingType || 'item'}</span>
            </label>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setBanTarget(null)}
              className={`px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${ui.iconBtn}`}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={banBusy}
              className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer"
            >
              {banBusy ? 'Banning...' : 'Confirm Global Ban'}
            </button>
          </div>
        </form>
      </div>
    ) : null;

  const themeToggleBtn = (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isLight ? 'Switch to dark mode' : 'Switch to light mode'}
      title={isLight ? 'Switch to dark mode' : 'Switch to light mode'}
      className={`inline-flex items-center justify-center w-8 h-8 rounded-lg border transition-colors cursor-pointer shrink-0 ${ui.iconBtn}`}
    >
      {isLight ? <Moon size={14} strokeWidth={1.75} /> : <Sun size={14} strokeWidth={1.75} />}
    </button>
  );

  if (authLoading || (user && profileLoading)) {
    return (
      <div className={`min-h-screen w-full flex items-center justify-center font-mono text-xs ${ui.app}`}>
        <div className={`flex items-center gap-2 ${ui.accent}`}>
          <Loader2 size={16} className="animate-spin" />
          <span>LOADING FORUMS...</span>
        </div>
      </div>
    );
  }

  // Signed-out gate
  if (!user) {
    return (
      <div className={`min-h-screen w-full flex flex-col transition-colors ${ui.app}`}>
        <header className={`h-14 px-4 sm:px-6 border-b flex items-center justify-between ${ui.topbar}`}>
          <button
            type="button"
            onClick={handleBack}
            className={`inline-flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer ${ui.textMuted} hover:opacity-90`}
          >
            <ArrowLeft size={14} />
            <span>Back</span>
          </button>
          <div className="flex items-center gap-2">
            {themeToggleBtn}
            <button
              type="button"
              onClick={onNavigateDashboard}
              className={`px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${ui.iconBtn}`}
            >
              Open Dashboard
            </button>
          </div>
        </header>
        <main id="main-content" className="flex-1 flex items-center justify-center p-6">
          <div className={`max-w-md w-full p-7 rounded-2xl border space-y-4 text-center ${ui.card}`}>
            <div className={`w-12 h-12 rounded-xl border flex items-center justify-center mx-auto ${ui.sunken} ${ui.accent}`}>
              <Lock size={20} />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-lg font-semibold tracking-tight">Manekshaw.Vision Forums</h1>
              <p className={`text-xs leading-relaxed ${ui.textMuted}`}>
                Moderated live chat channels and structured discussion threads for signed-in operators (18+).
              </p>
            </div>
            <div className="flex gap-2 justify-center pt-1">
              <button
                type="button"
                onClick={() => {
                  setAuthModalMode('signin');
                  setIsAuthModalOpen(true);
                }}
                className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${ui.accentBg}`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthModalMode('signup');
                  setIsAuthModalOpen(true);
                }}
                className={`px-4 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${ui.iconBtn}`}
              >
                Sign Up
              </button>
            </div>
          </div>
        </main>
        {renderBanModal()}
        {isAuthModalOpen && (
          <AuthModal
            isOpen={isAuthModalOpen}
            onClose={() => setIsAuthModalOpen(false)}
            defaultMode={authModalMode}
          />
        )}
      </div>
    );
  }

  // Banned gate (all channels & sessions)
  if (isBanned) {
    return (
      <div className={`min-h-screen w-full flex items-center justify-center p-6 transition-colors ${ui.app}`}>
        <div className={`max-w-md w-full p-6 rounded-2xl border border-rose-500/35 space-y-4 text-center ${ui.card}`}>
          <ShieldAlert size={28} className="mx-auto text-rose-400" />
          <h1 className="text-base font-semibold">Access Suspended (All Forums & Sessions)</h1>
          <p className={`text-xs ${ui.textMuted}`}>
            Your account is blocked from participating in any Manekshaw.Vision Forums channel across all sessions.
          </p>
          {banReason && (
            <div className="p-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-xs text-rose-300 font-mono">
              Reason: {banReason}
              {banExpiresAt ? ` • Expires: ${new Date(banExpiresAt).toLocaleString()}` : ' • Permanent'}
            </div>
          )}
          <div className="text-left">
            <TheatreRulesContent isLight={isLight} />
          </div>
          <button
            type="button"
            onClick={handleBack}
            className={`px-4 py-2 rounded-lg border text-xs font-medium cursor-pointer ${ui.iconBtn}`}
          >
            Go Back
          </button>
        </div>
      </div>
    );
  }

  // First-visit onboarding: handle + rules + 18+
  if (!profile) {
    return (
      <div className={`min-h-screen w-full flex flex-col transition-colors ${ui.app}`}>
        <header className={`h-14 px-4 sm:px-6 border-b flex items-center justify-between ${ui.topbar}`}>
          <button
            type="button"
            onClick={handleBack}
            className={`inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer ${ui.textMuted}`}
          >
            <ArrowLeft size={14} />
            <span>Back</span>
          </button>
          <div className="flex items-center gap-2.5">
            <span className={`text-[11px] font-mono uppercase tracking-wider ${ui.accent}`}>
              Forums Onboarding
            </span>
            {themeToggleBtn}
          </div>
        </header>
        <main id="main-content" className="flex-1 flex items-center justify-center p-4 sm:p-6">
          <form
            onSubmit={handleOnboardSubmit}
            className={`max-w-lg w-full p-6 rounded-2xl border space-y-4 ${ui.card}`}
          >
            <div className="flex items-center gap-2.5">
              <div className={`w-9 h-9 rounded-lg border flex items-center justify-center ${ui.sunken} ${ui.accent}`}>
                <Shield size={18} />
              </div>
              <div>
                <h1 className="text-base font-semibold">Pick Your Forums Handle</h1>
                <p className={`text-xs ${ui.textMuted}`}>
                  Your email and real name are never displayed publicly.
                </p>
              </div>
            </div>
            <div>
              <label className={`block text-[11px] font-mono uppercase mb-1.5 ${ui.textFaint}`}>
                Handle (3–24 chars: a-z, 0-9, _ or -)
              </label>
              <input
                type="text"
                required
                minLength={3}
                maxLength={24}
                pattern="[a-z0-9][a-z0-9_-]{2,23}"
                value={handleInput}
                onChange={(e) => setHandleInput(e.target.value.toLowerCase())}
                placeholder="e.g. sentinel_01"
                className={`w-full px-3 py-2 rounded-lg border text-xs font-mono outline-none ${ui.input}`}
              />
            </div>

            <div className={`p-3.5 rounded-xl border ${ui.sunken}`}>
              <TheatreRulesContent isLight={isLight} />
            </div>

            <label className="flex items-start gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={acceptRules}
                onChange={(e) => setAcceptRules(e.target.checked)}
                className="mt-0.5"
              />
              <span>I have read and agree to follow the Manekshaw.Vision Forums rules.</span>
            </label>

            <label className="flex items-start gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={confirm18}
                onChange={(e) => setConfirm18(e.target.checked)}
                className="mt-0.5"
              />
              <span>I am 18 or older.</span>
            </label>

            {onboardError && (
              <div className="p-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-400 text-xs">
                {onboardError}
              </div>
            )}

            <button
              type="submit"
              disabled={onboardBusy || !acceptRules || !confirm18 || handleInput.trim().length < 3}
              className={`w-full py-2.5 rounded-lg disabled:opacity-40 text-xs font-semibold cursor-pointer ${ui.accentBg}`}
            >
              {onboardBusy ? 'VERIFYING...' : 'Enter Forums'}
            </button>
          </form>
        </main>
      </div>
    );
  }

  const chatRooms = rooms.filter((r) => r.kind === 'chat');
  const forumRooms = rooms.filter((r) => r.kind === 'forum');

  return (
    <div className={`h-screen w-full flex overflow-hidden transition-colors ${ui.app}`}>
      {/* Mobile Sidebar Backdrop */}
      {mobileRoomsOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/50 md:hidden"
          onClick={() => setMobileRoomsOpen(false)}
        />
      )}

      {/* Discord-style Left Channel Sidebar */}
      <aside
        className={`${
          mobileRoomsOpen ? 'fixed inset-y-0 left-0 z-40 flex' : 'hidden md:flex'
        } w-64 shrink-0 flex-col border-r ${ui.sidebar}`}
      >
        {/* Server Header */}
        <div className={`h-13 px-3.5 border-b flex items-center justify-between gap-2 shrink-0 ${ui.divider}`}>
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={handleBack}
              className={`inline-flex items-center justify-center w-7 h-7 rounded-lg border transition-colors cursor-pointer shrink-0 ${ui.iconBtn}`}
              title="Back to previous page"
              aria-label="Back to previous page"
            >
              <ArrowLeft size={14} />
            </button>
            <div className="min-w-0">
              <div className="text-sm font-semibold tracking-tight truncate">Forums</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowNewRoom(true)}
            className={`inline-flex items-center justify-center w-7 h-7 rounded-lg border transition-colors cursor-pointer shrink-0 ${ui.iconBtn}`}
            title="Create channel"
            aria-label="Create channel"
          >
            <Plus size={14} />
          </button>
        </div>

        {/* Channels Scroll Area */}
        <div className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
          {/* Live Chat Channels */}
          <div className="space-y-1">
            <div className={`px-2 pb-1 flex items-center justify-between text-[10px] font-mono font-semibold uppercase tracking-wider ${ui.textFaint}`}>
              <span>Live Channels</span>
              <span>{chatRooms.length}</span>
            </div>
            {chatRooms.map((r) => {
              const active = r.id === activeRoomId;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    setActiveRoomId(r.id);
                    setMobileRoomsOpen(false);
                  }}
                  className={`w-full text-left px-2.5 py-2 rounded-lg text-[13px] font-medium flex items-center justify-between gap-2 border cursor-pointer transition-colors ${
                    active ? ui.channelActive : ui.channelIdle
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Hash size={14} className="shrink-0 opacity-80" />
                    <span className="truncate">{r.name}</span>
                  </span>
                  {r.is_archived && (
                    <Archive size={12} className="shrink-0 text-amber-400" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Forum Thread Channels */}
          <div className="space-y-1">
            <div className={`px-2 pb-1 flex items-center justify-between text-[10px] font-mono font-semibold uppercase tracking-wider ${ui.textFaint}`}>
              <span>Discussion Boards</span>
              <span>{forumRooms.length}</span>
            </div>
            {forumRooms.map((r) => {
              const active = r.id === activeRoomId;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    setActiveRoomId(r.id);
                    setMobileRoomsOpen(false);
                  }}
                  className={`w-full text-left px-2.5 py-2 rounded-lg text-[13px] font-medium flex items-center justify-between gap-2 border cursor-pointer transition-colors ${
                    active ? ui.channelActive : ui.channelIdle
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <MessageSquare size={14} className="shrink-0 opacity-80" />
                    <span className="truncate">{r.name}</span>
                  </span>
                  {r.is_archived && (
                    <Archive size={12} className="shrink-0 text-amber-400" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Blocked Users */}
          {blockedHandles.length > 0 && (
            <div className={`px-2 pt-3 border-t ${ui.divider}`}>
              <div className={`text-[10px] font-mono uppercase tracking-wider mb-1.5 ${ui.textFaint}`}>
                Hidden ({blockedHandles.length})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {blockedHandles.map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => toggleBlockHandle(h)}
                    className={`text-[10px] font-mono px-2 py-0.5 rounded-md border cursor-pointer ${ui.iconBtn}`}
                    title="Click to unhide"
                  >
                    @{h} ×
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Discord-style User Footer Bar */}
        <div className={`p-2.5 border-t flex items-center justify-between gap-2 shrink-0 ${ui.divider} ${isLight ? 'bg-[#EFEDE4]/70' : 'bg-[#090B0F]/60'}`}>
          <div className="flex items-center gap-2 min-w-0">
            <div className="relative shrink-0">
              <div className={`w-8 h-8 rounded-full border flex items-center justify-center text-xs font-semibold uppercase ${getAvatarClass(profile.handle, isLight)}`}>
                {profile.handle.slice(0, 1)}
              </div>
              <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-[#090B0F]" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold truncate">@{profile.handle}</div>
              <div className={`text-[10px] font-mono truncate ${ui.textFaint}`}>
                {isAdmin ? 'Admin' : 'Member'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setShowRulesModal(true)}
              className={`w-7 h-7 rounded-md border inline-flex items-center justify-center cursor-pointer ${ui.iconBtn}`}
              title="Forums rules"
              aria-label="Forums rules"
            >
              <BookOpen size={13} />
            </button>
            <button
              type="button"
              onClick={() => signOut()}
              className={`w-7 h-7 rounded-md border inline-flex items-center justify-center cursor-pointer ${ui.iconBtn}`}
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut size={13} />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Discord-style Channel Workspace */}
      <main id="main-content" className="flex-1 flex flex-col min-w-0">
        {/* Clean Single-Row Channel Header */}
        <header className={`h-13 px-3 sm:px-4 border-b flex items-center justify-between gap-2 shrink-0 ${ui.topbar}`}>
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileRoomsOpen((v) => !v)}
              className={`md:hidden inline-flex items-center justify-center w-8 h-8 rounded-lg border cursor-pointer shrink-0 ${ui.iconBtn}`}
              aria-label="Toggle channels"
            >
              <Menu size={15} />
            </button>
            <button
              type="button"
              onClick={handleBack}
              className={`md:hidden inline-flex items-center justify-center w-8 h-8 rounded-lg border cursor-pointer shrink-0 ${ui.iconBtn}`}
              aria-label="Back to previous page"
            >
              <ArrowLeft size={15} />
            </button>

            {activeRoom ? (
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  {activeRoom.kind === 'chat' ? (
                    <Hash size={16} className={`shrink-0 ${ui.textFaint}`} />
                  ) : (
                    <MessageSquare size={15} className={`shrink-0 ${ui.textFaint}`} />
                  )}
                  <span className="font-semibold text-sm truncate">{activeRoom.name}</span>
                </div>
                {activeRoom.is_archived && (
                  <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-amber-400 shrink-0">
                    Archived
                  </span>
                )}
                {activeRoom.description && (
                  <span className={`hidden lg:inline-block pl-2.5 border-l text-xs truncate ${ui.divider} ${ui.textMuted}`}>
                    {activeRoom.description}
                  </span>
                )}
              </div>
            ) : (
              <span className="font-semibold text-sm">Forums</span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`hidden sm:inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[10px] font-mono border ${
                socketStatus === 'live'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                  : socketStatus === 'paused_hidden'
                  ? `${ui.sunken} ${ui.textFaint}`
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-400'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  socketStatus === 'live'
                    ? 'bg-emerald-400'
                    : socketStatus === 'paused_hidden'
                    ? 'bg-slate-400'
                    : 'bg-amber-400'
                }`}
              />
              <span>
                {socketStatus === 'live'
                  ? 'LIVE'
                  : socketStatus === 'connecting'
                  ? 'SYNCING'
                  : socketStatus === 'paused_hidden'
                  ? 'PAUSED'
                  : 'OFFLINE'}
              </span>
            </span>

            {isAdmin && activeRoom && (
              <button
                type="button"
                onClick={() =>
                  runAdminOp({
                    op: activeRoom.is_archived ? 'unarchive_room' : 'archive_room',
                    roomId: activeRoom.id,
                  })
                }
                className={`hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer ${ui.iconBtn}`}
              >
                <Archive size={12} />
                <span>{activeRoom.is_archived ? 'Unarchive' : 'Archive'}</span>
              </button>
            )}

            {isAdmin && (
              <button
                type="button"
                onClick={openAdminQueue}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 text-[11px] font-medium text-amber-400 cursor-pointer"
              >
                <ShieldAlert size={13} />
                <span className="hidden sm:inline">Mod</span>
              </button>
            )}

            {themeToggleBtn}
          </div>
        </header>

        {/* Feed / Channel Stream */}
        {activeRoom ? (
          <>
            <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-1">
              {loadingFeed && (
                <div className={`text-xs font-mono flex items-center gap-2 py-2 ${ui.textMuted}`}>
                  <Loader2 size={14} className="animate-spin" />
                  <span>Loading messages...</span>
                </div>
              )}

              {hasOlder && (
                <div className="text-center py-2">
                  <button
                    type="button"
                    onClick={handleLoadOlder}
                    className={`px-3 py-1 rounded-lg border text-[11px] font-mono cursor-pointer ${ui.iconBtn}`}
                  >
                    Load older 50
                  </button>
                </div>
              )}

              {/* Forum Thread Index */}
              {activeRoom.kind === 'forum' && !activeThreadId && (
                <div className="max-w-4xl mx-auto w-full space-y-3 py-1">
                  <div className="flex items-center justify-between gap-2 pb-1">
                    <div className={`inline-flex items-center gap-1.5 text-xs font-mono ${ui.textMuted}`}>
                      <Users size={13} />
                      <span>{visibleThreads.length} threads</span>
                    </div>
                    {!activeRoom.is_archived && (
                      <button
                        type="button"
                        onClick={() => setShowNewThread((v) => !v)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${ui.accentBg}`}
                      >
                        <Plus size={13} />
                        <span>{showNewThread ? 'Cancel' : 'New Post'}</span>
                      </button>
                    )}
                  </div>

                  {showNewThread && (
                    <form
                      onSubmit={handleCreateThread}
                      className={`p-4 rounded-xl border space-y-2.5 ${ui.card}`}
                    >
                      <input
                        type="text"
                        required
                        minLength={3}
                        maxLength={140}
                        value={newThreadTitle}
                        onChange={(e) => setNewThreadTitle(e.target.value)}
                        placeholder="Title (3–140 chars)"
                        className={`w-full px-3 py-2 rounded-lg border text-sm font-medium outline-none ${ui.input}`}
                      />
                      <textarea
                        required
                        maxLength={1000}
                        rows={3}
                        value={newThreadBody}
                        onChange={(e) => setNewThreadBody(e.target.value)}
                        placeholder="Write your post (plain text, max 1000 chars)..."
                        className={`w-full px-3 py-2 rounded-lg border text-xs outline-none resize-none ${ui.input}`}
                      />
                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={sending}
                          className={`px-4 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${ui.accentBg}`}
                        >
                          Publish Post
                        </button>
                      </div>
                    </form>
                  )}

                  {visibleThreads.length === 0 && !loadingFeed && (
                    <div className={`p-8 rounded-xl border text-center text-xs ${ui.card} ${ui.textMuted}`}>
                      No threads yet. Start the first discussion.
                    </div>
                  )}

                  <div className="space-y-2">
                    {visibleThreads.map((th) => (
                      <div
                        key={th.id}
                        className={`group p-4 rounded-xl border transition-colors ${ui.card} ${ui.cardHover}`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0 flex-1">
                            <div className={`w-8 h-8 rounded-full border flex items-center justify-center text-xs font-semibold uppercase shrink-0 mt-0.5 ${getAvatarClass(th.author_handle, isLight)}`}>
                              {th.author_handle.slice(0, 1)}
                            </div>
                            <div className="min-w-0 flex-1 space-y-1">
                              <button
                                type="button"
                                onClick={() => setActiveThreadId(th.id)}
                                className="text-left font-semibold text-sm hover:underline cursor-pointer break-words"
                              >
                                {th.title}
                              </button>
                              <div className={`text-[11px] font-mono ${ui.textFaint}`}>
                                @{th.author_handle} · {new Date(th.created_at).toLocaleString()}
                              </div>
                              {th.status === 'visible' ? (
                                <p className={`text-xs leading-relaxed line-clamp-2 whitespace-pre-wrap break-words ${ui.textMuted}`}>
                                  {th.body}
                                </p>
                              ) : (
                                <p className={`text-xs italic ${ui.textFaint}`}>[{th.status}]</p>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1 opacity-70 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity shrink-0">
                            <button
                              type="button"
                              onClick={() => handleReport('thread', th.id)}
                              title="Report thread"
                              className={`p-1.5 rounded-md cursor-pointer ${ui.textFaint} hover:text-amber-400`}
                            >
                              <Flag size={13} />
                            </button>
                            {th.author_id !== user.id && (
                              <button
                                type="button"
                                onClick={() => toggleBlockHandle(th.author_handle)}
                                title={`Hide @${th.author_handle} locally`}
                                className={`p-1.5 rounded-md cursor-pointer ${ui.textFaint} hover:text-rose-400`}
                              >
                                <UserX size={13} />
                              </button>
                            )}
                            {isAdmin && th.author_id !== user.id && (
                              <button
                                type="button"
                                onClick={() => {
                                  setBanModalReason('Violation of Forums rules');
                                  setBanDurationHours(null);
                                  setBanRemoveOffending(true);
                                  setBanTarget({
                                    userId: th.author_id,
                                    handle: th.author_handle,
                                    roomId: th.room_id,
                                    offendingType: 'thread',
                                    offendingId: th.id,
                                    offendingText: `${th.title}\n${th.body || ''}`.trim(),
                                  });
                                }}
                                title={`Ban @${th.author_handle} across all Forums`}
                                className="p-1.5 rounded-md text-rose-400/80 hover:text-rose-400 cursor-pointer"
                              >
                                <Ban size={13} />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Forum Thread Detail Header */}
              {activeRoom.kind === 'forum' && activeThread && (
                <div className="max-w-4xl mx-auto w-full space-y-3 pb-3">
                  <button
                    type="button"
                    onClick={() => setActiveThreadId(null)}
                    className={`inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer ${ui.accent} hover:underline`}
                  >
                    <ArrowLeft size={13} />
                    <span>All Threads</span>
                  </button>
                  <div className={`p-4 rounded-xl border space-y-2 ${ui.card}`}>
                    <h2 className="text-base font-semibold break-words">{activeThread.title}</h2>
                    <div className={`flex items-center gap-2 text-[11px] font-mono ${ui.textFaint}`}>
                      <span>@{activeThread.author_handle}</span>
                      <span>·</span>
                      <span>{new Date(activeThread.created_at).toLocaleString()}</span>
                    </div>
                    <p className={`text-sm leading-relaxed whitespace-pre-wrap break-words ${isLight ? 'text-[#1F1E1D]' : 'text-[#E2E8F0]'}`}>
                      {activeThread.status === 'visible' ? activeThread.body : `[${activeThread.status}]`}
                    </p>
                  </div>
                </div>
              )}

              {/* Discord-style Message Stream */}
              {(activeRoom.kind === 'chat' || activeThreadId) && (
                <div className={activeRoom.kind === 'forum' ? 'max-w-4xl mx-auto w-full' : 'w-full'}>
                  {visibleMessages.length === 0 && !loadingFeed && (
                    <div className="py-12 px-2 space-y-1.5">
                      <div className={`w-12 h-12 rounded-2xl border flex items-center justify-center mb-3 ${ui.sunken} ${ui.accent}`}>
                        <Hash size={22} />
                      </div>
                      <h3 className="text-lg font-semibold">Welcome to #{activeRoom.name}</h3>
                      <p className={`text-xs ${ui.textMuted}`}>
                        {activeRoom.description || 'This is the beginning of this channel.'}
                      </p>
                    </div>
                  )}

                  {visibleMessages.map((m) => (
                    <div
                      key={m.id}
                      className={`group relative flex items-start gap-3 px-2.5 py-2 rounded-lg transition-colors ${ui.msgHover}`}
                    >
                      <div className={`w-9 h-9 rounded-full border flex items-center justify-center text-xs font-semibold uppercase shrink-0 mt-0.5 ${getAvatarClass(m.author_handle, isLight)}`}>
                        {m.author_handle.slice(0, 1)}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-2">
                          <span className="text-[13px] font-semibold leading-tight">
                            @{m.author_handle}
                          </span>
                          <span className={`text-[10.5px] font-mono ${ui.textFaint}`}>
                            {new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>

                        {m.status === 'visible' ? (
                          <p
                            className={`text-[13.5px] whitespace-pre-wrap break-words leading-relaxed mt-0.5 ${
                              m.pending ? ui.textFaint : isLight ? 'text-[#1F1E1D]' : 'text-[#E2E8F0]'
                            }`}
                          >
                            {m.body}
                            {m.pending && (
                              <span className={`ml-2 text-[10px] font-mono ${ui.accent}`}>
                                sending...
                              </span>
                            )}
                          </p>
                        ) : (
                          <div className="space-y-1 mt-0.5">
                            <p className={`text-xs italic ${ui.textFaint}`}>
                              [{m.status === 'deleted' ? 'Deleted by author' : 'Removed by moderation'}]
                            </p>
                            {isAdmin && (modDeletedMap[m.id] || m.original_text) && (
                              <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-1.5 whitespace-pre-wrap break-words">
                                <span className="text-[9.5px] font-mono uppercase text-amber-400 mr-1.5">
                                  [MOD LOG]
                                </span>
                                {modDeletedMap[m.id] || m.original_text}
                              </p>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Discord-style Floating Hover Action Bar */}
                      <div className={`absolute -top-2.5 right-2 flex items-center gap-0.5 px-1 py-0.5 rounded-lg border opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto transition-opacity ${ui.toolbar}`}>
                        {m.status === 'visible' && (
                          <button
                            type="button"
                            disabled={reportedIds.includes(m.id)}
                            onClick={() => handleReport('message', m.id)}
                            title={reportedIds.includes(m.id) ? 'Reported' : 'Report message'}
                            className={`p-1.5 rounded-md cursor-pointer ${
                              reportedIds.includes(m.id)
                                ? 'text-amber-400 cursor-default'
                                : `${ui.textMuted} hover:text-amber-400`
                            }`}
                          >
                            <Flag size={13} />
                          </button>
                        )}
                        {m.author_id !== user.id && (
                          <button
                            type="button"
                            onClick={() => toggleBlockHandle(m.author_handle)}
                            title={`Hide @${m.author_handle} locally`}
                            className={`p-1.5 rounded-md cursor-pointer ${ui.textMuted} hover:text-rose-400`}
                          >
                            <UserX size={13} />
                          </button>
                        )}
                        {isAdmin && m.author_id !== user.id && !m.pending && (
                          <button
                            type="button"
                            onClick={() => {
                              setBanModalReason('Violation of Forums rules');
                              setBanDurationHours(null);
                              setBanRemoveOffending(true);
                              setBanTarget({
                                userId: m.author_id,
                                handle: m.author_handle,
                                roomId: m.room_id,
                                offendingType: 'message',
                                offendingId: m.id,
                                offendingText: m.body || modDeletedMap[m.id] || null,
                              });
                            }}
                            title={`Ban @${m.author_handle} across all Forums`}
                            className="p-1.5 rounded-md text-rose-400/85 hover:text-rose-400 cursor-pointer"
                          >
                            <Ban size={13} />
                          </button>
                        )}
                        {(m.author_id === user.id || isAdmin) && m.status === 'visible' && !m.pending && (
                          <button
                            type="button"
                            onClick={() =>
                              m.author_id === user.id
                                ? handleDeleteOwn(m.id)
                                : runAdminOp({ op: 'remove', targetType: 'message', targetId: m.id })
                            }
                            title={m.author_id === user.id ? 'Delete message' : 'Admin remove'}
                            className={`p-1.5 rounded-md cursor-pointer ${ui.textMuted} hover:text-rose-400`}
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Notices / Errors */}
            {actionNotice && (
              <div className="mx-4 sm:mx-6 mb-2 px-3 py-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 text-xs flex items-center justify-between">
                <span>{actionNotice}</span>
                <button type="button" onClick={() => setActionNotice(null)} className="cursor-pointer">
                  <X size={13} />
                </button>
              </div>
            )}

            {actionError && (
              <div className="mx-4 sm:mx-6 mb-2 px-3 py-2 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-400 text-xs flex items-center justify-between">
                <span>{actionError}</span>
                <button type="button" onClick={() => setActionError(null)} className="cursor-pointer">
                  <X size={13} />
                </button>
              </div>
            )}

            {/* Floating Discord-style Composer */}
            {(activeRoom.kind === 'chat' || activeThreadId) && (
              <form
                onSubmit={handleSendMessage}
                className="px-4 sm:px-6 pb-4 pt-2 shrink-0"
              >
                {activeRoom.is_archived ? (
                  <div className={`text-xs font-mono text-amber-400 text-center py-2.5 rounded-xl border ${ui.sunken}`}>
                    This channel is archived and read-only.
                  </div>
                ) : isMuted ? (
                  <div className={`text-xs font-mono text-rose-400 text-center py-2.5 rounded-xl border ${ui.sunken}`}>
                    Your account is currently muted.
                  </div>
                ) : (
                  <div className={activeRoom.kind === 'forum' ? 'max-w-4xl mx-auto w-full' : 'w-full'}>
                    <div className={`flex items-end gap-2 p-2 rounded-xl border ${ui.card}`}>
                      <textarea
                        rows={1}
                        maxLength={1000}
                        value={composerText}
                        onChange={(e) => setComposerText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            handleSendMessage(e);
                          }
                        }}
                        placeholder={`Message #${activeRoom.slug}`}
                        className={`flex-1 min-w-0 px-2 py-1.5 bg-transparent text-sm outline-none resize-none max-h-32 ${
                          isLight ? 'text-[#1F1E1D] placeholder:text-[#75746E]' : 'text-[#F1F5F9] placeholder:text-[#64748B]'
                        }`}
                      />
                      <span className={`text-[10px] font-mono pb-2 shrink-0 ${ui.textFaint}`}>
                        {composerText.length > 0 ? `${composerText.length}/1000` : ''}
                      </span>
                      <button
                        type="submit"
                        disabled={sending || !composerText.trim()}
                        className={`inline-flex items-center justify-center w-9 h-9 rounded-lg disabled:opacity-40 cursor-pointer shrink-0 transition-colors ${ui.accentBg}`}
                        aria-label="Send message"
                      >
                        {sending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
                      </button>
                    </div>
                  </div>
                )}
              </form>
            )}
          </>
        ) : (
          <div className={`flex-1 flex items-center justify-center text-xs font-mono ${ui.textFaint}`}>
            Select a channel to begin.
          </div>
        )}
      </main>

      {/* Create Channel Modal */}
      {showNewRoom && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateRoom}
            className={`max-w-md w-full p-5 rounded-xl border space-y-3 ${ui.card}`}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Create Channel</h2>
              <button type="button" onClick={() => setShowNewRoom(false)} className={`p-1 rounded cursor-pointer ${ui.textMuted}`}>
                <X size={15} />
              </button>
            </div>
            <p className={`text-[11px] ${ui.textMuted}`}>
              Max 2 channels/day for accounts over 24 hours old. Name & description are moderated.
            </p>
            <input
              type="text"
              required
              minLength={2}
              maxLength={60}
              value={newRoomName}
              onChange={(e) => setNewRoomName(e.target.value)}
              placeholder="Channel name"
              className={`w-full px-3 py-2 rounded-lg border text-xs outline-none ${ui.input}`}
            />
            <input
              type="text"
              maxLength={280}
              value={newRoomDesc}
              onChange={(e) => setNewRoomDesc(e.target.value)}
              placeholder="Short topic description"
              className={`w-full px-3 py-2 rounded-lg border text-xs outline-none ${ui.input}`}
            />
            <select
              value={newRoomKind}
              onChange={(e) => setNewRoomKind(e.target.value as 'chat' | 'forum')}
              className={`w-full px-3 py-2 rounded-lg border text-xs outline-none ${ui.input}`}
            >
              <option value="chat">Live Chat Channel</option>
              <option value="forum">Discussion Board (Threads)</option>
            </select>
            <button
              type="submit"
              disabled={sending}
              className={`w-full py-2 rounded-lg text-xs font-semibold cursor-pointer ${ui.accentBg}`}
            >
              Create Channel
            </button>
          </form>
        </div>
      )}

      {/* Rules Modal */}
      {showRulesModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className={`max-w-lg w-full p-5 rounded-xl border space-y-3 ${ui.card}`}>
            <div className="flex items-center justify-between">
              <div className={`flex items-center gap-2 text-sm font-semibold ${ui.accent}`}>
                <CheckCircle2 size={16} />
                <span>Forums Rules & Support</span>
              </div>
              <button type="button" onClick={() => setShowRulesModal(false)} className={`p-1 rounded cursor-pointer ${ui.textMuted}`}>
                <X size={15} />
              </button>
            </div>
            <TheatreRulesContent isLight={isLight} />
          </div>
        </div>
      )}

      {/* Report Reason Modal */}
      {reportTarget && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitReport}
            className={`max-w-sm w-full p-5 rounded-xl border border-amber-500/35 space-y-3 ${ui.card}`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-amber-400">
                <Flag size={15} />
                <span>Report {reportTarget.type === 'thread' ? 'Thread' : 'Message'}</span>
              </div>
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className={`p-1 rounded cursor-pointer ${ui.textMuted}`}
              >
                <X size={15} />
              </button>
            </div>
            <p className={`text-[11px] ${ui.textMuted}`}>
              3 distinct member reports automatically hide an item pending administrator review.
            </p>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className={`w-full px-3 py-2 rounded-lg border text-xs outline-none ${ui.input}`}
            >
              <option value="harassment_or_hate">Harassment, slurs, or hate speech</option>
              <option value="sexual_content">Sexual content</option>
              <option value="personal_details_doxxing">Personal details / doxxing</option>
              <option value="classified_or_live_movements">Classified or live troop/asset movements</option>
              <option value="spam_or_off_topic">Spam or off-topic abuse</option>
            </select>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className={`px-3 py-1.5 rounded-lg border text-xs cursor-pointer ${ui.iconBtn}`}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={reportBusy}
                className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold cursor-pointer"
              >
                {reportBusy ? 'Submitting...' : 'Submit Report'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Admin Moderation Queue Modal */}
      {showAdminModal && isAdmin && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className={`max-w-2xl w-full max-h-[85vh] overflow-y-auto p-5 rounded-xl border border-amber-500/35 space-y-4 ${ui.card}`}>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-amber-400 font-mono">
                ADMIN MODERATION QUEUE
              </h2>
              <button type="button" onClick={() => setShowAdminModal(false)} className={`p-1 rounded cursor-pointer ${ui.textMuted}`}>
                <X size={16} />
              </button>
            </div>

            {adminBusy && <div className={`text-xs font-mono ${ui.textMuted}`}>Loading...</div>}

            {adminQueueData && (
              <div className="space-y-4 text-xs">
                <div>
                  <div className="font-mono font-semibold mb-2">
                    Pending Review / Removed Messages ({adminQueueData.pendingMessages?.length || 0})
                  </div>
                  <div className="space-y-2">
                    {(adminQueueData.pendingMessages || []).map((pm: TheatreMessage) => (
                      <div key={pm.id} className={`p-3 rounded-lg border space-y-1.5 ${ui.sunken}`}>
                        <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                          <span>@{pm.author_handle} · {pm.status} · reports: {pm.report_count}</span>
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => runAdminOp({ op: 'remove', targetType: 'message', targetId: pm.id })}
                              className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-400 cursor-pointer"
                            >
                              Remove
                            </button>
                            <button
                              type="button"
                              onClick={() => runAdminOp({ op: 'restore', targetType: 'message', targetId: pm.id })}
                              className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-400 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <RotateCcw size={10} />
                              Restore
                            </button>
                            <button
                              type="button"
                              onClick={() => runAdminOp({ op: 'mute', targetUserId: pm.author_id, hours: 24, roomId: pm.room_id })}
                              className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-400 cursor-pointer"
                            >
                              Mute 24h
                            </button>
                            <button
                              type="button"
                              onClick={() => runAdminOp({ op: 'ban', targetUserId: pm.author_id, roomId: pm.room_id })}
                              className="px-2 py-0.5 rounded bg-rose-600/30 text-rose-300 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Ban size={10} />
                              Ban
                            </button>
                          </div>
                        </div>
                        <p className={`whitespace-pre-wrap break-words ${ui.textMuted}`}>
                          {pm.body || pm.original_text || '[no preserved text]'}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="font-mono font-semibold mb-2">
                    Recent Moderation Log ({adminQueueData.modLogs?.length || 0})
                  </div>
                  <div className="space-y-1 max-h-48 overflow-y-auto">
                    {(adminQueueData.modLogs || []).map((log: any) => (
                      <div key={log.id} className={`p-2 rounded-lg border font-mono text-[10.5px] ${ui.sunken} ${ui.textMuted}`}>
                        [{log.action}] {log.target_type} · {log.reason || 'n/a'}{' '}
                        {log.original_text ? `· "${String(log.original_text).slice(0, 80)}"` : ''}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {renderBanModal()}

      {isAuthModalOpen && (
        <AuthModal
          isOpen={isAuthModalOpen}
          onClose={() => setIsAuthModalOpen(false)}
          defaultMode={authModalMode}
        />
      )}
    </div>
  );
};

export const TheatrePage: React.FC<TheatrePageProps> = (props) => (
  <AuthProvider>
    <TheatreInner {...props} />
  </AuthProvider>
);
