import { MapFeatureItem } from '../types';

export async function fetchWeatherAlerts(): Promise<MapFeatureItem[]> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);

    // US National Weather Service Active Alerts (NWS rejects 'limit' parameter with HTTP 400)
    const res = await fetch(
      'https://api.weather.gov/alerts/active?status=actual&message_type=alert',
      {
        headers: { 'User-Agent': 'ManekshawVision/1.0 (https://www.manvis.tech)' },
        signal: controller.signal
      }
    );
    clearTimeout(timeout);

    if (!res.ok) throw new Error(`NWS HTTP ${res.status}`);
    const data = await res.json();

    const nwsItems: MapFeatureItem[] = (data.features || []).slice(0, 15).map((feat: any): MapFeatureItem => {
      const props = feat.properties;
      // Get coordinates from geometry or default
      let coords: [number, number] = [-98.5, 39.8];
      if (feat.geometry?.coordinates) {
        if (feat.geometry.type === 'Polygon') {
          coords = feat.geometry.coordinates[0][0];
        } else if (feat.geometry.type === 'Point') {
          coords = feat.geometry.coordinates;
        }
      }

      let severity: MapFeatureItem['severity'] = 'medium';
      if (props.severity === 'Extreme') severity = 'critical';
      else if (props.severity === 'Severe') severity = 'high';

      return {
        id: `nws_${feat.id}`,
        layer: 'weather',
        name: `${props.event || 'Severe Weather'} - ${props.areaDesc?.split(';')[0] || 'US Region'}`,
        coordinates: coords,
        category: 'NWS Severe Weather',
        status: props.status || 'Actual',
        severity,
        timestamp: props.effective || new Date().toISOString(),
        description: props.headline || props.description?.slice(0, 200) || 'Active weather warning issued by National Weather Service.',
        details: {
          event: props.event,
          urgency: props.urgency,
          certainty: props.certainty,
          instruction: props.instruction?.slice(0, 300)
        },
        source: 'NOAA / National Weather Service'
      };
    });

    return nwsItems;
  } catch (error) {
    console.warn('[Weather] NWS query failed:', error);
    return [];
  }
}
