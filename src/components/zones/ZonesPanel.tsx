import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, Check, Circle as CircleIcon, Hexagon, Loader2, Locate, Mail, MessageSquare, Pentagon, Send, Trash2, X } from 'lucide-react';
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

const btn = 'inline-flex items-center gap-1.5 rounded border px-2 py-1 text-[11px] font-mono transition-colors disabled:opacity-50 disabled:cursor-not-allowed border-[var(--hud-border)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70';
const btnPrimary = 'inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-mono font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed border-amber-400/60 bg-amber-400/15 text-amber-500 hover:bg-amber-400/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70';

export const ZonesPanel: React.FC<Props> = ({ open, onClose, signedIn, onSignIn, api, drawMode, onStartDraw, onCancelDraw, draftShape, onDiscardDraft, onFlyTo }) => {
  const { zones, channels } = api;
  const [name, setName] = useState('');
  const [kinds, setKinds] = useState<EventKind[]>(ALL_KINDS);
  const [minMag, setMinMag] = useState(4.5);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [discordUrl, setDiscordUrl] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [telegramLink, setTelegramLink] = useState<string | null>(null);
  const pollRef = useRef<number | null>(null);
  const reloadChannelsRef = useRef(api.reloadChannels);
  reloadChannelsRef.current = api.reloadChannels; // the api object changes every render; the timer must not restart with it

  useEffect(() => {
    if (draftShape) {
      setName(`Zone ${zones.length + 1}`);
      setKinds(ALL_KINDS);
      setMinMag(4.5);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftShape]);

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
      <div key={kind} className="rounded border border-[var(--hud-border)] p-2.5">
        <div className="flex items-center gap-2">
          <Icon size={14} className="text-[var(--text-secondary)]" />
          <span className="text-xs font-semibold text-[var(--text-primary)]">{meta.title}</span>
          {connected && (
            <span className={`ml-auto rounded px-1.5 py-0.5 text-[10px] font-mono ${c!.enabled ? 'bg-emerald-500/15 text-emerald-400' : 'bg-slate-500/20 text-[var(--text-muted)]'}`}>
              {c!.enabled ? (c!.last_status === 'error' ? 'Retrying' : 'Active') : c!.last_status === 'disabled' ? 'Switched off' : 'Paused'}
            </span>
          )}
        </div>
        {!connected && <p className="mt-1 text-[11px] text-[var(--text-muted)]">{meta.hint}</p>}
        {connected && <p className="mt-1 text-[11px] text-[var(--text-secondary)] break-all">{c!.label}</p>}
        {connected && c!.last_error && <p role="alert" className="mt-1 text-[11px] text-amber-500">{c!.last_error}</p>}

        {!connected && kind === 'email' && (
          <button type="button" className={`${btn} mt-2`} disabled={busy === 'email'} onClick={connectEmail}>{busy === 'email' ? <Loader2 size={11} className="animate-spin" /> : null} Connect my email</button>
        )}
        {!connected && kind === 'telegram' && (
          waitingForTelegram ? (
            <div className="mt-2 space-y-1.5">
              <p className="text-[11px] text-[var(--text-secondary)] flex items-center gap-1.5"><Loader2 size={11} className="animate-spin" /> Waiting for you to press <b>Start</b> in Telegram…</p>
              <div className="flex gap-1.5">
                <a className={btn} href={telegramLink!} target="_blank" rel="noopener noreferrer">Open Telegram again</a>
                <button type="button" className={btn} onClick={() => c && disconnect(c)}>Cancel</button>
              </div>
            </div>
          ) : (
            <button type="button" className={`${btn} mt-2`} disabled={busy === 'telegram'} onClick={startTelegram}>{busy === 'telegram' ? <Loader2 size={11} className="animate-spin" /> : null} Connect Telegram</button>
          )
        )}
        {!connected && kind === 'discord' && (
          <div className="mt-2 space-y-1.5">
            <label className="block text-[10px] font-mono text-[var(--text-muted)]" htmlFor="discord-url">Webhook URL (Server settings → Integrations → Webhooks)</label>
            <input
              id="discord-url" type="url" value={discordUrl} onChange={(e) => setDiscordUrl(e.target.value)} autoComplete="off" spellCheck={false}
              placeholder="https://discord.com/api/webhooks/…"
              className="w-full rounded border border-[var(--hud-border)] bg-transparent px-2 py-1 text-[11px] font-mono text-[var(--text-primary)] focus:outline-none focus:border-amber-400/70"
            />
            <button type="button" className={btn} disabled={!discordUrl.trim() || busy === 'discord'} onClick={connectDiscord}>{busy === 'discord' ? <Loader2 size={11} className="animate-spin" /> : null} Connect Discord</button>
          </div>
        )}
        {connected && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button type="button" className={btn} disabled={busy === `test-${c!.id}`} onClick={() => testChannel(c!)}>{busy === `test-${c!.id}` ? <Loader2 size={11} className="animate-spin" /> : <Bell size={11} />} Send test</button>
            <button type="button" className={btn} onClick={() => run(`en-${c!.id}`, () => api.toggleChannel(c!.id, !c!.enabled))}>{c!.enabled ? 'Pause' : 'Resume'}</button>
            <button type="button" className={btn} disabled={busy === `rm-${c!.id}`} onClick={() => disconnect(c!)}>Disconnect</button>
          </div>
        )}
      </div>
    );
  };

  return (
    <aside
      className={`fixed inset-x-0 bottom-0 z-40 w-full max-h-[70dvh] rounded-t-xl rounded-b-none md:inset-x-auto md:left-[60px] md:top-[84px] md:bottom-4 md:w-[340px] md:max-w-[calc(100vw-72px)] md:max-h-none md:rounded-md overflow-y-auto border border-[var(--hud-border)] bg-[var(--bg-surface-elevated)] shadow-2xl ${drawMode ? 'max-md:hidden' : ''}`}
      aria-label="Alert Zones"
    >
      <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-[var(--hud-border)] bg-[var(--bg-surface-elevated)] px-3 py-2.5">
        <Hexagon size={15} className="text-amber-400" />
        <h2 className="text-xs font-mono font-semibold tracking-wider text-[var(--text-primary)]">ALERT ZONES</h2>
        <span className="ml-1 text-[10px] font-mono text-[var(--text-muted)]">{signedIn ? `${zones.length}/${ZONE_LIMITS.maxZonesPerUser}` : ''}</span>
        <button type="button" onClick={onClose} className="ml-auto rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70" aria-label="Close"><X size={14} /></button>
      </header>

      <div className="space-y-4 p-3">
        <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
          Draw a circle or outline anywhere on the map. When a new earthquake, conflict event or GPS-interference report lands inside it, you get a message.
        </p>

        {!signedIn ? (
          <div className="rounded border border-[var(--hud-border)] p-3 text-center">
            <p className="text-xs text-[var(--text-primary)]">Sign in to create zones and choose where alerts go.</p>
            <button type="button" className={`${btnPrimary} mt-2`} onClick={onSignIn}>Sign in or sign up</button>
          </div>
        ) : (
          <>
            {notice && (
              <p role={notice.tone === 'error' ? 'alert' : 'status'} className={`rounded border px-2 py-1.5 text-[11px] ${notice.tone === 'error' ? 'border-red-500/40 bg-red-500/10 text-red-400' : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'}`}>{notice.text}</p>
            )}
            {api.error && <p role="alert" className="text-[11px] text-red-400">{api.error}</p>}

            {/* 1. Draw */}
            {!draftShape && (
              <section aria-label="Draw a zone" className="space-y-1.5">
                <div className="flex gap-2">
                  <button type="button" className={`${btnPrimary} flex-1 justify-center`} disabled={zones.length >= ZONE_LIMITS.maxZonesPerUser || drawMode === 'circle'} onClick={() => onStartDraw('circle')}><CircleIcon size={12} /> Draw circle</button>
                  <button type="button" className={`${btnPrimary} flex-1 justify-center`} disabled={zones.length >= ZONE_LIMITS.maxZonesPerUser || drawMode === 'polygon'} onClick={() => onStartDraw('polygon')}><Pentagon size={12} /> Draw outline</button>
                </div>
                {drawMode && <button type="button" className={btn} onClick={onCancelDraw}>Cancel drawing</button>}
                {zones.length >= ZONE_LIMITS.maxZonesPerUser && <p className="text-[11px] text-amber-400">You have reached the limit of {ZONE_LIMITS.maxZonesPerUser} zones. Delete one to add another.</p>}
              </section>
            )}

            {/* 2. Settings for the zone just drawn */}
            {draftShape && (
              <section aria-label="New zone" className="space-y-2.5 rounded border border-amber-400/40 p-2.5">
                <p className="text-[11px] font-mono text-amber-400">{describeShape(draftShape)}</p>
                <div>
                  <label htmlFor="zone-name" className="block text-[10px] font-mono text-[var(--text-muted)]">Name</label>
                  <input id="zone-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} className="w-full rounded border border-[var(--hud-border)] bg-transparent px-2 py-1 text-xs text-[var(--text-primary)] focus:outline-none focus:border-amber-400/70" />
                </div>
                <fieldset className="space-y-1">
                  <legend className="text-[10px] font-mono text-[var(--text-muted)]">Alert me about</legend>
                  {ALL_KINDS.map((k) => (
                    <label key={k} className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
                      <input type="checkbox" checked={kinds.includes(k)} onChange={() => toggleKind(k)} /> {EVENT_KIND_LABEL[k]}
                    </label>
                  ))}
                </fieldset>
                {kinds.includes('earthquake') && (
                  <div>
                    <label htmlFor="zone-mag" className="block text-[10px] font-mono text-[var(--text-muted)]">Earthquakes of magnitude at least</label>
                    <select id="zone-mag" value={minMag} onChange={(e) => setMinMag(Number(e.target.value))} className="rounded border border-[var(--hud-border)] bg-[var(--bg-surface-elevated)] px-2 py-1 text-xs text-[var(--text-primary)]">
                      {MAGNITUDE_CHOICES.map((m) => <option key={m} value={m}>M{m.toFixed(1)}</option>)}
                    </select>
                  </div>
                )}
                <div className="flex gap-2">
                  <button type="button" className={btnPrimary} disabled={busy === 'save' || !name.trim() || !kinds.length} onClick={saveZone}>{busy === 'save' ? <Loader2 size={11} className="animate-spin" /> : <Check size={11} />} Save zone</button>
                  <button type="button" className={btn} onClick={onDiscardDraft}>Discard</button>
                </div>
              </section>
            )}

            {/* 3. Saved zones */}
            <section aria-label="Your zones" className="space-y-1.5">
              <h3 className="text-[10px] font-mono tracking-wider text-[var(--text-muted)]">YOUR ZONES</h3>
              {api.loading && <p className="text-[11px] text-[var(--text-muted)]">Loading…</p>}
              {!api.loading && zones.length === 0 && <p className="text-[11px] text-[var(--text-muted)]">None yet. Try drawing a circle around the Strait of Hormuz or a border sector.</p>}
              {zones.map((z) => (
                <div key={z.id} className="rounded border border-[var(--hud-border)] p-2">
                  <div className="flex items-center gap-2">
                    <span className={`h-2 w-2 rounded-full ${z.enabled ? 'bg-amber-400' : 'bg-slate-500'}`} />
                    <span className="min-w-0 flex-1 truncate text-xs font-semibold text-[var(--text-primary)]" title={z.name}>{z.name}</span>
                    <button
                      type="button" role="switch" aria-checked={z.enabled} aria-label={`${z.enabled ? 'Pause' : 'Resume'} ${z.name}`}
                      onClick={() => run(`z-${z.id}`, () => api.toggleZone(z.id, !z.enabled))}
                      className={`relative h-4 w-7 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 ${z.enabled ? 'bg-amber-400' : 'bg-slate-600'}`}
                    ><span className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all ${z.enabled ? 'left-3.5' : 'left-0.5'}`} /></button>
                  </div>
                  <p className="mt-1 text-[10px] font-mono text-[var(--text-muted)]">{describeShape(z.shape)}</p>
                  <p className="text-[10px] font-mono text-[var(--text-muted)]">{kindSummary(z)}</p>
                  <div className="mt-1.5 flex gap-1.5">
                    <button type="button" className={btn} onClick={() => onFlyTo(z.shape)}><Locate size={11} /> Show</button>
                    {confirmDelete === z.id ? (
                      <button type="button" className={`${btn} !border-red-500/50 !text-red-400`} onClick={() => run(`d-${z.id}`, async () => { await api.removeZone(z.id); setConfirmDelete(null); })}>Confirm delete</button>
                    ) : (
                      <button type="button" className={btn} onClick={() => { setConfirmDelete(z.id); window.setTimeout(() => setConfirmDelete((c) => (c === z.id ? null : c)), 4000); }}><Trash2 size={11} /> Delete</button>
                    )}
                  </div>
                </div>
              ))}
            </section>

            {/* 4. Where alerts go */}
            <section aria-label="Notification channels" className="space-y-1.5">
              <h3 className="text-[10px] font-mono tracking-wider text-[var(--text-muted)]">WHERE ALERTS GO</h3>
              {zones.length > 0 && !hasWorkingChannel && (
                <p role="status" className="rounded border border-amber-400/40 bg-amber-400/10 px-2 py-1.5 text-[11px] text-amber-400">You have zones but nowhere to send alerts yet. Connect at least one channel below.</p>
              )}
              {(['telegram', 'discord', 'email'] as const).map(renderChannel)}
            </section>

            <p className="border-t border-[var(--hud-border)] pt-2 text-[10px] leading-relaxed text-[var(--text-muted)]">
              Checked every ~10 minutes. Earthquakes: USGS. Conflict events: ACLED, which publishes new data weekly. GPS interference: GPSJam, once a day, for areas newly flagged. You are only alerted about events that appear after you save a zone. Messages are batched, with a daily limit per channel.
            </p>
          </>
        )}
      </div>
    </aside>
  );
};
