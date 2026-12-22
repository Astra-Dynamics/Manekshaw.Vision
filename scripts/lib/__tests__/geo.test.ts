import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { buildGeoMatcher } from '../geo';

const gaz = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../config/gazetteer.json'), 'utf8'));
const geo = buildGeoMatcher(gaz);

describe('gazetteer geolocation', () => {
  it('places Zaporizhzhia in Ukraine, near 47-48N 35E', () => {
    const g = geo('New Russian strikes in central part of Zaporizhzhia');
    expect(g.coordinates).not.toBeNull();
    expect(g.countryCode).toBe('UA');
    expect(g.coordinates![1]).toBeGreaterThan(46);
    expect(g.coordinates![1]).toBeLessThan(49);
  });
  it('does not default to the publisher location', () => {
    const g = geo('Apple suppliers fight over talent, Foxconn and Tata Electronics');
    expect(g.coordinates).toBeNull();
    expect(g.countryCode).toBeNull();
  });
  it('matches whole words only', () => {
    expect(geo('Maliciously crafted emails hit staff').coordinates).toBeNull();
  });
  it('maps duplicate gazetteer ids onto the ids the UI uses', () => {
    expect(geo('Houthi drone hits ship near Bab el Mandeb').hotspot).toBe('red_sea_bab_el_mandeb');
  });
  it('tags a hotspot when one matches', () => {
    expect(geo('Warships transit the Strait of Hormuz').hotspot).toBe('strait_of_hormuz');
  });
});
