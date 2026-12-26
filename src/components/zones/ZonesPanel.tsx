import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, Check, Circle as CircleIcon, Hexagon, Loader2, Locate, Mail, MessageSquare, Pencil, Pentagon, Send, Trash2, X } from 'lucide-react';
import { describeShape, ZONE_LIMITS, type ZoneShape } from '../../lib/geofence';
import type { DrawMode } from '../../lib/zoneDrawing';
import { callChannelsApi, EVENT_KIND_LABEL, MAGNITUDE_CHOICES, type ChannelInfo, type EventKind, type SavedZone } from '../../services/zones';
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
  email: { title: 'Email', icon: Mail, hint: 'Sent to your account email address.' },
  telegram: { title: 'Telegram', icon: Send, hint: 'A private chat with the alert bot.' },
  discord: { title: 'Discord', icon: MessageSquare, hint: 'Posts into a channel of your own server through a webhook.' },
} as const;

function kindSummary(z: SavedZone): string {
  return z.event_types
    .map((k) => (k === 'earthquake' ? `Quakes ≥ M${z.min_magnitude.toFixed(1)}` : k === 'acled' ? 'ACLED' : 'GPS interference'))
    .join(' · ');
}

const btn =
  'inline-flex items-center gap-1 rounded-[5px] border px-2 py-1 text-[10px] font-mono transition-colors disabled:opacity-50 disabled:cursor-not-allowed border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] hover:border-[var(--border-strong)] cursor-pointer';
const btnPrimary =
  'inline-flex items-center gap-1.5 rounded-[5px] border px-2.5 py-1.5 text-[10.5px] font-mono font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed border-[var(--accent)]/45 bg-[var(--accent-soft)] text-[var(--accent-text)] hover:bg-[var(--accent)]/20 cursor-pointer';

export const ZonesPanel: React.FC<Props> = ({ open, onClose, signedIn, onSignIn, api, drawMode, onStartDraw, onCancelDraw, draftShape, onDiscardDraft, onFlyTo }) => {
  const { zones, channels } = api;
  const [name, setName] = useState('');
  const [kinds, setKinds] = useState<EventKind[]>(ALL_KINDS);
  const [minMag, setMinMag] = useState(4.5);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [discordUrl, setDiscordUrl] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [editingZoneId, setEditingZoneId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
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
      if (Date.now() - started > 15 * 60000) { window.clearInterval(pollRef.current!); setTelegramLink(null); return; }
      void reloadChannelsRef.current();
    }, 3000);
    return () => { if (pollRef.current) window.clearInterval(pollRef.current); };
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
    run('save', async () => {
      if (!draftShape) return;
      await api.addZone({ name, shape: draftShape, event_types: kinds, min_magnitude: minMag });
      onDiscardDraft();
    }, 'Zone saved. You will be alerted about new events inside it.');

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

  const toggleKind = (k: EventKind) => setKinds((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]));

  const connectEmail = () => run('email', async () => { await callChannelsApi({ action: 'connect_email' }); await api.reloadChannels(); }, 'Email connected.');
  const connectDiscord = () => run('discord', async () => { await callChannelsApi({ action: 'connect_discord', webhookUrl: discordUrl }); setDiscordUrl(''); await api.reloadChannels(); }, 'Discord connected. Check your channel for the test message.');
  const startTelegram = () => run('telegram', async () => {
    const r = await callChannelsApi<{ deepLink: string }>({ action: 'start_telegram' });
    setTelegramLink(r.deepLink);
    window.open(r.deepLink, '_blank', 'noopener,noreferrer');
    await api.reloadChannels();
  });
  const testChannel = (c: ChannelInfo) => run(`test-${c.id}`, async () => { await callChannelsApi({ action: 'test', channelId: c.id }); await api.reloadChannels(); }, 'Test message sent.');
  const disconnect = (c: ChannelInfo) => run(`rm-${c.id}`, async () => { await api.removeChannel(c.id); setTelegramLink(null); }, 'Disconnected.');

  const renderChannel = (kind: keyof typeof CHANNEL_META) => {
    const meta = CHANNEL_META[kind];
    const Icon = meta.icon;
    const c = byKind.get(kind);
    const connected = Boolean(c?.verified);
    return (
      <div
        key={kind}
        className="rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/60 p-2.5 transition-colors hover:border-[var(--border-strong)]"
      >
        <div className="flex items-center gap-2">
          <Icon size={12.5} className="text-[var(--text-secondary)] shrink-0" />
          <span className="text-[11px] font-semibold tracking-wide text-[var(--text-primary)]">{meta.title}</span>
          {connected && (
            <span className={`ml-auto rounded px-1.5 py-0.5 text-[9px] font-mono font-bold uppercase tracking-wider ${c!.enabled ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/25' : 'bg-slate-500/15 text-[var(--text-muted)] border border-[var(--border-subtle)]'}`}>
              {c!.enabled ? (c!.last_status === 'error' ? 'Retrying' : 'Active') : c!.last_status === 'disabled' ? 'Off' : 'Paused'}
            </span>
          )}
        </div>
        {!connected && <p className="mt-1 text-[10px] leading-snug text-[var(--text-muted)]">{meta.hint}</p>}
        {connected && <p className="mt-1 text-[10px] font-mono text-[var(--text-secondary)] break-all">{c!.label}</p>}
        {connected && c!.last_error && <p className="mt-1 text-[10px] text-amber-400">{c!.last_error}</p>}

        {!connected && kind === 'email' && (
          <button type="button" className={`${btn} mt-2`} disabled={busy === 'email'} onClick={connectEmail}>{busy === 'email' ? <Loader2 size={10} className="animate-spin" /> : null} Connect my email</button>
        )}
        {!connected && kind === 'telegram' && (
          waitingForTelegram ? (
            <div className="mt-2 space-y-1.5">
              <p className="text-[10px] text-[var(--text-secondary)] flex items-center gap-1.5"><Loader2 size={10} className="animate-spin" /> Waiting for you to press <b>Start</b> in Telegram…</p>
              <div className="flex gap-1.5">
                <a className={btn} href={telegramLink!} target="_blank" rel="noopener noreferrer">Open Telegram again</a>
                <button type="button" className={btn} onClick={() => c && disconnect(c)}>Cancel</button>
              </div>
            </div>
          ) : (
            <button type="button" className={`${btn} mt-2`} disabled={busy === 'telegram'} onClick={startTelegram}>{busy === 'telegram' ? <Loader2 size={10} className="animate-spin" /> : null} Connect Telegram</button>
          )
        )}
        {!connected && kind === 'discord' && (
          <div className="mt-2 space-y-1.5">
            <label className="block text-[9.5px] font-mono text-[var(--text-muted)]" htmlFor="discord-url">Webhook URL (Integrations → Webhooks)</label>
            <input
              id="discord-url" type="url" value={discordUrl} onChange={(e) => setDiscordUrl(e.target.value)} autoComplete="off" spellCheck={false}
              placeholder="https://discord.com/api/webhooks/…"
              className="w-full rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-sunken)] px-2 py-1 text-[10.5px] font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
            />
            <button type="button" className={btn} disabled={!discordUrl.trim() || busy === 'discord'} onClick={connectDiscord}>{busy === 'discord' ? <Loader2 size={10} className="animate-spin" /> : null} Connect Discord</button>
          </div>
        )}
        {connected && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button type="button" className={btn} disabled={busy === `test-${c!.id}`} onClick={() => testChannel(c!)}>{busy === `test-${c!.id}` ? <Loader2 size={10} className="animate-spin" /> : <Bell size={10} />} Send test</button>
            <button type="button" className={btn} onClick={() => run(`en-${c!.id}`, () => api.toggleChannel(c!.id, !c!.enabled))}>{c!.enabled ? 'Pause' : 'Resume'}</button>
            <button type="button" className={btn} disabled={busy === `rm-${c!.id}`} onClick={() => disconnect(c!)}>Disconnect</button>
          </div>
        )}
      </div>
    );
  };

  return (
    <aside
      aria-label="Alert Zones"
      className="z-20 select-none overflow-hidden flex flex-col animate-fade-in font-mono text-xs"
      style={{
        position: 'absolute',
        top: '84px',
        left: '44px',
        width: '300px',
        maxWidth: 'calc(100vw - 56px)',
        maxHeight: 'calc(100vh - 110px)',
        background: 'var(--hud-bg)',
        backdropFilter: 'blur(16px)',
        WebkitBackdropFilter: 'blur(16px)',
        border: '1px solid var(--border-subtle)',
        borderRadius: '6px',
        boxShadow: 'var(--shadow-md)',
        boxSizing: 'border-box',
      }}
    >
      {/* Header matching LayerDock */}
      <header
        className="flex items-center justify-between shrink-0"
        style={{
          padding: '6px 10px',
          background: 'var(--bg-surface-subtle)',
          borderBottom: '1px solid var(--border-subtle)',
        }}
      >
        <div className="flex items-center gap-1.5">
          <Hexagon size={12.5} className="text-[var(--accent-text)] shrink-0" />
          <h2 className="text-[10.5px] font-bold tracking-wider text-[var(--text-primary)]">
            ALERT ZONES
          </h2>
          {signedIn && (
            <span
              className="text-[9.5px] px-1.5 py-0.2 rounded font-mono font-bold"
              style={{
                background: 'var(--accent-soft)',
                color: 'var(--accent-text)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              {zones.length}/{ZONE_LIMITS.maxZonesPerUser}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
          aria-label="Close"
        >
          <X size={13} />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto space-y-3 p-2.5">
        <p className="text-[10px] leading-relaxed text-[var(--text-secondary)]">
          Draw a circle or outline on the map to get alerted when new earthquakes, conflict events, or GPS interference land inside it.
        </p>

        {!signedIn ? (
          <div className="rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/60 p-3 text-center">
            <p className="text-[11px] text-[var(--text-primary)]">Sign in to create zones and choose where alerts go.</p>
            <button type="button" className={`${btnPrimary} mt-2`} onClick={onSignIn}>Sign in or sign up</button>
          </div>
        ) : (
          <>
            {notice && (
              <p role={notice.tone === 'error' ? 'alert' : 'status'} className={`rounded-[5px] border px-2 py-1.5 text-[10px] ${notice.tone === 'error' ? 'border-red-500/35 bg-red-500/10 text-red-400' : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-400'}`}>{notice.text}</p>
            )}
            {api.error && <p role="alert" className="text-[10px] text-red-400">{api.error}</p>}

            {/* 1. Draw */}
            {!draftShape && (
              <section aria-label="Draw a zone" className="space-y-1.5">
                <div className="flex gap-1.5">
                  <button type="button" className={`${btnPrimary} flex-1 justify-center`} disabled={zones.length >= ZONE_LIMITS.maxZonesPerUser || drawMode === 'circle'} onClick={() => onStartDraw('circle')}><CircleIcon size={11} /> Draw circle</button>
                  <button type="button" className={`${btnPrimary} flex-1 justify-center`} disabled={zones.length >= ZONE_LIMITS.maxZonesPerUser || drawMode === 'polygon'} onClick={() => onStartDraw('polygon')}><Pentagon size={11} /> Draw outline</button>
                </div>
                {drawMode && <button type="button" className={btn} onClick={onCancelDraw}>Cancel drawing</button>}
                {zones.length >= ZONE_LIMITS.maxZonesPerUser && <p className="text-[10px] text-amber-400">Limit of {ZONE_LIMITS.maxZonesPerUser} zones reached. Delete one to add another.</p>}
              </section>
            )}

            {/* 2. Settings for the zone just drawn */}
            {draftShape && (
              <section aria-label="New zone" className="space-y-2 rounded-[5px] border border-[var(--accent)]/40 bg-[var(--bg-surface-subtle)]/70 p-2.5">
                <p className="text-[10px] font-mono text-[var(--accent-text)]">{describeShape(draftShape)}</p>
                <div>
                  <label htmlFor="zone-name" className="block text-[9.5px] font-mono uppercase tracking-wider text-[var(--text-muted)] mb-0.5">Name</label>
                  <input id="zone-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} className="w-full rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-sunken)] px-2 py-1 text-[11px] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]" />
                </div>
                <fieldset className="space-y-1">
                  <legend className="text-[9.5px] font-mono uppercase tracking-wider text-[var(--text-muted)]">Alert me about</legend>
                  {ALL_KINDS.map((k) => (
                    <label key={k} className="flex items-center gap-2 text-[11px] text-[var(--text-primary)] cursor-pointer">
                      <input type="checkbox" checked={kinds.includes(k)} onChange={() => toggleKind(k)} /> {EVENT_KIND_LABEL[k]}
                    </label>
                  ))}
                </fieldset>
                {kinds.includes('earthquake') && (
                  <div>
                    <label htmlFor="zone-mag" className="block text-[9.5px] font-mono uppercase tracking-wider text-[var(--text-muted)] mb-0.5">Min magnitude</label>
                    <select id="zone-mag" value={minMag} onChange={(e) => setMinMag(Number(e.target.value))} className="rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-sunken)] px-2 py-1 text-[11px] text-[var(--text-primary)]">
                      {MAGNITUDE_CHOICES.map((m) => <option key={m} value={m}>M{m.toFixed(1)}</option>)}
                    </select>
                  </div>
                )}
                <div className="flex gap-1.5">
                  <button type="button" className={btnPrimary} disabled={busy === 'save' || !name.trim() || !kinds.length} onClick={saveZone}>{busy === 'save' ? <Loader2 size={10} className="animate-spin" /> : <Check size={11} />} Save zone</button>
                  <button type="button" className={btn} onClick={onDiscardDraft}>Discard</button>
                </div>
              </section>
            )}

            {/* 3. Saved zones */}
            <section aria-label="Your zones" className="space-y-1.5">
              <h3
                className="text-[9.5px] font-mono font-bold tracking-wider uppercase px-2 py-1 rounded-[4px]"
                style={{
                  background: 'var(--bg-surface-subtle)',
                  color: 'var(--text-muted)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                YOUR ZONES
              </h3>
              {api.loading && <p className="text-[10px] text-[var(--text-muted)] px-1">Loading…</p>}
              {!api.loading && zones.length === 0 && <p className="text-[10px] leading-relaxed text-[var(--text-muted)] px-1">None yet. Try drawing a circle around the Strait of Hormuz or a border sector.</p>}
              {zones.map((z) => {
                const isEditing = editingZoneId === z.id;
                return (
                  <div key={z.id} className="rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/60 p-2 transition-colors hover:border-[var(--border-strong)]">
                    <div className="flex items-center gap-1.5">
                      <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${z.enabled ? 'bg-[var(--accent-text)]' : 'bg-slate-500'}`} />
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
                            className="flex-1 min-w-0 rounded border border-[var(--accent)] bg-[var(--bg-sunken)] px-1.5 py-0.5 text-[11px] font-mono text-[var(--text-primary)] outline-none"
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
                          <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-[var(--text-primary)]" title={z.name}>{z.name}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingZoneId(z.id);
                              setEditingName(z.name);
                            }}
                            title={`Rename ${z.name}`}
                            aria-label={`Rename ${z.name}`}
                            className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer shrink-0"
                          >
                            <Pencil size={10.5} />
                          </button>
                        </>
                      )}
                      {!isEditing && (
                        <button
                          type="button" role="switch" aria-checked={z.enabled} aria-label={`${z.enabled ? 'Pause' : 'Resume'} ${z.name}`}
                          onClick={() => run(`z-${z.id}`, () => api.toggleZone(z.id, !z.enabled))}
                          className={`relative h-3.5 w-6 rounded-full transition-colors cursor-pointer shrink-0 ${z.enabled ? 'bg-[var(--accent)]' : 'bg-slate-600'}`}
                        ><span className={`absolute top-0.5 h-2.5 w-2.5 rounded-full bg-white transition-all ${z.enabled ? 'left-3' : 'left-0.5'}`} /></button>
                      )}
                    </div>
                    <p className="mt-1 text-[9.5px] font-mono text-[var(--text-muted)]">{describeShape(z.shape)}</p>
                    <p className="text-[9.5px] font-mono text-[var(--text-muted)]">{kindSummary(z)}</p>
                    <div className="mt-1.5 flex gap-1.5">
                      <button type="button" className={btn} onClick={() => onFlyTo(z.shape)}><Locate size={10} /> Show</button>
                      {confirmDelete === z.id ? (
                        <button type="button" className={`${btn} !border-red-500/50 !text-red-400`} onClick={() => run(`d-${z.id}`, async () => { await api.removeZone(z.id); setConfirmDelete(null); })}>Confirm delete</button>
                      ) : (
                        <button type="button" className={btn} onClick={() => { setConfirmDelete(z.id); window.setTimeout(() => setConfirmDelete((c) => (c === z.id ? null : c)), 4000); }}><Trash2 size={10} /> Delete</button>
                      )}
                    </div>
                  </div>
                );
              })}
            </section>

            {/* 4. Where alerts go */}
            <section aria-label="Notification channels" className="space-y-1.5">
              <h3
                className="text-[9.5px] font-mono font-bold tracking-wider uppercase px-2 py-1 rounded-[4px]"
                style={{
                  background: 'var(--bg-surface-subtle)',
                  color: 'var(--text-muted)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                WHERE ALERTS GO
              </h3>
              {zones.length > 0 && !hasWorkingChannel && (
                <p role="status" className="rounded-[5px] border border-amber-400/40 bg-amber-400/10 px-2 py-1.5 text-[10px] text-amber-400">You have zones but nowhere to send alerts yet. Connect at least one channel below.</p>
              )}
              {(['telegram', 'discord', 'email'] as const).map(renderChannel)}
            </section>

            <p className="border-t border-[var(--border-subtle)] pt-2 text-[9.5px] leading-relaxed text-[var(--text-muted)]">
              Checked every ~10 min · USGS · ACLED (weekly) · GPSJam (daily). Alerts fire only for new events after saving.
            </p>
          </>
        )}
      </div>
    </aside>
  );
};
