import fs from 'fs';
import path from 'path';

const indiaBoundary = JSON.parse(
  fs.readFileSync(path.resolve('public/data/india-official-boundary.geojson'), 'utf-8')
);

const countriesPath = path.resolve('public/data/countries.geojson');
const countries = JSON.parse(fs.readFileSync(countriesPath, 'utf-8'));

const indiaIndex = countries.features.findIndex(f => f.properties['ISO3166-1-Alpha-2'] === 'IN');
if (indiaIndex !== -1) {
  const soiGeom = indiaBoundary.features[0].geometry;
  countries.features[indiaIndex].geometry = soiGeom;
  console.log('Successfully replaced India geometry with official Survey of India boundary (including J&K and Aksai Chin).');
} else {
  console.error('India feature not found in countries.geojson');
}

fs.writeFileSync(countriesPath, JSON.stringify(countries));
console.log('Saved updated countries.geojson');
