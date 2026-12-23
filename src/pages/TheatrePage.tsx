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
  Wifi,
  WifiOff,
  Loader2,
  Lock,
  Sun,
  Moon,
} from 'lucide-react';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { supabase, isSupabaseConfigured } from '../services/supabaseClient';
import { AuthModal } from '../components/AuthModal';
import { ThemeMode } from '../types';

interface TheatrePageProps {
  onNavigateHome: () => void;
  onNavigateDashboard: () => void;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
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

const TheatreRulesContent: React.FC = () => (
  <div className="space-y-3 text-xs text-slate-300 leading-relaxed">
    <div className="font-mono font-bold text-sky-400 uppercase tracking-wider text-[11px]">
      Theatre Rules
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
    <p className="text-[11px] text-amber-300/90 font-medium">
      Breaking these rules can get your post removed or your account banned.
    </p>
    <div className="p-2.5 rounded border border-slate-800 bg-slate-900/70 text-[11px] font-mono text-slate-300">
      <strong>Support and appeals:</strong>{' '}
      <a
        href="mailto:support.manvis@proton.me"
        className="text-sky-400 hover:underline"
      >
        support.manvis@proton.me
      </a>
    </div>
  </div>
);

const TheatreInner: React.FC<TheatrePageProps> = ({
  onNavigateHome,
  onNavigateDashboard,
  theme = 'dark',
  onToggleTheme,
}) => {
  const { user, loading: authLoading, isAdmin, signOut } = useAuth();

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
  const [banModalReason, setBanModalReason] = useState('Violation of Theatre rules');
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
  }, [activeRoom?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (activeRoom?.kind === 'forum') {
      loadRoomContent(activeRoom, activeThreadId);
    }
  }, [activeThreadId]); // eslint-disable-line react-hooks/exhaustive-deps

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
  }, [activeRoom?.id, profile?.user_id]); // eslint-disable-line react-hooks/exhaustive-deps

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
      setOnboardError(err?.message || 'Unable to create Theatre profile.');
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
        reason: banModalReason.trim() || 'Violation of Theatre rules',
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

  if (authLoading || (user && profileLoading)) {
    return (
      <div className="min-h-screen w-full bg-[#06090e] text-slate-200 flex items-center justify-center font-mono text-xs">
        <div className="flex items-center gap-2 text-sky-400">
          <Loader2 size={16} className="animate-spin" />
          <span>AUTHENTICATING THEATRE SESSION...</span>
        </div>
      </div>
    );
  }

  // Signed-out gate
  if (!user) {
    return (
      <div className="min-h-screen w-full bg-[#06090e] text-slate-100 flex flex-col">
        <header className="px-6 py-4 border-b border-white/[0.06] bg-[#070b14] flex items-center justify-between">
          <button
            onClick={onNavigateHome}
            className="flex items-center gap-2 text-xs font-mono text-slate-400 hover:text-white cursor-pointer"
          >
            <ArrowLeft size={14} />
            <span>HOME</span>
          </button>
          <button
            onClick={onNavigateDashboard}
            className="text-xs font-mono text-sky-400 hover:underline cursor-pointer"
          >
            OPEN DASHBOARD
          </button>
        </header>
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md w-full p-6 rounded-lg border border-sky-500/30 bg-[#0B101B] space-y-4 text-center">
            <div className="w-11 h-11 rounded-full bg-sky-500/10 border border-sky-500/30 flex items-center justify-center mx-auto text-sky-400">
              <Lock size={20} />
            </div>
            <h1 className="text-lg font-bold tracking-tight">Manekshaw.Vision Theatre</h1>
            <p className="text-xs text-slate-400 leading-relaxed">
              Moderated community chat rooms and analytical forum threads are restricted to signed-in operators (18+).
            </p>
            <div className="flex gap-2 justify-center pt-1">
              <button
                onClick={() => {
                  setAuthModalMode('signin');
                  setIsAuthModalOpen(true);
                }}
                className="px-4 py-2 rounded bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold cursor-pointer"
              >
                Sign In
              </button>
              <button
                onClick={() => {
                  setAuthModalMode('signup');
                  setIsAuthModalOpen(true);
                }}
                className="px-4 py-2 rounded border border-slate-700 hover:border-slate-500 text-slate-200 text-xs font-semibold cursor-pointer"
              >
                Sign Up
              </button>
            </div>
          </div>
        </main>
        {/* Global Ban Modal (All Theatres & Sessions) */}
      {banTarget && isAdmin && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmGlobalBan}
            className="max-w-md w-full p-5 rounded-lg border border-rose-500/40 bg-[#0B101B] space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-rose-300">
                <Ban size={15} />
                <span>Ban @{banTarget.handle} (All Theatres)</span>
              </div>
              <button
                type="button"
                onClick={() => setBanTarget(null)}
                className="cursor-pointer text-slate-400 hover:text-white"
              >
                <X size={15} />
              </button>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Blocks this user across all Theatre rooms and sessions, archives their offending message in the backend moderation log for support appeals, and emails their inbox if configured.
            </p>
            <div>
              <label className="block text-[10.5px] font-mono uppercase text-slate-400 mb-1">
                Reason
              </label>
              <input
                type="text"
                required
                maxLength={240}
                value={banModalReason}
                onChange={(e) => setBanModalReason(e.target.value)}
                className="w-full px-3 py-1.5 rounded border border-slate-700 bg-slate-900 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[10.5px] font-mono uppercase text-slate-400 mb-1">
                Duration
              </label>
              <select
                value={banDurationHours === null ? 'perm' : String(banDurationHours)}
                onChange={(e) =>
                  setBanDurationHours(e.target.value === 'perm' ? null : Number(e.target.value))
                }
                className="w-full px-3 py-1.5 rounded border border-slate-700 bg-slate-900 text-xs text-white"
              >
                <option value="perm">Permanent (All Sessions)</option>
                <option value="24">24 Hours</option>
                <option value="168">7 Days</option>
              </select>
            </div>
            {banTarget.offendingId && (
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={banRemoveOffending}
                  onChange={(e) => setBanRemoveOffending(e.target.checked)}
                />
                <span>Also remove this offending {banTarget.offendingType || 'item'}</span>
              </label>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setBanTarget(null)}
                className="px-3 py-1.5 rounded border border-slate-700 text-xs text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={banBusy}
                className="px-3 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
              >
                {banBusy ? 'Banning...' : 'Confirm Global Ban'}
              </button>
            </div>
          </form>
        </div>
      )}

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

  // Banned gate (all rooms & sessions)
  if (isBanned) {
    return (
      <div className="min-h-screen w-full bg-[#06090e] text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full p-6 rounded-lg border border-rose-500/40 bg-[#0B101B] space-y-3 text-center">
          <ShieldAlert size={28} className="mx-auto text-rose-400" />
          <h1 className="text-base font-bold">Access Suspended (All Theatres & Sessions)</h1>
          <p className="text-xs text-slate-300">
            Your account is blocked from participating in any Manekshaw.Vision Theatre room across all sessions.
          </p>
          {banReason && (
            <div className="p-2.5 rounded border border-rose-500/30 bg-rose-500/10 text-xs text-rose-300 font-mono">
              Reason: {banReason}
              {banExpiresAt ? ` • Expires: ${new Date(banExpiresAt).toLocaleString()}` : ' • Permanent'}
            </div>
          )}
          <TheatreRulesContent />
          <button
            onClick={onNavigateDashboard}
            className="px-4 py-2 rounded border border-slate-700 text-xs font-mono hover:border-slate-500 cursor-pointer"
          >
            Return to Dashboard
          </button>
        </div>
      </div>
    );
  }

  // First-visit onboarding: handle + rules + 18+
  if (!profile) {
    return (
      <div className="min-h-screen w-full bg-[#06090e] text-slate-100 flex flex-col">
        <header className="px-6 py-4 border-b border-white/[0.06] bg-[#070b14] flex items-center justify-between">
          <button
            onClick={onNavigateDashboard}
            className="flex items-center gap-2 text-xs font-mono text-slate-400 hover:text-white cursor-pointer"
          >
            <ArrowLeft size={14} />
            <span>DASHBOARD</span>
          </button>
          <span className="text-xs font-mono text-sky-400">THEATRE ONBOARDING</span>
        </header>
        <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
          <form
            onSubmit={handleOnboardSubmit}
            className="max-w-lg w-full p-6 rounded-lg border border-sky-500/30 bg-[#0B101B] space-y-4"
          >
            <div className="flex items-center gap-2.5">
              <Shield size={18} className="text-sky-400" />
              <h1 className="text-base font-bold">Establish Your Theatre Handle</h1>
            </div>
            <p className="text-xs text-slate-400">
              Your email and real name are never displayed in Theatre. Choose a unique public handle.
            </p>
            <div>
              <label className="block text-[11px] font-mono uppercase text-slate-400 mb-1">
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
                className="w-full px-3 py-2 rounded border border-slate-700 bg-slate-900 text-xs font-mono text-white outline-none focus:border-sky-400"
              />
            </div>

            <div className="p-3 rounded border border-slate-800 bg-slate-950/60">
              <div className="text-[11px] font-mono font-bold text-sky-400 mb-2">
                COMMUNITY RULES & COMPLAINTS
              </div>
              <TheatreRulesContent />
            </div>

            <label className="flex items-start gap-2 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={acceptRules}
                onChange={(e) => setAcceptRules(e.target.checked)}
                className="mt-0.5"
              />
              <span>I have read and agree to follow the Manekshaw.Vision Theatre rules.</span>
            </label>

            <label className="flex items-start gap-2 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={confirm18}
                onChange={(e) => setConfirm18(e.target.checked)}
                className="mt-0.5"
              />
              <span>I am 18 or older.</span>
            </label>

            {onboardError && (
              <div className="p-2.5 rounded border border-rose-500/30 bg-rose-500/10 text-rose-400 text-xs">
                {onboardError}
              </div>
            )}

            <button
              type="submit"
              disabled={onboardBusy || !acceptRules || !confirm18 || handleInput.trim().length < 3}
              className="w-full py-2.5 rounded bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 text-xs font-bold cursor-pointer"
            >
              {onboardBusy ? 'VERIFYING...' : 'Enter Theatre'}
            </button>
          </form>
        </main>
      </div>
    );
  }

  return (
    <div className="h-screen w-full bg-[var(--bg-app)] text-[var(--text-primary)] flex flex-col overflow-hidden transition-colors">
      {/* Top Header */}
      <header className="h-12 px-3 sm:px-4 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] flex items-center justify-between shrink-0 gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setMobileRoomsOpen((v) => !v)}
            className="md:hidden p-1.5 rounded-lg border border-[var(--border-subtle)] text-[var(--text-secondary)] cursor-pointer"
            aria-label="Toggle rooms"
          >
            <Menu size={16} strokeWidth={1.75} />
          </button>
          <button
            onClick={onNavigateDashboard}
            className="hidden sm:flex items-center gap-1.5 text-xs font-mono text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <ArrowLeft size={13} strokeWidth={1.75} />
            <span>DASHBOARD</span>
          </button>
          <span className="text-xs font-mono font-bold tracking-wider text-[var(--accent-text)] truncate">
            MANVIS // THEATRE
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="p-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun size={13} strokeWidth={1.75} /> : <Moon size={13} strokeWidth={1.75} />}
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowRulesModal(true)}
            className="px-2 py-1 rounded-lg border border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--surface)] text-[11px] font-mono text-[var(--text-secondary)] flex items-center gap-1 cursor-pointer"
          >
            <BookOpen size={12} />
            <span className="hidden sm:inline">Rules</span>
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={openAdminQueue}
              className="px-2 py-1 rounded border border-amber-500/40 bg-amber-500/10 text-[11px] font-mono text-amber-300 flex items-center gap-1 cursor-pointer"
            >
              <ShieldAlert size={12} />
              <span>Mod Queue</span>
            </button>
          )}
          <span className="px-2 py-1 rounded bg-slate-900 border border-slate-800 text-[11px] font-mono text-sky-300">
            @{profile.handle}
          </span>
          <button
            type="button"
            onClick={() => signOut()}
            className="px-2 py-1 rounded border border-slate-800 hover:border-slate-600 text-[11px] font-mono text-slate-400 hover:text-white cursor-pointer"
          >
            Sign Out
          </button>
        </div>
      </header>

      {/* Main 2-column body (Rooms left, Messages/Threads middle + Composer bottom) */}
      <div className="flex-1 flex min-h-0 relative">
        {/* Left Room List */}
        <aside
          className={`${
            mobileRoomsOpen ? 'fixed inset-y-12 left-0 z-40 flex' : 'hidden md:flex'
          } w-64 shrink-0 flex-col border-r border-white/[0.08] bg-[#080d17]`}
        >
          <div className="p-3 border-b border-white/[0.06] flex items-center justify-between">
            <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-400">
              Rooms
            </span>
            <button
              type="button"
              onClick={() => setShowNewRoom(true)}
              className="px-2 py-1 rounded bg-sky-500/15 border border-sky-500/30 text-sky-300 text-[11px] font-mono flex items-center gap-1 hover:bg-sky-500/25 cursor-pointer"
            >
              <Plus size={12} />
              <span>New</span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-4">
            <div>
              <div className="px-2 pb-1 text-[10px] font-mono uppercase tracking-wider text-slate-500">
                Live Chat Rooms
              </div>
              <div className="space-y-0.5">
                {rooms
                  .filter((r) => r.kind === 'chat')
                  .map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => {
                        setActiveRoomId(r.id);
                        setMobileRoomsOpen(false);
                      }}
                      className={`w-full text-left px-2.5 py-2 rounded text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                        r.id === activeRoomId
                          ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                          : 'text-slate-300 hover:bg-slate-900/70 border border-transparent'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Hash size={13} className="shrink-0 opacity-75" />
                        <span className="truncate">{r.name}</span>
                      </span>
                      {r.is_archived && (
                        <Archive size={11} className="shrink-0 text-amber-400" />
                      )}
                    </button>
                  ))}
              </div>
            </div>

            <div>
              <div className="px-2 pb-1 text-[10px] font-mono uppercase tracking-wider text-slate-500">
                Forum Rooms
              </div>
              <div className="space-y-0.5">
                {rooms
                  .filter((r) => r.kind === 'forum')
                  .map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => {
                        setActiveRoomId(r.id);
                        setMobileRoomsOpen(false);
                      }}
                      className={`w-full text-left px-2.5 py-2 rounded text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                        r.id === activeRoomId
                          ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                          : 'text-slate-300 hover:bg-slate-900/70 border border-transparent'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <MessageSquare size={13} className="shrink-0 opacity-75" />
                        <span className="truncate">{r.name}</span>
                      </span>
                      {r.is_archived && (
                        <Archive size={11} className="shrink-0 text-amber-400" />
                      )}
                    </button>
                  ))}
              </div>
            </div>

            {blockedHandles.length > 0 && (
              <div className="px-2 pt-2 border-t border-slate-800/80">
                <div className="text-[10px] font-mono text-slate-500 mb-1">
                  Blocked ({blockedHandles.length})
                </div>
                <div className="flex flex-wrap gap-1">
                  {blockedHandles.map((h) => (
                    <button
                      key={h}
                      type="button"
                      onClick={() => toggleBlockHandle(h)}
                      className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-400 hover:text-white cursor-pointer"
                      title="Click to unblock"
                    >
                      @{h} ×
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </aside>

        {/* Middle: Messages / Forum + Composer */}
        <main className="flex-1 flex flex-col min-w-0 bg-[#06090e]">
          {activeRoom ? (
            <>
              {/* Room Header */}
              <div className="px-4 py-2.5 border-b border-white/[0.08] bg-[#070b14] flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm truncate">{activeRoom.name}</span>
                    <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-400">
                      {activeRoom.kind}
                    </span>
                    {activeRoom.is_archived && (
                      <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300">
                        ARCHIVED
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400 truncate">{activeRoom.description}</p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono border ${
                      socketStatus === 'live'
                        ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                        : socketStatus === 'paused_hidden'
                        ? 'border-slate-700 bg-slate-900 text-slate-400'
                        : 'border-amber-500/35 bg-amber-500/10 text-amber-300'
                    }`}
                  >
                    {socketStatus === 'live' ? <Wifi size={10} /> : <WifiOff size={10} />}
                    <span>
                      {socketStatus === 'live'
                        ? 'LIVE'
                        : socketStatus === 'connecting'
                        ? 'CONNECTING'
                        : socketStatus === 'paused_hidden'
                        ? 'PAUSED'
                        : 'REALTIME OFFLINE'}
                    </span>
                  </span>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() =>
                        runAdminOp({
                          op: activeRoom.is_archived ? 'unarchive_room' : 'archive_room',
                          roomId: activeRoom.id,
                        })
                      }
                      className="px-2 py-1 rounded border border-slate-800 hover:border-slate-600 text-[10px] font-mono text-slate-300 cursor-pointer"
                    >
                      {activeRoom.is_archived ? 'Unarchive' : 'Archive'}
                    </button>
                  )}
                </div>
              </div>

              {/* Feed Area */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {loadingFeed && (
                  <div className="text-xs font-mono text-slate-400 flex items-center gap-2">
                    <Loader2 size={14} className="animate-spin" />
                    <span>Loading {activeRoom.kind} history...</span>
                  </div>
                )}

                {hasOlder && (
                  <div className="text-center">
                    <button
                      type="button"
                      onClick={handleLoadOlder}
                      className="px-3 py-1 rounded border border-slate-800 hover:border-slate-600 text-[11px] font-mono text-slate-300 cursor-pointer"
                    >
                      Load older 50
                    </button>
                  </div>
                )}

                {/* Forum Thread Index */}
                {activeRoom.kind === 'forum' && !activeThreadId && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono text-slate-400">
                        {visibleThreads.length} threads
                      </span>
                      {!activeRoom.is_archived && (
                        <button
                          type="button"
                          onClick={() => setShowNewThread((v) => !v)}
                          className="px-3 py-1.5 rounded bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold cursor-pointer"
                        >
                          {showNewThread ? 'Cancel' : 'New Thread'}
                        </button>
                      )}
                    </div>

                    {showNewThread && (
                      <form
                        onSubmit={handleCreateThread}
                        className="p-3 rounded-lg border border-sky-500/30 bg-[#0B101B] space-y-2"
                      >
                        <input
                          type="text"
                          required
                          minLength={3}
                          maxLength={140}
                          value={newThreadTitle}
                          onChange={(e) => setNewThreadTitle(e.target.value)}
                          placeholder="Thread title (3–140 chars)..."
                          className="w-full px-3 py-1.5 rounded border border-slate-700 bg-slate-900 text-xs text-white outline-none focus:border-sky-400"
                        />
                        <textarea
                          required
                          maxLength={1000}
                          rows={3}
                          value={newThreadBody}
                          onChange={(e) => setNewThreadBody(e.target.value)}
                          placeholder="Thread briefing (plain text, max 1000 chars)..."
                          className="w-full px-3 py-1.5 rounded border border-slate-700 bg-slate-900 text-xs text-white outline-none focus:border-sky-400"
                        />
                        <div className="flex justify-end">
                          <button
                            type="submit"
                            disabled={sending}
                            className="px-3 py-1.5 rounded bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold cursor-pointer"
                          >
                            Post Thread
                          </button>
                        </div>
                      </form>
                    )}

                    {visibleThreads.map((th) => (
                      <div
                        key={th.id}
                        className="p-3 rounded-lg border border-slate-800 bg-[#0B101B] hover:border-slate-700 space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setActiveThreadId(th.id)}
                            className="text-left font-semibold text-sm text-sky-300 hover:underline cursor-pointer break-words"
                          >
                            {th.title}
                          </button>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleReport('thread', th.id)}
                              title="Report thread"
                              className="p-1 text-slate-500 hover:text-amber-400 cursor-pointer"
                            >
                              <Flag size={12} />
                            </button>
                            {th.author_id !== user.id && (
                              <button
                                type="button"
                                onClick={() => toggleBlockHandle(th.author_handle)}
                                title={`Hide @${th.author_handle} locally`}
                                className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                              >
                                <UserX size={12} />
                              </button>
                            )}
                            {isAdmin && th.author_id !== user.id && (
                              <button
                                type="button"
                                onClick={() => {
                                  setBanModalReason('Violation of Theatre rules');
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
                                title={`Ban @${th.author_handle} across all Theatres`}
                                className="p-1 text-rose-400/80 hover:text-rose-300 cursor-pointer"
                              >
                                <Ban size={12} />
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="text-[11px] font-mono text-slate-500">
                          @{th.author_handle} • {new Date(th.created_at).toLocaleString()}
                        </div>
                        {th.status === 'visible' ? (
                          <p className="text-xs text-slate-300 whitespace-pre-wrap break-words">
                            {th.body}
                          </p>
                        ) : (
                          <p className="text-xs italic text-slate-500">[{th.status}]</p>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Forum Thread Header when inside a thread */}
                {activeRoom.kind === 'forum' && activeThread && (
                  <div className="space-y-3">
                    <button
                      type="button"
                      onClick={() => setActiveThreadId(null)}
                      className="text-xs font-mono text-sky-400 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <ArrowLeft size={12} />
                      <span>All Threads</span>
                    </button>
                    <div className="p-3.5 rounded-lg border border-sky-500/30 bg-[#0B101B] space-y-1.5">
                      <h2 className="text-sm font-bold text-white break-words">{activeThread.title}</h2>
                      <div className="text-[11px] font-mono text-slate-500">
                        @{activeThread.author_handle} • {new Date(activeThread.created_at).toLocaleString()}
                      </div>
                      <p className="text-xs text-slate-200 whitespace-pre-wrap break-words">
                        {activeThread.status === 'visible' ? activeThread.body : `[${activeThread.status}]`}
                      </p>
                    </div>
                  </div>
                )}

                {/* Messages List (Chat or Forum Replies) */}
                {(activeRoom.kind === 'chat' || activeThreadId) &&
                  visibleMessages.map((m) => (
                    <div
                      key={m.id}
                      className="p-2.5 rounded-md border border-slate-800/80 bg-[#0B101B]/80 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-[11px] font-mono">
                          <span className="font-bold text-sky-400">@{m.author_handle}</span>
                          <span className="text-slate-500">
                            {new Date(m.created_at).toLocaleTimeString()}
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          {m.status === 'visible' && (
                            <button
                              type="button"
                              disabled={reportedIds.includes(m.id)}
                              onClick={() => handleReport('message', m.id)}
                              title={reportedIds.includes(m.id) ? 'Reported' : 'Report message'}
                              className={`p-1 cursor-pointer ${
                                reportedIds.includes(m.id)
                                  ? 'text-amber-400 cursor-default'
                                  : 'text-slate-500 hover:text-amber-400'
                              }`}
                            >
                              <Flag size={12} />
                            </button>
                          )}
                          {m.author_id !== user.id && (
                            <button
                              type="button"
                              onClick={() => toggleBlockHandle(m.author_handle)}
                              title={`Hide @${m.author_handle} locally`}
                              className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                            >
                              <UserX size={12} />
                            </button>
                          )}
                          {isAdmin && m.author_id !== user.id && !m.pending && (
                            <button
                              type="button"
                              onClick={() => {
                                setBanModalReason('Violation of Theatre rules');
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
                              title={`Ban @${m.author_handle} across all Theatres`}
                              className="p-1 text-rose-400/80 hover:text-rose-300 cursor-pointer"
                            >
                              <Ban size={12} />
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
                              className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      </div>
                      {m.status === 'visible' ? (
                        <p className={`text-xs whitespace-pre-wrap break-words leading-relaxed ${m.pending ? 'text-slate-400' : 'text-slate-200'}`}>
                          {m.body}
                          {m.pending && (
                            <span className="ml-2 text-[10px] font-mono text-sky-400/80">
                              sending...
                            </span>
                          )}
                        </p>
                      ) : (
                        <div className="space-y-1">
                          <p className="text-xs italic text-slate-500">
                            [{m.status === 'deleted' ? 'Deleted by author' : 'Removed by moderation'}]
                          </p>
                          {isAdmin && (modDeletedMap[m.id] || m.original_text) && (
                            <p className="text-xs text-amber-200/80 bg-amber-500/10 border border-amber-500/25 rounded px-2 py-1 whitespace-pre-wrap break-words">
                              <span className="text-[9.5px] font-mono uppercase text-amber-400 mr-1.5">
                                [MOD LOG]
                              </span>
                              {modDeletedMap[m.id] || m.original_text}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                <div ref={messagesEndRef} />
              </div>

              {/* Status / Notice Banner */}
              {actionNotice && (
                <div className="mx-4 mb-2 px-3 py-2 rounded border border-emerald-500/35 bg-emerald-500/10 text-emerald-300 text-xs flex items-center justify-between">
                  <span>{actionNotice}</span>
                  <button onClick={() => setActionNotice(null)} className="cursor-pointer">
                    <X size={13} />
                  </button>
                </div>
              )}

              {/* Error Banner */}
              {actionError && (
                <div className="mx-4 mb-2 px-3 py-2 rounded border border-rose-500/35 bg-rose-500/10 text-rose-300 text-xs flex items-center justify-between">
                  <span>{actionError}</span>
                  <button onClick={() => setActionError(null)} className="cursor-pointer">
                    <X size={13} />
                  </button>
                </div>
              )}

              {/* Bottom Composer */}
              {(activeRoom.kind === 'chat' || activeThreadId) && (
                <form
                  onSubmit={handleSendMessage}
                  className="p-3 border-t border-white/[0.08] bg-[#070b14] shrink-0"
                >
                  {activeRoom.is_archived ? (
                    <div className="text-xs font-mono text-amber-400 text-center py-1">
                      This room is archived and read-only.
                    </div>
                  ) : isMuted ? (
                    <div className="text-xs font-mono text-rose-400 text-center py-1">
                      Your account is currently muted.
                    </div>
                  ) : (
                    <div className="flex items-end gap-2">
                      <div className="flex-1 min-w-0">
                        <textarea
                          rows={2}
                          maxLength={1000}
                          value={composerText}
                          onChange={(e) => setComposerText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) {
                              e.preventDefault();
                              handleSendMessage(e);
                            }
                          }}
                          placeholder={`Message #${activeRoom.slug} (plain text, max 1000 chars)...`}
                          className="w-full px-3 py-2 rounded border border-slate-700 bg-slate-900 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-sky-400 resize-none"
                        />
                        <div className="text-[10px] font-mono text-slate-500 text-right mt-0.5">
                          {composerText.length}/1000
                        </div>
                      </div>
                      <button
                        type="submit"
                        disabled={sending || !composerText.trim()}
                        className="px-3.5 py-2.5 rounded bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        {sending ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                        <span>Send</span>
                      </button>
                    </div>
                  )}
                </form>
              )}
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-xs font-mono text-slate-500">
              Select a room to begin.
            </div>
          )}
        </main>
      </div>

      {/* Create Room Modal */}
      {showNewRoom && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateRoom}
            className="max-w-md w-full p-5 rounded-lg border border-sky-500/30 bg-[#0B101B] space-y-3"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold">Create Room</h2>
              <button type="button" onClick={() => setShowNewRoom(false)} className="cursor-pointer">
                <X size={15} />
              </button>
            </div>
            <p className="text-[11px] text-slate-400">
              Max 2 rooms/day for accounts over 24 hours old. Name & description are moderated.
            </p>
            <input
              type="text"
              required
              minLength={2}
              maxLength={60}
              value={newRoomName}
              onChange={(e) => setNewRoomName(e.target.value)}
              placeholder="Room name"
              className="w-full px-3 py-1.5 rounded border border-slate-700 bg-slate-900 text-xs text-white"
            />
            <input
              type="text"
              maxLength={280}
              value={newRoomDesc}
              onChange={(e) => setNewRoomDesc(e.target.value)}
              placeholder="Short description"
              className="w-full px-3 py-1.5 rounded border border-slate-700 bg-slate-900 text-xs text-white"
            />
            <select
              value={newRoomKind}
              onChange={(e) => setNewRoomKind(e.target.value as 'chat' | 'forum')}
              className="w-full px-3 py-1.5 rounded border border-slate-700 bg-slate-900 text-xs text-white"
            >
              <option value="chat">Live Chat Room</option>
              <option value="forum">Forum Room (Threads)</option>
            </select>
            <button
              type="submit"
              disabled={sending}
              className="w-full py-2 rounded bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold cursor-pointer"
            >
              Create Room
            </button>
          </form>
        </div>
      )}

      {/* Rules Modal */}
      {showRulesModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="max-w-lg w-full p-5 rounded-lg border border-sky-500/30 bg-[#0B101B] space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-sky-400">
                <CheckCircle2 size={16} />
                <span>Theatre Rules & Support</span>
              </div>
              <button type="button" onClick={() => setShowRulesModal(false)} className="cursor-pointer">
                <X size={15} />
              </button>
            </div>
            <TheatreRulesContent />
          </div>
        </div>
      )}

      {/* Report Reason Modal */}
      {reportTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitReport}
            className="max-w-sm w-full p-5 rounded-lg border border-amber-500/35 bg-[#0B101B] space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-amber-300">
                <Flag size={15} />
                <span>Report {reportTarget.type === 'thread' ? 'Thread' : 'Message'}</span>
              </div>
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="cursor-pointer text-slate-400 hover:text-white"
              >
                <X size={15} />
              </button>
            </div>
            <p className="text-[11px] text-slate-400">
              3 distinct member reports automatically hide an item pending administrator review.
            </p>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="w-full px-3 py-2 rounded border border-slate-700 bg-slate-900 text-xs text-white"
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
                className="px-3 py-1.5 rounded border border-slate-700 text-xs text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={reportBusy}
                className="px-3 py-1.5 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer"
              >
                {reportBusy ? 'Submitting...' : 'Submit Report'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Admin Review Panel Modal */}
      {showAdminModal && isAdmin && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="max-w-2xl w-full max-h-[85vh] overflow-y-auto p-5 rounded-lg border border-amber-500/35 bg-[#0B101B] space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-amber-300 font-mono">
                ADMIN MODERATION QUEUE
              </h2>
              <button type="button" onClick={() => setShowAdminModal(false)} className="cursor-pointer">
                <X size={16} />
              </button>
            </div>

            {adminBusy && <div className="text-xs font-mono text-slate-400">Loading...</div>}

            {adminQueueData && (
              <div className="space-y-4 text-xs">
                <div>
                  <div className="font-mono font-bold text-slate-300 mb-1.5">
                    Pending Review / Removed Messages ({adminQueueData.pendingMessages?.length || 0})
                  </div>
                  <div className="space-y-2">
                    {(adminQueueData.pendingMessages || []).map((pm: TheatreMessage) => (
                      <div key={pm.id} className="p-2.5 rounded border border-slate-800 bg-slate-900/70 space-y-1.5">
                        <div className="flex items-center justify-between font-mono text-[11px]">
                          <span>@{pm.author_handle} • {pm.status} • reports: {pm.report_count}</span>
                          <div className="flex gap-1.5">
                            <button
                              onClick={() => runAdminOp({ op: 'remove', targetType: 'message', targetId: pm.id })}
                              className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 cursor-pointer"
                            >
                              Remove
                            </button>
                            <button
                              onClick={() => runAdminOp({ op: 'restore', targetType: 'message', targetId: pm.id })}
                              className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 flex items-center gap-1 cursor-pointer"
                            >
                              <RotateCcw size={10} />
                              Restore
                            </button>
                            <button
                              onClick={() => runAdminOp({ op: 'mute', targetUserId: pm.author_id, hours: 24, roomId: pm.room_id })}
                              className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 cursor-pointer"
                            >
                              Mute 24h
                            </button>
                            <button
                              onClick={() => runAdminOp({ op: 'ban', targetUserId: pm.author_id, roomId: pm.room_id })}
                              className="px-2 py-0.5 rounded bg-rose-600/30 text-rose-200 flex items-center gap-1 cursor-pointer"
                            >
                              <Ban size={10} />
                              Ban
                            </button>
                          </div>
                        </div>
                        <p className="text-slate-300 whitespace-pre-wrap break-words">
                          {pm.body || pm.original_text || '[no preserved text]'}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="font-mono font-bold text-slate-300 mb-1.5">
                    Recent Moderation Log ({adminQueueData.modLogs?.length || 0})
                  </div>
                  <div className="space-y-1 max-h-48 overflow-y-auto">
                    {(adminQueueData.modLogs || []).map((log: any) => (
                      <div key={log.id} className="p-2 rounded border border-slate-800/70 bg-slate-950/60 font-mono text-[10.5px] text-slate-400">
                        [{log.action}] {log.target_type} • {log.reason || 'n/a'}{' '}
                        {log.original_text ? `• "${String(log.original_text).slice(0, 80)}"` : ''}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Global Ban Modal (All Theatres & Sessions) */}
      {banTarget && isAdmin && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmGlobalBan}
            className="max-w-md w-full p-5 rounded-lg border border-rose-500/40 bg-[#0B101B] space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-rose-300">
                <Ban size={15} />
                <span>Ban @{banTarget.handle} (All Theatres)</span>
              </div>
              <button
                type="button"
                onClick={() => setBanTarget(null)}
                className="cursor-pointer text-slate-400 hover:text-white"
              >
                <X size={15} />
              </button>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Blocks this user across all Theatre rooms and sessions, archives their offending message in the backend moderation log for support appeals, and emails their inbox if configured.
            </p>
            <div>
              <label className="block text-[10.5px] font-mono uppercase text-slate-400 mb-1">
                Reason
              </label>
              <input
                type="text"
                required
                maxLength={240}
                value={banModalReason}
                onChange={(e) => setBanModalReason(e.target.value)}
                className="w-full px-3 py-1.5 rounded border border-slate-700 bg-slate-900 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[10.5px] font-mono uppercase text-slate-400 mb-1">
                Duration
              </label>
              <select
                value={banDurationHours === null ? 'perm' : String(banDurationHours)}
                onChange={(e) =>
                  setBanDurationHours(e.target.value === 'perm' ? null : Number(e.target.value))
                }
                className="w-full px-3 py-1.5 rounded border border-slate-700 bg-slate-900 text-xs text-white"
              >
                <option value="perm">Permanent (All Sessions)</option>
                <option value="24">24 Hours</option>
                <option value="168">7 Days</option>
              </select>
            </div>
            {banTarget.offendingId && (
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={banRemoveOffending}
                  onChange={(e) => setBanRemoveOffending(e.target.checked)}
                />
                <span>Also remove this offending {banTarget.offendingType || 'item'}</span>
              </label>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setBanTarget(null)}
                className="px-3 py-1.5 rounded border border-slate-700 text-xs text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={banBusy}
                className="px-3 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
              >
                {banBusy ? 'Banning...' : 'Confirm Global Ban'}
              </button>
            </div>
          </form>
        </div>
      )}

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
