import fs from 'node:fs';
import path from 'node:path';
import { validateLayerRegistry } from '../src/lib/layerRegistry';

const layersPath = path.resolve(process.cwd(), 'config/layers.json');
const raw = JSON.parse(fs.readFileSync(layersPath, 'utf8'));
const entries = validateLayerRegistry(raw);

// Ensure every LayerKey in src/types/index.ts is registered in config/layers.json
const typesPath = path.resolve(process.cwd(), 'src/types/index.ts');
const typesSrc = fs.readFileSync(typesPath, 'utf8');
const layerKeyBlock = typesSrc.match(/export type LayerKey\s*=([\s\S]*?);/);
if (!layerKeyBlock) {
  throw new Error('Could not find export type LayerKey in src/types/index.ts');
}
const declaredKeys = [...layerKeyBlock[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
const registeredIds = new Set(entries.map((e) => e.id));

for (const key of declaredKeys) {
  if (!registeredIds.has(key)) {
    throw new Error(`Unregistered LayerKey "${key}" in src/types/index.ts — must be in config/layers.json`);
  }
}

console.log(`[validate-layers] OK: ${entries.length} layers validated, all ${declaredKeys.length} LayerKeys registered.`);
