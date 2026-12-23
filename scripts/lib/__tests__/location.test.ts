import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { buildLocationResolver, theaterFor } from '../geo';

const cfg = (f: string) => JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../config', f), 'utf8'));
const loc = buildLocationResolver(cfg('gazetteer.json'), cfg('places.json'), cfg('country-centroids.json'));
const at = (title: string, place = '', summary = '') => loc.resolve({ title, place, summary });
const near = (c: [number, number] | null, lon: number, lat: number, tol = 2.5) => {
  expect(c).not.toBeNull();
  expect(Math.abs(c![0] - lon)).toBeLessThan(tol);
  expect(Math.abs(c![1] - lat)).toBeLessThan(tol);
};

describe('place-first location (cases from the live rollout report)', () => {
  it('Serbia blast with "Kremlin" in the headline is in Serbia, not Moscow', () => {
    const r = at('Kremlin denies involvement in Serbia explosives blast as death toll rises to 20.', 'Serbia');
    near(r.coordinates, 20.8, 44.2);
    expect(r.countryCode).toBe('RS');
  });
  it('"southern Iraq" is Iraq, not Tehran, even though the headline says Iran', () => {
    const r = at('Bodies of three Iranians killed in drone strike in southern Iraq arrive in Iran.', 'Southern Iraq');
    near(r.coordinates, 43.7, 33.0);
    expect(r.countryCode).toBe('IQ');
  });
  it('Kyiv is Kyiv, not the eastern front', () => {
    near(at('Zelensky plans to call Trump on Dec 23', 'Kyiv, Ukraine').coordinates, 30.5, 50.45, 0.5);
  });
  it('Balata camp resolves to Nablus area in the West Bank', () => {
    near(at('Israeli forces besiege Balata camp', 'Balata camp, West Bank').coordinates, 35.26, 32.22, 0.5);
  });
  it('Dhaka and Asansol resolve (previously null)', () => {
    near(at('Clashes over Hasina return', 'Dhaka, Bangladesh').coordinates, 90.4, 23.8, 0.5);
    near(at('Blast at a mine', 'Asansol, India').coordinates, 86.98, 23.68, 0.5);
  });
  it('Sanaa outskirts resolves to Sanaa', () => {
    near(at('Houthis report 13 killed in Saudi strike', 'Sanaa outskirts, Yemen').coordinates, 44.2, 15.35, 0.5);
  });
});

describe('unknown stays unknown', () => {
  it('an unresolvable place does not fall back to words in the headline', () => {
    const r = at('Kremlin says talks continue', 'Somewhere unlisted');
    expect(r.coordinates).toBeNull();
  });
  it('with no place, capitals and countries in the headline are not event locations', () => {
    expect(at('Washington warns Moscow over Beijing drills').coordinates).toBeNull();
    expect(at('Iran and Israel exchange warnings').coordinates).toBeNull();
  });
  it('with no place, a specific city in the headline is used', () => {
    near(at('Russian strikes hit Kharkiv overnight').coordinates, 36.2, 50.0, 0.5);
  });
});

describe('hotspot tagging', () => {
  it('is not triggered by a bare country name', () => {
    expect(at('Iranians killed in southern Iraq', 'Southern Iraq').hotspot).toBeNull();
  });
  it('is set for a specific zone', () => {
    expect(at('Tanker attacked near the Strait of Hormuz', 'Strait of Hormuz').hotspot).toBe('strait_of_hormuz');
  });
});

describe('theater', () => {
  it('maps coordinates to a theater', () => {
    expect(theaterFor(30.5, 50.4)).toBe('europe');
    expect(theaterFor(44.2, 15.3)).toBe('middle-east');
    expect(theaterFor(72.9, 19.1)).toBe('india');
    expect(theaterFor(121.5, 25)).toBe('indo-pacific');
    expect(theaterFor(-77, 38.9)).toBe('americas');
    expect(theaterFor(32.5, 15.5)).toBe('africa');
  });
});
