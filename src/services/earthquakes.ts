import { MapFeatureItem } from '../types';

export async function fetchLiveEarthquakes(): Promise<MapFeatureItem[]> {
  try {
    // USGS M4.5+ earthquakes from the past 7 days (or M2.5+ past day)
    const response = await fetch(
      'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_week.geojson',
      { cache: 'no-store' }
    );

    if (!response.ok) {
      throw new Error(`USGS HTTP ${response.status}`);
    }

    const data = await response.json();

    return (data.features || []).map((feat: any): MapFeatureItem => {
      const coords = feat.geometry.coordinates; // [lon, lat, depth]
      const props = feat.properties;
      const mag = props.mag ? Number(props.mag).toFixed(1) : 'Unknown';
      const depth = coords[2] ? `${Math.round(coords[2])} km` : 'N/A';

      const magNum = Number(props.mag || 0);
      let severity: MapFeatureItem['severity'] = 'info';
      if (magNum >= 7.0) severity = 'critical';
      else if (magNum >= 6.0) severity = 'high';
      else if (magNum >= 5.0) severity = 'medium';

      return {
        id: `eq_${feat.id}`,
        layer: 'natural',
        name: `M${mag} Earthquake - ${props.place || 'Unknown location'}`,
        coordinates: [coords[0], coords[1]],
        category: 'Seismic Event (USGS)',
        status: props.status || 'Reviewed',
        severity,
        timestamp: new Date(props.time).toISOString(),
        description: `Magnitude ${mag} earthquake at a focal depth of ${depth}. Tsunami status: ${props.tsunami ? 'Warning/Advisory Generated' : 'None'}. Felt reports: ${props.felt || 0}.`,
        details: {
          magnitude: mag,
          depth,
          significance: props.sig,
          usgsUrl: props.url,
          mmi: props.mmi,
          alertLevel: props.alert || 'green'
        },
        link: props.url,
        source: 'USGS Earthquake Hazards Program'
      };
    });
  } catch (error) {
    console.warn('[Earthquakes] USGS fetch failed:', error);
    return [];
  }
}
