import { MapFeatureItem } from '../types';
import { fetchSensorDataset, getSensorStatusMeta } from './sensorAdapter';

export function getEarthquakesStatusMeta() {
  return getSensorStatusMeta('earthquakes');
}

export async function fetchLiveEarthquakes(): Promise<MapFeatureItem[]> {
  return fetchSensorDataset('earthquakes');
}
