// Generates config/country-centroids.json from public/data/countries.geojson.
// Run: node scripts/build-country-centroids.mjs
import fs from 'node:fs';

const geo = JSON.parse(fs.readFileSync('public/data/countries.geojson', 'utf8'));

function ringCentroid(ring) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const [x0, y0] = ring[i], [x1, y1] = ring[i + 1];
    const f = x0 * y1 - x1 * y0;
    a += f; cx += (x0 + x1) * f; cy += (y0 + y1) * f;
  }
  a /= 2;
  return a === 0 ? { area: 0, c: ring[0] } : { area: Math.abs(a), c: [cx / (6 * a), cy / (6 * a)] };
}

function largestPolygonCentroid(geometry) {
  const polys = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  let best = null;
  for (const p of polys) {
    const r = ringCentroid(p[0]);
    if (!best || r.area > best.area) best = r;
  }
  return best.c;
}

const out = geo.features
  .filter((f) => f.geometry && f.properties?.name)
  .map((f) => ({
    name: f.properties.name,
    iso2: f.properties['ISO3166-1-Alpha-2'] || null,
    coords: largestPolygonCentroid(f.geometry).map((n) => Math.round(n * 100) / 100),
  }))
  .filter((c) => c.name && c.iso2 && c.iso2 !== '-99')
  .sort((a, b) => a.name.localeCompare(b.name));

fs.writeFileSync('config/country-centroids.json', JSON.stringify(out, null, 1) + '\n');
console.log(`wrote ${out.length} countries`);
