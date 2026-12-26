import { MapFeatureItem } from '../types';
import { fetchSensorDataset, getSensorStatusMeta } from './sensorAdapter';

export function getWeatherAlertsStatusMeta() {
  return getSensorStatusMeta('weather');
}

export async function fetchWeatherAlerts(): Promise<MapFeatureItem[]> {
  return fetchSensorDataset('weather');
}
