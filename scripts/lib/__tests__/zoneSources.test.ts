import { describe, expect, it } from 'vitest';
import { latLngToCell } from 'h3-js';
import {
  fetchAcled, fetchGpsJam, fetchUsgs, gpsJamEvents, parseAcled, parseGpsJamCsv, parseGpsJamManifest, parseUsgs,
} from '../zoneSources';

const usgs = {
  features: [
    { id: 'us7000abcd', properties: { mag: 5.14, place: '42 km SE of Bandar Abbas, Iran', time: Date.parse('2026-12-23T10:00:00Z'), url: 'https://earthquake.usgs.gov/earthquakes/eventpage/us7000abcd', tsunami: 0 }, geometry: { coordinates: [56.6, 26.9, 10.2] } },
    { id: 'bad1', properties: { mag: null, place: 'x', time: 1 }, geometry: { coordinates: [1, 2, 3] } },
    { id: 'bad2', properties: { mag: 3, time: 1 }, geometry: { coordinates: ['a', 2] } },
  ],
};

describe('USGS', () => {
  it('normalises valid quakes and skips broken ones', () => {
    const ev = parseUsgs(usgs);
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ id: 'usgs:us7000abcd', kind: 'earthquake', magnitude: 5.1, lon: 56.6, lat: 26.9 });
    expect(ev[0].title).toBe('M5.1 earthquake · 42 km SE of Bandar Abbas, Iran');
    expect(ev[0].detail).toMatchObject({ depthKm: 10.2 });
  });
  it('fetch wrapper throws on HTTP errors', async () => {
    const f = (async () => new Response('x', { status: 503 })) as unknown as typeof fetch;
    await expect(fetchUsgs(f)).rejects.toThrow(/503/);
  });
});

describe('ACLED', () => {
  const rows = { status: 200, data: [
    { event_id_cnty: 'IRN1234', event_date: '2026-12-20', event_type: 'Explosions/Remote violence', sub_event_type: 'Air/drone strike', country: 'Iran', admin1: 'Hormozgan', location: 'Bandar Abbas', latitude: '27.18', longitude: '56.27', fatalities: '2', notes: 'LONG NARRATIVE THAT MUST NOT BE KEPT', actor1: 'Some actor' },
    { event_id_cnty: 'NOGEO', event_date: '2026-12-20', latitude: '', longitude: '' },
  ] };
  it('keeps only minimal fields and drops the narrative and actors', () => {
    const ev = parseAcled(rows);
    expect(ev).toHaveLength(1);
    const json = JSON.stringify(ev[0]);
    expect(json).not.toMatch(/NARRATIVE|Some actor|notes|actor1/);
    expect(ev[0]).toMatchObject({ id: 'acled:IRN1234', kind: 'acled', lat: 27.18, lon: 56.27 });
    expect(ev[0].title).toBe('Explosions/Remote violence · Air/drone strike · Bandar Abbas, Hormozgan, Iran');
  });
  it('authenticates with OAuth then reads events', async () => {
    const calls: string[] = [];
    const f = (async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method || 'GET'} ${url}`);
      if (String(url).endsWith('/oauth/token')) {
        expect(String(init?.body)).toContain('grant_type=password');
        expect(String(init?.body)).toContain('client_id=acled');
        return new Response(JSON.stringify({ access_token: 'TKN', token_type: 'Bearer', expires_in: 86400 }), { status: 200 });
      }
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer TKN');
      return new Response(JSON.stringify(rows), { status: 200 });
    }) as unknown as typeof fetch;
    const ev = await fetchAcled({ email: 'a@b.c', password: 'pw' }, f, new Date('2026-12-23T00:00:00Z'));
    expect(ev).toHaveLength(1);
    expect(calls[1]).toMatch(/event_date=2026-12-02\|2026-12-23&event_date_where=BETWEEN/);
  });
  it('explains auth and access failures', async () => {
    const deny = (async () => new Response('no', { status: 401 })) as unknown as typeof fetch;
    await expect(fetchAcled({ email: 'a', password: 'b' }, deny)).rejects.toThrow(/token HTTP 401/);
    let n = 0;
    const noApi = (async () => (n++ === 0 ? new Response(JSON.stringify({ access_token: 't' }), { status: 200 }) : new Response('no', { status: 403 }))) as unknown as typeof fetch;
    await expect(fetchAcled({ email: 'a', password: 'b' }, noApi)).rejects.toThrow(/API access enabled/);
  });
});

describe('GPSJam', () => {
  const hormuz = latLngToCell(26.5, 56.3, 4);
  const baltic = latLngToCell(55.0, 20.0, 4);
  const quiet = latLngToCell(48.0, 2.0, 4);
  const csv = (rows: Array<[string, number, number]>) => ['hex,count_good_aircraft,count_bad_aircraft', ...rows.map((r) => r.join(','))].join('\n');

  it('reads the manifest and the CSV', () => {
    expect(parseGpsJamManifest('date,suspect,num_bad_aircraft_hexes\n2026-12-21,1,2\n2026-12-22,1,3\n')).toEqual(['2026-12-22', '2026-12-21']);
    expect(parseGpsJamCsv(csv([[hormuz, 20, 10]]))).toEqual([{ hex: hormuz, good: 20, bad: 10 }]);
  });
  it('flags newly-high cells only, ignoring tiny samples and permanent/3-day-flickering hot spots', () => {
    const today = parseGpsJamCsv(csv([[hormuz, 20, 10], [baltic, 10, 20], [quiet, 100, 1], [latLngToCell(10, 10, 4), 2, 2]]));
    const yesterday = parseGpsJamCsv(csv([[baltic, 12, 18]])); // Baltic was already high yesterday
    const ev = gpsJamEvents('2026-12-22', today, [yesterday]);
    expect(ev.map((e) => e.detail.hex)).toEqual([hormuz]);
    expect(ev[0]).toMatchObject({ kind: 'gps_jamming', id: `gpsjam:2026-12-22:${hormuz}` });
    expect(Math.abs(ev[0].lat - 26.5)).toBeLessThan(0.5);
    expect(ev[0].title).toMatch(/33% of 30 aircraft/);
  });
  it('excludes a cell that was high 3 days ago even if quiet yesterday, and keeps cells quiet for 3 days', async () => {
    const files: Record<string, string> = {
      'manifest.csv': 'date\n2026-12-19\n2026-12-20\n2026-12-21\n2026-12-22\n',
      '2026-12-22-h3_4.csv': csv([[hormuz, 20, 10], [baltic, 10, 20]]),
      // 2026-12-21 missing (404) -> tolerated
      '2026-12-20-h3_4.csv': csv([[hormuz, 100, 1]]), // hormuz was quiet
      '2026-12-19-h3_4.csv': csv([[baltic, 12, 18]]), // baltic was high 3 days ago
    };
    const f = (async (url: string) => {
      const name = String(url).split('/data/')[1];
      return files[name] ? new Response(files[name], { status: 200 }) : new Response('nf', { status: 404 });
    }) as unknown as typeof fetch;
    const res = await fetchGpsJam(f, null);
    expect(res?.date).toBe('2026-12-22');
    expect(res?.events.map((e) => e.detail.hex)).toEqual([hormuz]);
    expect(await fetchGpsJam(f, '2026-12-22')).toBeNull();
  });
});
