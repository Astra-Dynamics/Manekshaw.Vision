import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Check,
  Circle as CircleIcon,
  Hexagon,
  Info,
  Loader2,
  Locate,
  Mail,
  MessageSquare,
  MoreVertical,
  Pencil,
  Pentagon,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { describeShape, ZONE_LIMITS, type ZoneShape } from '../../lib/geofence';
import type { DrawMode } from '../../lib/zoneDrawing';
import {
  callChannelsApi,
  EVENT_KIND_LABEL,
  MAGNITUDE_CHOICES,
  type ChannelInfo,
  type EventKind,
  type SavedZone,
} from '../../services/zones';
import type { ZoneAlertsApi } from './useZoneAlerts';

interface Props {
  open: boolean;
  onClose: () => void;
  signedIn: boolean;
  onSignIn: () => void;
  api: ZoneAlertsApi;
  drawMode: DrawMode | null;
  onStartDraw: (mode: DrawMode) => void;
  onCancelDraw: () => void;
  draftShape: ZoneShape | null;
  onDiscardDraft: () => void;
  onFlyTo: (shape: ZoneShape) => void;
}

const ALL_KINDS: EventKind[] = ['earthquake', 'acled', 'gps_jamming'];
const CHANNEL_META = {
  telegram: { title: 'Telegram', icon: Send },
  discord: { title: 'Discord', icon: MessageSquare },
  email: { title: 'Email', icon: Mail },
} as const;

function kindSummary(z: SavedZone): string {
  return z.event_types
    .map((k) =>
      k === 'earthquake'
        ? `Quakes ≥ M${z.min_magnitude.toFixed(1)}`
        : k === 'acled'
        ? 'ACLED'
        : 'GPS interference'
    )
    .join(' · ');
}

const btn =
  'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed border-[var(--hud-border)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer';
const btnAmber =
  'inline-flex items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed border-amber-500/55 bg-amber-500/12 text-amber-400 hover:bg-amber-500/20 cursor-pointer';

export const ZonesPanel: React.FC<Props> = ({
  open,
  onClose,
  signedIn,
  onSignIn,
  api,
  drawMode,
  onStartDraw,
  onCancelDraw,
  draftShape,
  onDiscardDraft,
  onFlyTo,
}) => {
  const { zones, channels } = api;
  const [name, setName] = useState('');
  const [kinds, setKinds] = useState<EventKind[]>(ALL_KINDS);
  const [minMag, setMinMag] = useState(4.5);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [discordUrl, setDiscordUrl] = useState('');
  const [discordExpanded, setDiscordExpanded] = useState(false);
  const [openMenuKind, setOpenMenuKind] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [editingZoneId, setEditingZoneId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [showSourceInfo, setShowSourceInfo] = useState(false);
  const [telegramLink, setTelegramLink] = useState<string | null>(null);

  const pollRef = useRef<number | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const reloadChannelsRef = useRef(api.reloadChannels);
  reloadChannelsRef.current = api.reloadChannels;

  useEffect(() => {
    if (draftShape) {
      setName(`Zone ${zones.length + 1}`);
      setKinds(ALL_KINDS);
      setMinMag(4.5);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftShape]);

  useEffect(() => {
    if (editingZoneId && renameInputRef.current) {
      renameInputRef.current.focus();
      renameInputRef.current.select();
    }
  }, [editingZoneId]);

  const byKind = useMemo(() => new Map<string, ChannelInfo>(channels.map((c) => [c.kind, c])), [channels]);
  const hasWorkingChannel = channels.some((c) => c.verified && c.enabled);

  // While waiting for the user to press Start in Telegram, check every 3 seconds for up to 15 minutes.
  const tg = byKind.get('telegram');
  const waitingForTelegram = Boolean(telegramLink && tg && !tg.verified);
  useEffect(() => {
    if (!waitingForTelegram || !open) return;
    const started = Date.now();
    pollRef.current = window.setInterval(() => {
      if (Date.now() - started > 15 * 60000) {
        window.clearInterval(pollRef.current!);
        setTelegramLink(null);
        return;
      }
      void reloadChannelsRef.current();
    }, 3000);
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, [waitingForTelegram, open]);

  useEffect(() => {
    if (tg?.verified && telegramLink) setTelegramLink(null);
  }, [tg?.verified, telegramLink]);

  if (!open) return null;

  const run = async (key: string, fn: () => Promise<void>, okText?: string) => {
    setBusy(key);
    setNotice(null);
    try {
      await fn();
      if (okText) setNotice({ tone: 'ok', text: okText });
    } catch (e) {
      setNotice({ tone: 'error', text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const saveZone = () =>
    run(
      'save',
      async () => {
        if (!draftShape) return;
        await api.addZone({ name, shape: draftShape, event_types: kinds, min_magnitude: minMag });
        onDiscardDraft();
      },
      'Zone saved. You will be alerted about new events inside it.'
    );

  const commitRename = (zone: SavedZone) => {
    const trimmed = editingName.trim();
    if (!trimmed || trimmed === zone.name) {
      setEditingZoneId(null);
      return;
    }
    void run(`ren-${zone.id}`, async () => {
      await api.renameZone(zone.id, trimmed);
      setEditingZoneId(null);
    });
  };

  const toggleKind = (k: EventKind) =>
    setKinds((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]));

  const connectEmail = () =>
    run(
      'email',
      async () => {
        await callChannelsApi({ action: 'connect_email' });
        await api.reloadChannels();
      },
      'Email connected.'
    );

  const connectDiscord = () =>
    run(
      'discord',
      async () => {
        await callChannelsApi({ action: 'connect_discord', webhookUrl: discordUrl });
        setDiscordUrl('');
        setDiscordExpanded(false);
        await api.reloadChannels();
      },
      'Discord connected. Check your channel for the test message.'
    );

  const startTelegram = () =>
    run('telegram', async () => {
      const r = await callChannelsApi<{ deepLink: string }>({ action: 'start_telegram' });
      setTelegramLink(r.deepLink);
      window.open(r.deepLink, '_blank', 'noopener,noreferrer');
      await api.reloadChannels();
    });

  const testChannel = (c: ChannelInfo) =>
    run(
      `test-${c.id}`,
      async () => {
        setOpenMenuKind(null);
        await callChannelsApi({ action: 'test', channelId: c.id });
        await api.reloadChannels();
      },
      'Test message sent.'
    );

  const disconnect = (c: ChannelInfo) =>
    run(
      `rm-${c.id}`,
      async () => {
        setOpenMenuKind(null);
        await api.removeChannel(c.id);
        setTelegramLink(null);
      },
      'Disconnected.'
    );

  const renderChannel = (kind: keyof typeof CHANNEL_META) => {
    const meta = CHANNEL_META[kind];
    const Icon = meta.icon;
    const c = byKind.get(kind);
    const connected = Boolean(c?.verified);
    const menuOpen = openMenuKind === kind;

    return (
      <div
        key={kind}
        className="relative rounded-lg border border-[var(--hud-border)] bg-[var(--bg-surface-subtle)]/40 px-3 py-2.5 transition-colors hover:border-white/[0.14]"
      >
        <div className="flex items-center gap-2.5">
          <Icon size={14} className="text-[var(--text-secondary)] shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                {meta.title}
              </span>
              {connected && c!.label && (
                <span className="text-[11px] text-[var(--text-muted)] truncate">
                  {c!.label}
                </span>
              )}
            </div>
            {connected && c!.last_error && (
              <p className="mt-0.5 text-[10.5px] text-amber-400 truncate">{c!.last_error}</p>
            )}
          </div>

          {connected ? (
            <div className="flex items-center gap-1.5 shrink-0">
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                  c!.enabled
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'bg-slate-500/20 text-[var(--text-muted)]'
                }`}
              >
                {c!.enabled ? (c!.last_status === 'error' ? 'Retrying' : 'Active') : c!.last_status === 'disabled' ? 'Off' : 'Paused'}
              </span>
              <button
                type="button"
                onClick={() => setOpenMenuKind(menuOpen ? null : kind)}
                className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                aria-label={`${meta.title} actions`}
              >
                <MoreVertical size={14} />
              </button>
            </div>
          ) : kind === 'discord' ? (
            <button
              type="button"
              className={btn}
              onClick={() => setDiscordExpanded((v) => !v)}
            >
              {discordExpanded ? 'Close' : 'Connect'}
            </button>
          ) : kind === 'email' ? (
            <button
              type="button"
              className={btn}
              disabled={busy === 'email'}
              onClick={connectEmail}
            >
              {busy === 'email' && <Loader2 size={11} className="animate-spin" />}
              Connect
            </button>
          ) : waitingForTelegram ? (
            <span className="inline-flex items-center gap-1 text-[10.5px] text-amber-400 shrink-0">
              <Loader2 size={11} className="animate-spin" />
              Waiting…
            </span>
          ) : (
            <button
              type="button"
              className={btn}
              disabled={busy === 'telegram'}
              onClick={startTelegram}
            >
              {busy === 'telegram' && <Loader2 size={11} className="animate-spin" />}
              Connect
            </button>
          )}
        </div>

        {/* Connected kebab menu */}
        {connected && menuOpen && (
          <div className="mt-2 pt-2 border-t border-[var(--hud-border)] flex flex-wrap gap-1.5">
            <button
              type="button"
              className={btn}
              disabled={busy === `test-${c!.id}`}
              onClick={() => testChannel(c!)}
            >
              {busy === `test-${c!.id}` ? <Loader2 size={11} className="animate-spin" /> : <Bell size={11} />}
              Send test
            </button>
            <button
              type="button"
              className={btn}
              onClick={() => {
                setOpenMenuKind(null);
                void run(`en-${c!.id}`, () => api.toggleChannel(c!.id, !c!.enabled));
              }}
            >
              {c!.enabled ? 'Pause' : 'Resume'}
            </button>
            <button
              type="button"
              className={`${btn} hover:!border-red-500/40 hover:!text-red-400`}
              disabled={busy === `rm-${c!.id}`}
              onClick={() => disconnect(c!)}
            >
              Disconnect
            </button>
          </div>
        )}

        {/* Telegram waiting disclosure */}
        {!connected && kind === 'telegram' && waitingForTelegram && (
          <div className="mt-2 pt-2 border-t border-[var(--hud-border)] flex items-center justify-between gap-2">
            <span className="text-[11px] text-[var(--text-secondary)]">
              Press <b>Start</b> in Telegram.
            </span>
            <div className="flex gap-1.5 shrink-0">
              <a className={btn} href={telegramLink!} target="_blank" rel="noopener noreferrer">
                Open again
              </a>
              <button type="button" className={btn} onClick={() => c && disconnect(c)}>
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Discord progressive disclosure */}
        {!connected && kind === 'discord' && discordExpanded && (
          <div className="mt-2.5 pt-2.5 border-t border-[var(--hud-border)] space-y-2">
            <label className="block text-[11px] text-[var(--text-muted)]" htmlFor="discord-url">
              Webhook URL (Server settings → Integrations → Webhooks)
            </label>
            <input
              id="discord-url"
              type="url"
              value={discordUrl}
              onChange={(e) => setDiscordUrl(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              placeholder="https://discord.com/api/webhooks/…"
              className="w-full rounded-md border border-[var(--hud-border)] bg-transparent px-2.5 py-1.5 text-[11px] font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-amber-400/70"
            />
            <button
              type="button"
              className={btnAmber}
              disabled={!discordUrl.trim() || busy === 'discord'}
              onClick={connectDiscord}
            >
              {busy === 'discord' && <Loader2 size={11} className="animate-spin" />}
              Save webhook
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <aside
      className="fixed left-[44px] top-[84px] bottom-4 z-40 w-[332px] max-w-[calc(100vw-56px)] flex flex-col overflow-hidden rounded-lg border border-[var(--hud-border)] bg-[var(--bg-surface-elevated)] shadow-2xl"
      aria-label="Alert Zones"
    >
      {/* Header */}
      <header className="shrink-0 flex items-center gap-2 border-b border-[var(--hud-border)] bg-[var(--bg-surface-elevated)] px-3.5 py-3">
        <Hexagon size={15} className="text-amber-400 shrink-0" />
        <h2 className="text-xs font-mono font-semibold tracking-wider text-[var(--text-primary)]">
          ALERT ZONES
        </h2>
        {signedIn && (
          <span className="text-[11px] font-mono text-[var(--text-muted)]">
            {zones.length}/{ZONE_LIMITS.maxZonesPerUser}
          </span>
        )}
        <button
          type="button"
          onClick={onClose}
          className="ml-auto rounded-md p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
          aria-label="Close"
        >
          <X size={14} />
        </button>
      </header>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-3.5 py-4 space-y-6">
        <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
          Draw an area on the map to get alerted on earthquakes, conflicts, or GPS interference.
        </p>

        {!signedIn ? (
          <div className="rounded-lg border border-[var(--hud-border)] p-4 text-center space-y-3">
            <p className="text-xs text-[var(--text-primary)]">
              Sign in to create zones and choose where alerts go.
            </p>
            <button type="button" className={btnAmber} onClick={onSignIn}>
              Sign in or sign up
            </button>
          </div>
        ) : (
          <>
            {notice && (
              <p
                role={notice.tone === 'error' ? 'alert' : 'status'}
                className={`rounded-md border px-2.5 py-2 text-[11px] ${
                  notice.tone === 'error'
                    ? 'border-red-500/40 bg-red-500/10 text-red-400'
                    : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                }`}
              >
                {notice.text}
              </p>
            )}
            {api.error && (
              <p role="alert" className="text-[11px] text-red-400">
                {api.error}
              </p>
            )}

            {/* 1. Draw Tools */}
            {!draftShape && (
              <section aria-label="Draw a zone" className="space-y-2 py-0.5">
                <div className="flex gap-2.5">
                  <button
                    type="button"
                    className={`${btnAmber} flex-1 justify-center`}
                    disabled={zones.length >= ZONE_LIMITS.maxZonesPerUser || drawMode === 'circle'}
                    onClick={() => onStartDraw('circle')}
                  >
                    <CircleIcon size={13} />
                    Draw circle
                  </button>
                  <button
                    type="button"
                    className={`${btnAmber} flex-1 justify-center`}
                    disabled={zones.length >= ZONE_LIMITS.maxZonesPerUser || drawMode === 'polygon'}
                    onClick={() => onStartDraw('polygon')}
                  >
                    <Pentagon size={13} />
                    Draw outline
                  </button>
                </div>
                {drawMode && (
                  <button type="button" className={btn} onClick={onCancelDraw}>
                    Cancel drawing
                  </button>
                )}
                {zones.length >= ZONE_LIMITS.maxZonesPerUser && (
                  <p className="text-[11px] text-amber-400">
                    Limit of {ZONE_LIMITS.maxZonesPerUser} zones reached. Delete one to add another.
                  </p>
                )}
              </section>
            )}

            {/* 2. Draft Zone Form */}
            {draftShape && (
              <section
                aria-label="New zone"
                className="space-y-3 rounded-lg border border-amber-400/40 bg-amber-500/[0.04] p-3"
              >
                <p className="text-[11px] font-mono text-amber-400">{describeShape(draftShape)}</p>
                <div>
                  <label htmlFor="zone-name" className="block text-[11px] text-[var(--text-muted)] mb-1">
                    Name
                  </label>
                  <input
                    id="zone-name"
                    value={name}
                    maxLength={60}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full rounded-md border border-[var(--hud-border)] bg-transparent px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none focus:border-amber-400/70"
                  />
                </div>
                <fieldset className="space-y-1.5">
                  <legend className="text-[11px] text-[var(--text-muted)] mb-1">Alert me about</legend>
                  {ALL_KINDS.map((k) => (
                    <label key={k} className="flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer">
                      <input type="checkbox" checked={kinds.includes(k)} onChange={() => toggleKind(k)} />
                      {EVENT_KIND_LABEL[k]}
                    </label>
                  ))}
                </fieldset>
                {kinds.includes('earthquake') && (
                  <div>
                    <label htmlFor="zone-mag" className="block text-[11px] text-[var(--text-muted)] mb-1">
                      Minimum magnitude
                    </label>
                    <select
                      id="zone-mag"
                      value={minMag}
                      onChange={(e) => setMinMag(Number(e.target.value))}
                      className="rounded-md border border-[var(--hud-border)] bg-[var(--bg-surface-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                    >
                      {MAGNITUDE_CHOICES.map((m) => (
                        <option key={m} value={m}>
                          M{m.toFixed(1)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    className={btnAmber}
                    disabled={busy === 'save' || !name.trim() || !kinds.length}
                    onClick={saveZone}
                  >
                    {busy === 'save' ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                    Save zone
                  </button>
                  <button type="button" className={btn} onClick={onDiscardDraft}>
                    Discard
                  </button>
                </div>
              </section>
            )}

            {/* 3. Your Zones */}
            <section aria-label="Your zones" className="space-y-2.5">
              <h3 className="text-[11px] font-semibold tracking-wider text-[var(--text-muted)]">
                YOUR ZONES
              </h3>

              {api.loading && <p className="text-xs text-[var(--text-muted)]">Loading…</p>}

              {!api.loading && zones.length === 0 && (
                <div className="rounded-lg border border-dashed border-[var(--hud-border)] px-3 py-3.5 text-center text-[11px] text-[var(--text-muted)]">
                  No zones yet — pick a draw tool above to start.
                </div>
              )}

              <div className="space-y-2">
                {zones.map((z) => {
                  const isEditing = editingZoneId === z.id;
                  return (
                    <div
                      key={z.id}
                      className="rounded-lg border border-[var(--hud-border)] bg-[var(--bg-surface-subtle)]/40 p-2.5"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={`h-2 w-2 rounded-full shrink-0 ${
                            z.enabled ? 'bg-amber-400' : 'bg-slate-500'
                          }`}
                        />
                        {isEditing ? (
                          <div className="flex items-center gap-1 flex-1 min-w-0">
                            <input
                              ref={renameInputRef}
                              type="text"
                              value={editingName}
                              maxLength={60}
                              onChange={(e) => setEditingName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') commitRename(z);
                                if (e.key === 'Escape') setEditingZoneId(null);
                              }}
                              aria-label={`Rename ${z.name}`}
                              className="flex-1 min-w-0 rounded border border-amber-400/70 bg-transparent px-1.5 py-0.5 text-xs text-[var(--text-primary)] outline-none"
                            />
                            <button
                              type="button"
                              disabled={busy === `ren-${z.id}` || !editingName.trim()}
                              onClick={() => commitRename(z)}
                              className="p-0.5 rounded text-emerald-400 hover:bg-emerald-500/15 cursor-pointer"
                              aria-label="Save name"
                            >
                              <Check size={12} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingZoneId(null)}
                              className="p-0.5 rounded text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                              aria-label="Cancel rename"
                            >
                              <X size={12} />
                            </button>
                          </div>
                        ) : (
                          <>
                            <span
                              className="min-w-0 flex-1 truncate text-xs font-semibold text-[var(--text-primary)]"
                              title={z.name}
                            >
                              {z.name}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingZoneId(z.id);
                                setEditingName(z.name);
                              }}
                              title={`Rename ${z.name}`}
                              aria-label={`Rename ${z.name}`}
                              className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer shrink-0"
                            >
                              <Pencil size={11} />
                            </button>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={z.enabled}
                              aria-label={`${z.enabled ? 'Pause' : 'Resume'} ${z.name}`}
                              onClick={() => run(`z-${z.id}`, () => api.toggleZone(z.id, !z.enabled))}
                              className={`relative h-4 w-7 rounded-full transition-colors cursor-pointer shrink-0 ${
                                z.enabled ? 'bg-amber-400' : 'bg-slate-600'
                              }`}
                            >
                              <span
                                className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all ${
                                  z.enabled ? 'left-3.5' : 'left-0.5'
                                }`}
                              />
                            </button>
                          </>
                        )}
                      </div>
                      <p className="mt-1.5 text-[10.5px] text-[var(--text-muted)]">
                        {describeShape(z.shape)} · {kindSummary(z)}
                      </p>
                      <div className="mt-2 flex gap-1.5">
                        <button type="button" className={btn} onClick={() => onFlyTo(z.shape)}>
                          <Locate size={11} />
                          Show
                        </button>
                        {confirmDelete === z.id ? (
                          <button
                            type="button"
                            className={`${btn} !border-red-500/50 !text-red-400`}
                            onClick={() =>
                              run(`d-${z.id}`, async () => {
                                await api.removeZone(z.id);
                                setConfirmDelete(null);
                              })
                            }
                          >
                            Confirm delete
                          </button>
                        ) : (
                          <button
                            type="button"
                            className={btn}
                            onClick={() => {
                              setConfirmDelete(z.id);
                              window.setTimeout(
                                () => setConfirmDelete((c) => (c === z.id ? null : c)),
                                4000
                              );
                            }}
                          >
                            <Trash2 size={11} />
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* 4. Where Alerts Go (Slim rows + progressive disclosure) */}
            <section aria-label="Notification channels" className="space-y-2.5">
              <h3 className="text-[11px] font-semibold tracking-wider text-[var(--text-muted)]">
                WHERE ALERTS GO
              </h3>
              {zones.length > 0 && !hasWorkingChannel && (
                <p
                  role="status"
                  className="rounded-md border border-amber-400/40 bg-amber-400/10 px-2.5 py-2 text-[11px] text-amber-400"
                >
                  Connect at least one channel below to receive alerts.
                </p>
              )}
              <div className="space-y-2">
                {(['telegram', 'discord', 'email'] as const).map(renderChannel)}
              </div>
            </section>
          </>
        )}
      </div>

      {/* Compact Footer with expandable source info */}
      <footer className="shrink-0 border-t border-[var(--hud-border)] px-3.5 py-2.5 bg-[var(--bg-surface-elevated)]">
        <div className="flex items-center justify-between gap-2 text-[10.5px] text-[var(--text-muted)]">
          <span>Updated ~10 min · Sources: USGS, ACLED, GPSJam</span>
          <button
            type="button"
            onClick={() => setShowSourceInfo((v) => !v)}
            className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer shrink-0"
            aria-label="Alert source schedule and details"
            title="View schedule details"
          >
            <Info size={12} />
          </button>
        </div>
        {showSourceInfo && (
          <p className="mt-2 pt-2 border-t border-[var(--hud-border)] text-[10.5px] leading-relaxed text-[var(--text-muted)]">
            Checked every ~10 minutes. Earthquakes: USGS. Conflict events: ACLED (publishes weekly). GPS interference: GPSJam (daily, newly flagged areas). Only new events appearing after you save a zone trigger alerts. Messages are batched with a daily limit per channel.
          </p>
        )}
      </footer>
    </aside>
  );
};
