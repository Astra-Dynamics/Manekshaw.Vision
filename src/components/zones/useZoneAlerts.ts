import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createZone, deleteChannel, deleteZone, listChannels, listZones, setChannelEnabled, setZoneEnabled, updateZoneName,
  type ChannelInfo, type EventKind, type SavedZone,
} from '../../services/zones';
import type { ZoneShape } from '../../lib/geofence';

export interface ZoneAlertsApi {
  zones: SavedZone[];
  channels: ChannelInfo[];
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
  reloadChannels: () => Promise<void>;
  addZone: (input: { name: string; shape: ZoneShape; event_types: EventKind[]; min_magnitude: number }) => Promise<SavedZone>;
  toggleZone: (id: string, enabled: boolean) => Promise<void>;
  renameZone: (id: string, name: string) => Promise<void>;
  removeZone: (id: string) => Promise<void>;
  toggleChannel: (id: string, enabled: boolean) => Promise<void>;
  removeChannel: (id: string) => Promise<void>;
}

/** Zones and channels for the signed-in user. Does nothing (and fetches nothing) when signed out. */
export function useZoneAlerts(signedIn: boolean, enabled = true): ZoneAlertsApi {
  const [zones, setZones] = useState<SavedZone[]>([]);
  const [channels, setChannels] = useState<ChannelInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const reloadChannels = useCallback(async () => {
    if (!signedIn) return;
    try {
      const c = await listChannels();
      if (alive.current) setChannels(c);
    } catch (e) {
      if (alive.current) setError((e as Error).message);
    }
  }, [signedIn]);

  const reload = useCallback(async () => {
    if (!signedIn) {
      setZones([]); setChannels([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [z, c] = await Promise.all([listZones(), listChannels()]);
      if (alive.current) { setZones(z); setChannels(c); }
    } catch (e) {
      if (alive.current) setError((e as Error).message);
    } finally {
      if (alive.current) setLoading(false);
    }
  }, [signedIn]);

  useEffect(() => {
    if (enabled) void reload();
  }, [reload, enabled]);

  const addZone: ZoneAlertsApi['addZone'] = async (input) => {
    const z = await createZone(input);
    setZones((prev) => [...prev, z]);
    return z;
  };
  const toggleZone = async (id: string, on: boolean) => {
    setZones((prev) => prev.map((z) => (z.id === id ? { ...z, enabled: on } : z)));
    try { await setZoneEnabled(id, on); } catch (e) { await reload(); throw e; }
  };
  const renameZone = async (id: string, name: string) => {
    const trimmed = name.trim().slice(0, 60);
    if (!trimmed) throw new Error('Give the zone a name.');
    setZones((prev) => prev.map((z) => (z.id === id ? { ...z, name: trimmed } : z)));
    try { await updateZoneName(id, trimmed); } catch (e) { await reload(); throw e; }
  };
  const removeZone = async (id: string) => {
    await deleteZone(id);
    setZones((prev) => prev.filter((z) => z.id !== id));
  };
  const toggleChannel = async (id: string, on: boolean) => {
    await setChannelEnabled(id, on);
    await reloadChannels();
  };
  const removeChannel = async (id: string) => {
    await deleteChannel(id);
    setChannels((prev) => prev.filter((c) => c.id !== id));
  };

  return { zones, channels, loading, error, reload, reloadChannels, addZone, toggleZone, renameZone, removeZone, toggleChannel, removeChannel };
}
