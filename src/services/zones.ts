import { supabase } from './supabaseClient';
import { validateShape, ZONE_LIMITS, type ZoneShape } from '../lib/geofence';

export type EventKind = 'earthquake' | 'acled' | 'gps_jamming';
export const EVENT_KIND_LABEL: Record<EventKind, string> = {
  earthquake: 'Earthquakes',
  acled: 'Conflict events (ACLED)',
  gps_jamming: 'GPS interference',
};
export const MAGNITUDE_CHOICES = [2.5, 3, 4, 4.5, 5, 6, 7];

export interface SavedZone {
  id: string;
  name: string;
  shape: ZoneShape;
  event_types: EventKind[];
  min_magnitude: number;
  enabled: boolean;
  created_at: string;
}

export interface ChannelInfo {
  id: string;
  kind: 'email' | 'telegram' | 'discord';
  label: string;
  verified: boolean;
  enabled: boolean;
  last_status: string | null;
  last_error: string | null;
  last_sent_at: string | null;
}

const ZONE_COLUMNS = 'id,name,shape,event_types,min_magnitude,enabled,created_at';
// The channel secret is hidden from browsers by column privileges, so select('*') would be denied: list columns.
const CHANNEL_COLUMNS = 'id,kind,label,verified,enabled,last_status,last_error,last_sent_at';

function friendly(message: string): string {
  if (/at most 10 zones/i.test(message)) return `You can have at most ${ZONE_LIMITS.maxZonesPerUser} zones. Delete one to add another.`;
  if (/row-level security|permission denied|jwt/i.test(message)) return 'Please sign in again.';
  return message;
}

export async function listZones(): Promise<SavedZone[]> {
  const { data, error } = await supabase.from('alert_zones').select(ZONE_COLUMNS).order('created_at', { ascending: true });
  if (error) throw new Error(friendly(error.message));
  return (data ?? []).map((z: any) => ({ ...z, min_magnitude: Number(z.min_magnitude) })) as SavedZone[];
}

export async function createZone(input: { name: string; shape: ZoneShape; event_types: EventKind[]; min_magnitude: number }): Promise<SavedZone> {
  const check = validateShape(input.shape);
  if (!check.ok) throw new Error(check.error);
  const name = input.name.trim().slice(0, 60);
  if (!name) throw new Error('Give the zone a name.');
  if (!input.event_types.length) throw new Error('Choose at least one kind of event.');
  const { data, error } = await supabase
    .from('alert_zones')
    .insert({ name, shape: input.shape, event_types: input.event_types, min_magnitude: input.min_magnitude })
    .select(ZONE_COLUMNS)
    .single();
  if (error) throw new Error(friendly(error.message));
  return { ...(data as any), min_magnitude: Number((data as any).min_magnitude) } as SavedZone;
}

export async function setZoneEnabled(id: string, enabled: boolean): Promise<void> {
  const { error } = await supabase.from('alert_zones').update({ enabled }).eq('id', id);
  if (error) throw new Error(friendly(error.message));
}

export async function updateZoneName(id: string, name: string): Promise<string> {
  const trimmed = name.trim().slice(0, 60);
  if (!trimmed) throw new Error('Give the zone a name.');
  const { error } = await supabase.from('alert_zones').update({ name: trimmed }).eq('id', id);
  if (error) throw new Error(friendly(error.message));
  return trimmed;
}

export async function deleteZone(id: string): Promise<void> {
  const { error } = await supabase.from('alert_zones').delete().eq('id', id);
  if (error) throw new Error(friendly(error.message));
}

export async function listChannels(): Promise<ChannelInfo[]> {
  const { data, error } = await supabase.from('alert_channels').select(CHANNEL_COLUMNS).order('created_at', { ascending: true });
  if (error) throw new Error(friendly(error.message));
  return (data ?? []) as ChannelInfo[];
}

export async function setChannelEnabled(id: string, enabled: boolean): Promise<void> {
  const { error } = await supabase.from('alert_channels').update({ enabled }).eq('id', id);
  if (error) throw new Error(friendly(error.message));
}

export async function deleteChannel(id: string): Promise<void> {
  const { error } = await supabase.from('alert_channels').delete().eq('id', id);
  if (error) throw new Error(friendly(error.message));
}

/** Calls /api/alert-channels with the user's session. Throws the server's plain-language error message. */
export async function callChannelsApi<T = any>(body: Record<string, unknown>): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Please sign in first.');
  const res = await fetch('/api/alert-channels', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error || `Request failed (${res.status})`);
  return json as T;
}
