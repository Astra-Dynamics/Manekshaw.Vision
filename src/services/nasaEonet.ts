import { MapFeatureItem } from '../types';

export async function fetchNasaEonetEvents(): Promise<MapFeatureItem[]> {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);

    const res = await fetch(
      'https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=25',
      { signal: controller.signal }
    );
    clearTimeout(timeoutId);

    if (!res.ok) throw new Error(`NASA EONET HTTP ${res.status}`);
    const data = await res.json();

    const items: MapFeatureItem[] = [];

    for (const ev of data.events || []) {
      const latestGeometry = (ev.geometry || [])[ev.geometry.length - 1];
      if (!latestGeometry || !latestGeometry.coordinates) continue;

      const [lon, lat] = latestGeometry.coordinates;
      if (typeof lon !== 'number' || typeof lat !== 'number') continue;

      const categoryTitle = ev.categories?.[0]?.title || 'Natural Hazard';

      let severity: MapFeatureItem['severity'] = 'medium';
      if (categoryTitle.toLowerCase().includes('volcano') || categoryTitle.toLowerCase().includes('severe storm')) {
        severity = 'critical';
      } else if (categoryTitle.toLowerCase().includes('wildfire')) {
        severity = 'high';
      }

      items.push({
        id: `eonet_${ev.id}`,
        layer: 'natural',
        name: `${ev.title}`,
        coordinates: [lon, lat],
        category: categoryTitle,
        status: 'NASA Satellite Confirmed',
        severity,
        timestamp: latestGeometry.date || new Date().toISOString(),
        description: `Active ${categoryTitle} cataloged by NASA Earth Observatory. Event ID: ${ev.id}. Source links: ${(ev.sources || []).map((s: any) => s.id).join(', ') || 'NASA EOSDIS'}.`,
        details: {
          categories: ev.categories?.map((c: any) => c.title),
          eonetUrl: ev.link,
          sources: ev.sources
        },
        link: ev.link,
        source: 'NASA EONET'
      });
    }

    return items;
  } catch (error) {
    console.warn('[NASA EONET] Fetch failed or timed out:', error);
    return [];
  }
}
