import { MapFeatureItem } from '../types';
import { fetchSensorDataset, getSensorStatusMeta } from './sensorAdapter';

export function getNasaEonetStatusMeta() {
  return getSensorStatusMeta('eonet');
}

export async function fetchNasaEonetEvents(): Promise<MapFeatureItem[]> {
  return fetchSensorDataset('eonet');
}
