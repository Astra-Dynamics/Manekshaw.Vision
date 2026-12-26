import React, { useState, useEffect, useMemo, useRef, useDeferredValue } from 'react';
import {
  Search,
  Globe,
  Ship,
  Anchor,
  Crosshair,
  Radiation,
  Cable,
  Flame,
  Sun,
  Moon,
  ChevronRight,
  Command,
  X,
} from 'lucide-react';
import { TheaterView, ThemeMode, LayerKey } from '../types';
import { COUNTRY_INTEL_DATABASE, CountryIntelDetails } from '../data/countryIntel';
import { INTEL_HOTSPOTS } from '../data/hotspots';

// Real continent silhouettes generated from public/data/countries.geojson (24×24 viewBox)
const CONTINENT_PATHS: Record<string, string> = {
  asia: 'M10,10.1L10.9,9.9L11.9,9.8L12.7,10L13.6,10L14.7,9.5L15.5,10.1L15.6,10.9L16.6,10.5L17,9.7L16.2,9.3L16.9,8.9L17.9,8.7L18.9,8.6L19.9,8.4L19,9L19,9.8L19.7,9.3L20.2,8.6L21.2,8.5L22,8L20.8,7.3L19.9,7.4L18.9,7.2L17.9,7.1L17,7L16,7.2L14.9,6.9L14.1,7L13.1,6.9L12.1,6.4L11.2,6.6L10.2,6.7L9.1,6.9L8.2,7.1L7.3,7.2L6.3,7.5L4.9,7.7L3.8,8L2.6,7.4L2.7,8.3L2.2,9L2.9,9.5L3.6,10L3.8,10.8L4.6,11L4.7,10L5.6,9.8L6.6,9.9L7.5,9.3L8.4,9.4L9.3,9.9ZM8.7,11.8L9.5,12.7L10.3,12.8L11.3,12.8L11.6,13.6L12.5,13.5L13.4,13.5L14.2,13L14.2,12L14.4,11.1L15.3,11.1L16,10.4L15.2,10L14.3,9.5L13.6,10.2L13,10.8L12.2,11L11.2,10.9L10.4,10.6L9.4,10.3L8.8,11.1ZM9.6,14L9,14.6L8.7,15.4L8.3,14.6L8.1,13.8L7.7,13L8.3,12.4L8.9,11.8L9,12.6L9.8,13L10.6,12.8L10.2,13.5ZM10,10.1L9.1,9.8L8.2,9.5L6.7,9.4L5.9,9.8L4.9,9.9L5.4,10.9L6.2,10.5L7,10.8L7.9,10.9L8.8,10.9L9.6,10.4ZM13.8,10L12.7,10L11.9,9.8L10.9,10L10,10.1L10.8,10.6L11.6,10.9L12.5,11L13.4,10.6ZM5.2,13.2L4.4,12.7L3.4,12.4L3.5,13.3L4,14.1L5,14L5.8,13.6ZM4.4,11.3L4.6,12.2L5.3,12.8L6.4,13.2L6.5,12L5.7,11.6L4.8,11.4ZM8.6,11.8L7.7,12L6.9,12.6L7.4,13.4L8,12.7L8.5,12ZM10.6,13.6L11,14.4L11.6,13.8L11.4,12.9L10.7,13.6ZM7.8,11.2L7,10.8L6.2,10.5L6.7,11.3L7.7,11.1ZM8.3,11.6L7.4,11.6L6.6,11.8L6.9,12.6L7.6,12.2ZM11.7,16.2L11,15.7L11.6,16.6L12.4,17.2L11.9,16.3ZM12,14.9L12.1,14.1L11.4,14.5L11.4,15.4ZM4.2,11.1L3.2,11L2.3,11.2L3.1,11.7L4.1,11.6ZM6.6,11.8L6.4,11L5.5,11L6.3,11.6ZM12.6,14.5L12.6,13.7L12.6,14.5ZM15.9,12L16.9,11.8L15.8,11.9ZM13.9,15.9L13.1,16.3L14.1,16.3ZM16.9,16.8L16,16.8L16.7,17.4ZM4.4,11.6L3.6,12.1L4.4,12.7L4.6,11.8ZM5.4,14L4.5,14.2L5.4,14.4ZM5.9,13.2L5.4,14L6.2,13.8ZM11.9,13.5L12.3,14.4L12,13.6ZM6,6.8L7.5,6.5L6.6,6.5ZM9,11L8.1,10.9L9,11ZM10.1,12.8L9.2,12.5L10,13Z',
  africa: 'M5.9,5.4L7.6,6.4L8.4,7L9.3,6.5L10.6,5.8L9.9,5.1L9.9,3.9L9.4,3.1L9.7,2L8.7,2.1L7.6,2.2L6.6,2.6L6.9,3.4L6,3.8L5.1,4.1L5.9,5.4ZM12.4,11.3L12.3,12.2L11.8,13.3L11,13.7L11.8,13.9L12.6,14.5L13.5,15.2L14.3,15.4L15.2,15.8L15.2,14.9L15.4,13.6L15.5,12.7L16,11.7L15.5,11L14.6,10.9L13.8,11L12.7,10.9ZM3.8,8.2L4.3,9L5,9.5L5.8,9L6.5,8.4L7.3,8.2L8.2,8L8.4,7L7.6,6.4L6.6,5.8L5.4,5.4L5.5,6.2L5.7,7.7L4.7,8ZM2.5,6.4L3.4,5.8L3.9,5.1L4.8,4.8L5.7,4.1L6.5,3.5L6.8,2.6L5.8,2.3L5,3L4.6,3.9L3.7,4.6L3.1,5.4L2.5,6.4ZM13.6,9.3L14.6,9.7L15.6,9.5L16.5,9.1L17.3,8.8L17.5,7.8L17.6,6.8L16.7,6.2L15.1,6.2L14.2,6.2L13.9,7.9L13.4,8.8ZM10.5,3.1L9.9,3.9L10,4.9L10.6,5.8L11.4,5.9L12.6,6.2L13.9,6.9L14.2,5.3L14.2,4.2L13.7,3.3L12.8,3.5L11.7,3.6L11,3.2ZM12.8,19.2L12.8,20.2L12,20.1L12.3,21.1L12.8,22L13.8,21.8L15,21.5L15.7,20.9L16.4,19.8L16,18.8L15.1,18.6L14.5,19.2L13.6,19.5ZM8.3,9.1L9,8.5L9.9,8.7L10.8,8.6L11.6,7.6L11.7,6.6L11,5.9L10,6.1L8.9,6.9L8.4,7.7L7.6,8.1L7.8,8.9ZM16.2,19.8L17,19.2L16.9,18L17.6,17.3L18.5,16.6L18.5,15.2L17.7,15.6L16.8,15.7L17.2,16.8L16.5,16.2L15.7,16.5L16.4,17L16.4,17.8L16,18.5L16.1,19.5ZM16.7,9.7L17,10.8L17.9,11.3L18.9,11.2L19.8,10.9L20.6,10.1L19.5,9.8L18.9,9.1L18.4,8.3L17.4,8.3L17,9.2ZM11.2,8.7L11.6,9.5L12.4,10.1L13.3,9.5L13.4,8.5L13.9,6.9L12.6,6.2L11.7,5.8L11.7,6.6L11.6,7.6L11,8.3ZM11.8,20.3L12.8,20.2L12.8,19.2L13.1,17.4L14,17.3L13,17.3L11.8,17.2L10.8,17.1L11,18.1L11.3,19L11.5,19.9ZM4.8,4.7L3.9,5.1L3.6,5.9L2.5,6.4L2.8,7.3L3.8,8.2L5.7,8L5.6,6.9L5.4,5.4L4.8,4.7ZM13.9,15.3L13.4,14.7L12.1,14.5L10.9,13.9L10.9,14.8L11.1,15.7L10.5,16.7L11.8,17.2L13,17.3L13.4,15.9ZM20.6,10.1L19.8,10.9L18.9,11.2L18.7,12.6L19.7,11.9L20.6,11.1L21.1,10.1L21.5,9.1L20.6,10.1ZM16.4,14.9L17.7,15.6L18.5,15.2L18.2,14.2L17.8,13.3L16.7,12.6L15.8,12.6L15.6,13.5L15.7,14.4L16.4,14.9ZM17,4.1L16.2,3.7L14.9,3.6L14.2,4.2L14.2,5.3L14.2,6.2L15.1,6.2L16.5,6.2L17.5,6.2L16.7,4.9ZM8.3,9.1L8,10.1L8.7,10.7L9.6,11L10.2,10.4L10.8,9.7L11.3,8.9L10.4,8.6L9.4,8.6L8.5,8.5ZM16.4,14.9L15.3,14.7L15.2,15.6L14.3,15.6L13.4,15.9L13.4,16.8L14.3,17.3L15.3,16.9L16.5,16.2L16.6,15.3ZM13.6,9.3L12.9,9.8L11.9,10.2L11.3,10.8L11.8,11.7L12.5,11.1L13.5,11.2L14.4,10.8L14,9.9Z',
  europe: 'M15.9,7.2L17.5,7.3L18.6,7.1L17.2,6.6L16.1,6.8L13.9,7.8L13.1,8.6L12.3,8.9L11.4,9.3L11.1,10.2L12,10.6L12.9,10.3L13.2,9L14,8.4L15.2,7.4ZM15.9,7.2L14.5,7.7L13.8,8.6L13.3,9.7L13,10.5L13.6,11.4L14.4,11.2L14.8,10.4L14.8,9.5L15.5,8.9L16.5,8.2L15.9,7.2ZM19.4,12.5L18.3,12.7L17.1,12.5L16.6,13.3L17.4,13.8L18.6,13.8L18.7,14.6L19.6,14.3L20.6,14.6L21.4,14L22,13.4L21.2,13L20,12.4ZM18.5,7.2L17.6,7L16.5,7.3L17,8.2L16.2,9L16.6,9.9L18.2,9.8L19.2,9.2L18.7,8.5L18.4,7.4ZM10.3,12.8L9.5,13.3L8.6,13.5L9.2,14.4L9,15.2L10,15.4L11.4,15.3L11.7,14.4L12.1,13.4L10.4,12.9ZM11.7,14.4L12.7,15L13.6,15.9L14.4,16.2L13.9,15.4L13.4,14.5L12.1,14.3ZM9,15.2L8,15.2L7,15.1L7.6,15.7L7.2,17.1L8.1,17.3L9,17.1L9.8,15.9L9,15.2ZM13.8,13.5L14.1,12.3L13.4,11.7L12.5,11.6L11.8,12.1L11.4,12.9L12.1,13.4L13.5,13.9ZM8.7,12.6L9.6,12.9L9.3,11.7L8.6,11.2L8,10.4L7.8,11.3L8.6,11.9L7.9,12.5ZM15.4,13.3L16.3,13.3L16.9,12.7L16.6,11.8L15.6,11.7L14.6,11.8L14.1,12.9L15.4,13.3ZM16.6,13.8L15.8,14.3L16.6,14.9L17.9,14.9L18.7,14.6L17.8,13.7L16.6,13.8ZM16.9,12.7L18.3,12.7L19.4,12.5L19.1,11.4L18.3,11.2L17.5,11.8L16.9,12.7ZM5,8L4.1,8.2L2.9,8.2L2,8.3L3.2,8.9L5,8.6ZM16,16L16.2,17L16.9,16.1L17.8,15.8L16.6,15.8ZM14.8,13.6L13.8,13.5L12.7,14L13.8,14.2L14.9,13.7ZM14.7,14.2L13.7,14.5L14.5,15.2L15.4,14.7L14.7,14.2ZM16.6,13.8L15.7,13.7L14.9,13.7L15.8,14.3L16.6,13.8ZM17.7,15.7L18.4,15.1L17.4,15.1L16.5,15L17.1,15.8ZM18,10.8L17.1,10.7L16.1,11L17.5,11.2ZM7.2,17.1L7.4,16.2L6.6,16.6ZM15.8,14.3L15.5,15.1L16.5,15.5L16,14.5ZM14.1,12.9L14.8,13.6L14.1,12.9ZM7.3,11.5L6.4,12.1L7.2,12.5L7.3,11.5ZM17.8,11.4L16.4,11.1L16.8,11.9L17.8,11.4ZM15,15.3L14.4,14.6L15,15.3ZM16.5,13.4L15.4,13.3L16.4,13.6Z',
  'north-america': 'M7.8,11.5L8.8,11.5L9.9,11.5L10.9,11.5L11.8,11.7L12.7,11.9L13.4,12.3L14.2,11.9L15,11.4L16,11.3L15.6,10.4L14.7,10.3L13.6,9.8L13.5,10.8L12.6,10.7L11.7,10.5L11.9,9.7L12.8,9.3L12,9.1L11.1,8.8L10.1,9.1L9.1,9.2L8,8.9L7,8.9L5.9,9L5.5,10.1L6.4,10.3L7.1,11L7.8,11.5ZM18.3,9.5L19.2,9.2L20.1,9L20.9,8.4L21,7.5L22,7.4L20.8,7.4L19.3,7.1L17.5,7.2L15.7,7.3L14.2,7.8L15.4,8L16.3,8.3L17,8.9L17.2,9.9L18.2,9.8ZM7.8,11.5L7.6,12.5L8.1,13.3L9.3,13.8L10.1,14L10.9,14.5L11.7,14L12.6,14L13.4,13.6L14,12.7L14.7,12.1L13.7,12.2L12.7,11.9L11.8,11.7L10.9,11.5L9.9,11.5L8.8,11.5L7.8,11.5ZM5.5,8.9L4.4,8.8L3.4,8.7L2.5,9L2.2,9.9L3.2,10.3L4.1,10.2L5.1,10.1L6,10.4L6.9,10.7L6.2,10.2L5.5,9.6ZM11.1,14.5L10.4,14L9.3,13.8L9.4,14.8L8.8,13.9L9.5,14.5L10.1,15.3L10.8,15.7L11.7,15.9L12.3,15.3L11.4,15.5L11,14.7ZM14.2,9.3L15,9.9L15.7,9.3L14.8,9L13.9,8.6L13.1,8.4L12.1,8.4L13.1,8.8L14.2,9.1ZM15.7,7.3L14.6,7.2L13.3,7.2L11.8,7.4L12.7,7.7L13.5,8L14.4,7.6L15.7,7.3ZM10.6,8.9L9.8,8.4L8.8,8.4L9.6,9L10.5,9ZM14.9,12L13.9,12.1L14.8,11.8ZM13.3,8.2L12.5,8.2L11.2,8L12.3,8.3L13.3,8.2ZM8.7,8.4L7.5,8.3L8.7,8.4ZM11.1,7.6L12.1,7.8L11.3,7.4ZM13.9,15.3L13,14.8L13.9,15.3ZM16.8,11.7L15.9,11.7L16.8,11.7ZM10,8.1L9.1,8.1L10,8.1Z',
  'south-america': 'M12.1,14.5L13,14.9L13.9,14.8L14.7,14.1L14.8,13.2L15.8,12.6L16.7,12.4L17.4,11.4L17.6,10.3L17.7,9.4L18.3,8.7L18.8,8L18.3,7.2L17.3,6.5L16.3,6.4L15.4,5.9L14.2,6.2L14.4,5.3L14,4.5L13.1,5L12.3,5.1L11.4,4.9L10.6,4.5L9.9,5.3L9,5.2L8.7,6L8.5,6.9L7.6,7.2L7.4,8.1L8.3,8.5L9.1,8.8L10,9.2L10.8,9.5L11.4,10.4L12.1,11L12,12.1L12.8,12.7L13.2,13.6L12.5,14.2ZM9.3,12.4L8.9,13.4L8.5,14.3L8.5,15.5L8.1,16.4L7.9,17.6L8,18.6L7.7,19.7L7.6,20.6L8.5,20.9L9.1,20.3L9.7,19.5L9.9,18.5L10,17.6L10.8,17.1L11.7,17L12.4,16.5L11.8,15.6L12.1,14.5L12.9,13.8L11.8,13.6L11.4,12.7L10.6,12.2L9.7,12.2ZM8.6,10.8L8.5,12L8.3,12.9L8.2,13.8L8,14.7L7.9,15.7L7.4,16.6L7.3,17.7L7.5,18.6L6.8,19.4L7.2,20.6L7.8,21.3L8.7,21L7.8,20.8L7.8,19.8L8.1,19L7.9,17.9L8.2,17L8.4,15.8L8.3,14.9L8.6,14L8.9,12.9L9,11.9L8.7,11ZM8.6,10.8L8.8,9.8L8.6,8.9L7.8,8.4L7.4,7.7L8,7L7.4,6L6.5,6.4L5.8,7.1L5.8,8.1L6.3,9L7,10.2L8,10.7ZM5.9,5.2L6.7,5.6L7.4,6L8.2,6.3L8.5,5.2L9.4,5.3L9.1,4.3L8.5,3.6L7.6,2.9L8.1,2.2L7.3,2.3L6.5,3.1L6.4,4L6.2,4.9ZM8.6,10.8L9,11.9L10.1,12.2L10.9,11.4L12,11.5L11.9,10.5L11.3,9.7L10.3,9.3L9.9,8.5L8.9,8.9L8.8,9.8L8.6,10.8ZM11.4,3.1L10.6,2.6L9.7,2.6L8.8,2.3L8,3L8.6,3.9L9.3,4.7L9.9,5.3L10.2,4.5L11.2,4.2L11.5,3.2ZM10.6,12.2L11.4,12.7L11.8,13.6L13,13.4L12.6,12.2L12,11.6L10.9,11.4ZM12.5,5.1L12.1,4.2L11.7,3.3L11,3.9L11.4,4.9L12.3,5.1ZM5.9,5.2L5.3,6.1L5.8,7.1L6.5,6.4L6.7,5.6L5.9,5.2ZM12.1,14.5L11.9,15.6L12.9,15.9L13,14.9L12.1,14.5ZM13,5L13.1,4.1L12.2,4.1L12.4,5.1Z',
  oceania: 'M7.6,12.9L8.4,13.2L9.3,13.5L10,14.2L10.6,14.9L11.7,14.8L12.7,14.8L13.7,13.3L14.3,12L14.2,11.1L13.5,10.4L13,9.6L12.1,9L11.8,8.2L11.2,7.4L11,6.5L10.6,7.4L10.4,8.5L9.5,8.2L8.7,7.7L9.1,6.9L8,6.8L7.1,7.1L6.2,7.4L5.4,7.9L4.7,8.8L3.5,9.4L2.6,9.8L2,10.6L2.2,11.5L2.5,12.4L2.7,13.4L3.4,13.9L4.5,13.5L5.9,13L6.8,12.9ZM20.2,16.4L19.3,16.5L18.5,16.9L19.2,17.4L19.7,16.7ZM21.5,15.3L21.1,14.5L20.3,14L20.8,14.7L20.7,15.8L21.5,15.3ZM12.6,16.4L11.6,15.6L12,16.5Z',
  antarctica: 'M10,10.4L9.3,11L8.3,11.2L7.9,9.9L7.1,9.3L6,9L5.2,8.5L5.9,9.4L6.8,9.8L6.8,11L6.7,11.9L6.8,12.9L7.6,13.6L8,14.7L8.6,15.5L9.5,15.7L10.6,15.6L10.5,14.7L11.5,13.8L12,12.9L12,12L12,12.9L12.2,13.9L13,14.8L13.2,15.9L13.4,16.9L12.9,17.7L13.9,17.7L14.8,18.1L15.8,17.7L16.7,17.7L17.7,16.9L18.2,15.9L19.1,15L19.4,13.8L19.4,12.5L18.8,10.7L17.8,10.1L18.6,9.6L18.2,8.3L18,7.3L16.7,6.9L15.7,6.8L14.7,6.6L13.8,6L12.3,6L11.4,6.1L10.7,6.8L10.4,7.7L9.8,8.7L10.5,9.3L10.1,10.2Z',
};

const ContinentIcon: React.FC<{ id: string; color: string }> = ({ id, color }) => {
  const d = CONTINENT_PATHS[id];
  if (!d) return <Globe size={14} style={{ color }} />;
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} fill={color} fillOpacity="0.22" stroke={color} strokeWidth="0.9" strokeLinejoin="round" />
    </svg>
  );
};

const CountryFlagIcon: React.FC<{ code: string; isLight: boolean }> = ({ code, isLight }) => {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span
        style={{
          fontFamily: 'var(--font-mono)',
          fontSize: '9px',
          fontWeight: 700,
          letterSpacing: '0.03em',
          color: isLight ? '#5E5D59' : '#94A3B8',
        }}
      >
        {code.toUpperCase()}
      </span>
    );
  }
  return (
    <img
      src={`https://flagcdn.com/w40/${code.toLowerCase()}.png`}
      alt=""
      loading="lazy"
      onError={() => setFailed(true)}
      style={{
        width: '18px',
        height: '13px',
        objectFit: 'cover',
        borderRadius: '2px',
        display: 'block',
        boxShadow: isLight ? '0 0 0 1px rgba(31,30,29,0.12)' : '0 0 0 1px rgba(255,255,255,0.12)',
      }}
    />
  );
};

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectCountry: (code: string, name: string) => void;
  onSelectView: (view: TheaterView) => void;
  onCenterMap: (coords: [number, number], zoom?: number) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onToggleLayer: (layer: LayerKey) => void;
}

interface PaletteItem {
  id: string;
  title: string;
  subtitle: string;
  category: 'Country' | 'Conflict' | 'Hotspot' | 'Action' | 'Theater';
  searchText: string;
  titleLower: string;
  icon: React.ReactNode;
  action: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  isOpen,
  onClose,
  onSelectCountry,
  onSelectView,
  onCenterMap,
  theme,
  onToggleTheme,
}) => {
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [resultsReady, setResultsReady] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const isLight = theme === 'light';

  // Paint shell + focused input first, then render results on the next frame
  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
      setResultsReady(false);
      const id = requestAnimationFrame(() => {
        inputRef.current?.focus();
        setResultsReady(true);
      });
      return () => cancelAnimationFrame(id);
    }
    setResultsReady(false);
  }, [isOpen]);

  // Build searchable items with pre-lowercased fields for instant filtering
  const items: PaletteItem[] = useMemo(() => {
    const list: PaletteItem[] = [];

    const theaters: { id: TheaterView; name: string }[] = [
      { id: 'global', name: 'Global Command View' },
      { id: 'asia', name: 'Asia Continental Theater' },
      { id: 'africa', name: 'Africa Continental Theater' },
      { id: 'europe', name: 'Europe Continental Theater' },
      { id: 'north-america', name: 'North America Continental Theater' },
      { id: 'south-america', name: 'South America Continental Theater' },
      { id: 'oceania', name: 'Oceania Continental Theater' },
      { id: 'antarctica', name: 'Antarctica Polar Theater' },
    ];

    const accentColor = isLight ? '#A6492A' : '#60A5FA';

    const hotspotIconMap: Record<string, React.ReactNode> = {
      taiwan_strait: <Anchor size={14} style={{ color: isLight ? '#B91C1C' : '#F87171' }} />,
      strait_of_hormuz: <Ship size={14} style={{ color: isLight ? '#C2410C' : '#FB923C' }} />,
      red_sea_bab_el_mandeb: <Anchor size={14} style={{ color: isLight ? '#B45309' : '#FBBF24' }} />,
      eastern_ladakh_lac: <Crosshair size={14} style={{ color: isLight ? '#B91C1C' : '#F87171' }} />,
      south_china_sea: <Ship size={14} style={{ color: isLight ? '#0E7490' : '#22D3EE' }} />,
      korean_dmz: <Crosshair size={14} style={{ color: isLight ? '#B91C1C' : '#F87171' }} />,
      zaporizhzhia_npp: <Radiation size={14} style={{ color: isLight ? '#A16207' : '#FACC15' }} />,
      golan_lebanon_border: <Flame size={14} style={{ color: isLight ? '#C2410C' : '#FB923C' }} />,
      suwalki_gap: <Crosshair size={14} style={{ color: isLight ? '#B45309' : '#F59E0B' }} />,
      malacca_andaman_chokepoint: <Ship size={14} style={{ color: isLight ? '#0E7490' : '#22D3EE' }} />,
      sahel_burkina_mali_niger: <Flame size={14} style={{ color: isLight ? '#B45309' : '#F59E0B' }} />,
      baltic_critical_infra: <Cable size={14} style={{ color: accentColor }} />,
    };

    theaters.forEach((th) => {
      const subtitle = 'Theater preset camera';
      list.push({
        id: `theater_${th.id}`,
        title: th.name,
        subtitle,
        category: 'Theater',
        titleLower: th.name.toLowerCase(),
        searchText: `${th.name} ${subtitle} theater`.toLowerCase(),
        icon:
          th.id === 'global' ? (
            <Globe size={15} style={{ color: accentColor }} />
          ) : (
            <ContinentIcon id={th.id} color={accentColor} />
          ),
        action: () => {
          onSelectView(th.id);
          onClose();
        },
      });
    });

    list.push({
      id: 'action_theme',
      title: `Switch to ${theme === 'dark' ? 'Light' : 'Dark'} Mode`,
      subtitle: `Current theme: ${theme === 'dark' ? 'Dark' : 'Light'}`,
      category: 'Action',
      titleLower: `switch to ${theme === 'dark' ? 'light' : 'dark'} mode`,
      searchText: `toggle switch theme ${theme === 'dark' ? 'light' : 'dark'} mode appearance`,
      icon:
        theme === 'dark' ? (
          <Sun size={14} style={{ color: '#FBBF24' }} />
        ) : (
          <Moon size={14} style={{ color: '#5E5D59' }} />
        ),
      action: () => {
        onToggleTheme();
        onClose();
      },
    });

    Object.values(COUNTRY_INTEL_DATABASE).forEach((c: CountryIntelDetails) => {
      const title = `${c.name} (${c.code})`;
      const subtitle = `${c.capital} · CII ${c.ciiScore}/100 (${c.ciiRiskLevel})`;
      list.push({
        id: `country_${c.code}`,
        title,
        subtitle,
        category: 'Country',
        titleLower: c.name.toLowerCase(),
        searchText: `${c.name} ${c.code} ${c.capital} country dossier`.toLowerCase(),
        icon: <CountryFlagIcon code={c.code} isLight={isLight} />,
        action: () => {
          onSelectCountry(c.code, c.name);
          if (c.bounds) {
            const centerLon = (c.bounds[0] + c.bounds[2]) / 2;
            const centerLat = (c.bounds[1] + c.bounds[3]) / 2;
            onCenterMap([centerLon, centerLat], 4.5);
          }
          onClose();
        },
      });
    });

    INTEL_HOTSPOTS.forEach((hs) => {
      const subtitle = `Level ${hs.escalationScore}/5 flashpoint · ${hs.escalationTrend}`;
      list.push({
        id: `hotspot_${hs.id}`,
        title: hs.name,
        subtitle,
        category: 'Hotspot',
        titleLower: hs.name.toLowerCase(),
        searchText: `${hs.name} ${subtitle} hotspot`.toLowerCase(),
        icon: hotspotIconMap[hs.id] || <Flame size={14} style={{ color: isLight ? '#B45309' : '#F59E0B' }} />,
        action: () => {
          onCenterMap(hs.coordinates, 6.5);
          onClose();
        },
      });
    });

    return list;
  }, [theme, isLight, onSelectView, onClose, onToggleTheme, onSelectCountry, onCenterMap]);

  // Ranked instant search: prefix matches first, then contains (deferred for smooth typing)
  const filtered = useMemo(() => {
    if (!resultsReady) return [];
    const q = deferredQuery.trim().toLowerCase();
    if (!q) return items.slice(0, 12);
    const prefix: PaletteItem[] = [];
    const other: PaletteItem[] = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.titleLower.startsWith(q)) {
        prefix.push(it);
      } else if (it.searchText.includes(q)) {
        other.push(it);
      }
      if (prefix.length >= 15) break;
    }
    return prefix.concat(other).slice(0, 15);
  }, [items, deferredQuery, resultsReady]);

  // Keyboard navigation + auto-scroll active item into view
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => {
          const next = (prev + 1) % Math.max(1, filtered.length);
          itemRefs.current[next]?.scrollIntoView({ block: 'nearest' });
          return next;
        });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) => {
          const next = (prev - 1 + Math.max(1, filtered.length)) % Math.max(1, filtered.length);
          itemRefs.current[next]?.scrollIntoView({ block: 'nearest' });
          return next;
        });
      } else if (e.key === 'Enter') {
        e.preventDefault();
        filtered[selectedIndex]?.action();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, filtered, selectedIndex, onClose]);

  if (!isOpen) return null;

  const ui = isLight
    ? {
        backdrop: 'rgba(31, 30, 29, 0.35)',
        panel: '#FFFFFF',
        panelBorder: '#E8E6DC',
        shadow: '0 24px 64px -16px rgba(31, 30, 29, 0.22), 0 0 0 1px rgba(31, 30, 29, 0.04)',
        headerBg: '#FFFFFF',
        divider: '#E8E6DC',
        text: '#1F1E1D',
        muted: '#5E5D59',
        faint: '#75746E',
        accent: '#A6492A',
        rowActive: '#F5F4ED',
        rowActiveBorder: '#D6D3C6',
        iconBox: '#FAF9F5',
        badgeBg: '#FAF9F5',
        footerBg: '#FAF9F5',
        kbdBg: '#F5F4ED',
      }
    : {
        backdrop: 'rgba(5, 7, 11, 0.62)',
        panel: '#0F1218',
        panelBorder: 'rgba(255, 255, 255, 0.10)',
        shadow: '0 28px 80px -20px rgba(0, 0, 0, 0.85), 0 0 0 1px rgba(255, 255, 255, 0.04)',
        headerBg: '#0F1218',
        divider: 'rgba(255, 255, 255, 0.08)',
        text: '#F1F5F9',
        muted: '#94A3B8',
        faint: '#64748B',
        accent: '#60A5FA',
        rowActive: 'rgba(255, 255, 255, 0.06)',
        rowActiveBorder: 'rgba(255, 255, 255, 0.10)',
        iconBox: '#151922',
        badgeBg: 'rgba(255, 255, 255, 0.04)',
        footerBg: '#0B0E14',
        kbdBg: 'rgba(255, 255, 255, 0.06)',
      };

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1200,
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        paddingTop: '11vh',
        paddingLeft: '16px',
        paddingRight: '16px',
        backgroundColor: ui.backdrop,
        userSelect: 'none',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search countries, hotspots, theaters, and commands"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '600px',
          backgroundColor: ui.panel,
          border: `1px solid ${ui.panelBorder}`,
          borderRadius: '14px',
          boxShadow: ui.shadow,
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          color: ui.text,
        }}
      >
        {/* Search Input Row */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            padding: '14px 16px',
            borderBottom: `1px solid ${ui.divider}`,
            backgroundColor: ui.headerBg,
          }}
        >
          <Search size={16} style={{ color: ui.faint, flexShrink: 0 }} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            placeholder="Search countries, hotspots, theaters, or commands…"
            style={{
              flex: 1,
              minWidth: 0,
              background: 'transparent',
              border: 'none',
              outline: 'none',
              fontSize: '14px',
              color: ui.text,
              fontFamily: 'var(--font-sans)',
            }}
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setSelectedIndex(0);
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '4px',
                borderRadius: '6px',
                color: ui.faint,
                cursor: 'pointer',
                background: 'transparent',
                border: 'none',
              }}
            >
              <X size={14} />
            </button>
          )}
          <kbd
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: '10px',
              fontWeight: 600,
              padding: '3px 7px',
              borderRadius: '5px',
              backgroundColor: ui.kbdBg,
              border: `1px solid ${ui.divider}`,
              color: ui.faint,
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
          >
            ESC
          </kbd>
        </div>

        {/* Results */}
        <div
          style={{
            maxHeight: '360px',
            overflowY: 'auto',
            padding: '8px',
            display: 'flex',
            flexDirection: 'column',
            gap: '2px',
          }}
        >
          {!resultsReady ? (
            <div style={{ padding: '16px', fontSize: '12px', fontFamily: 'var(--font-mono)', color: ui.faint }}>
              Loading…
            </div>
          ) : filtered.length === 0 ? (
            <div
              style={{
                padding: '40px 16px',
                textAlign: 'center',
                fontSize: '12px',
                fontFamily: 'var(--font-mono)',
                color: ui.faint,
              }}
            >
              No matching countries, hotspots, or commands.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const isSelected = idx === selectedIndex;
              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  type="button"
                  onClick={() => item.action()}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                    padding: '9px 10px',
                    borderRadius: '9px',
                    border: `1px solid ${isSelected ? ui.rowActiveBorder : 'transparent'}`,
                    backgroundColor: isSelected ? ui.rowActive : 'transparent',
                    cursor: 'pointer',
                    textAlign: 'left',
                    transition: 'background-color 80ms ease',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '11px', minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        width: '30px',
                        height: '30px',
                        borderRadius: '8px',
                        backgroundColor: ui.iconBox,
                        border: `1px solid ${ui.divider}`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {item.icon}
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div
                        style={{
                          fontSize: '13px',
                          fontWeight: 500,
                          color: ui.text,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {item.title}
                      </div>
                      <div
                        style={{
                          fontSize: '11.5px',
                          color: ui.muted,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {item.subtitle}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                    <span
                      style={{
                        fontFamily: 'var(--font-mono)',
                        fontSize: '9.5px',
                        fontWeight: 600,
                        letterSpacing: '0.04em',
                        textTransform: 'uppercase',
                        padding: '2px 6px',
                        borderRadius: '5px',
                        backgroundColor: ui.badgeBg,
                        border: `1px solid ${ui.divider}`,
                        color: ui.muted,
                      }}
                    >
                      {item.category}
                    </span>
                    <ChevronRight
                      size={13}
                      style={{ color: isSelected ? ui.accent : ui.faint, flexShrink: 0 }}
                    />
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '9px 16px',
            borderTop: `1px solid ${ui.divider}`,
            backgroundColor: ui.footerBg,
            fontFamily: 'var(--font-mono)',
            fontSize: '10.5px',
            color: ui.faint,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <span>↑↓ Navigate</span>
            <span>↵ Open</span>
            <span>ESC Close</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', color: ui.accent }}>
            <Command size={11} />
            <span>Navigator</span>
          </div>
        </div>
      </div>
    </div>
  );
};
