import React, { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Compass, Crosshair, Hexagon, Undo2, Check, X } from 'lucide-react';
import {
  LayerKey,
  MapFeatureItem,
  IntelHotspot,
  ConflictZoneFeature,
  StrategicFeature,
  ThemeMode
} from '../types';
import { INDIA_OFFICIAL_BOUNDARY } from '../data/indiaOfficialBoundary';
import { ADIZ_ZONES } from '../data/adizZones';
import { FORTIFIED_BORDERS } from '../data/fortifiedBorders';
import { getFlagEmoji } from '../data/countryIntel';
import { getLayerColor, getHotspotEscalationColor } from '../utils/categoryColors';
import { buildGeodesicCircleRings, clampLat, normalizeLon } from '../lib/geoAnalysis';
import { useZoneMapLayer } from './zones/useZoneMapLayer';
import type { ZoneShape } from '../lib/geofence';
import type { DrawMode } from '../lib/zoneDrawing';
import type { SavedZone } from '../services/zones';

const EMPTY_ZONES: SavedZone[] = [];


interface MapComponentProps {
  center: [number, number]; // [lon, lat]
  zoom: number;
  activeLayers: Record<LayerKey, boolean>;
  hotspots: IntelHotspot[];
  conflicts: ConflictZoneFeature[];
  features: MapFeatureItem[];
  theme?: ThemeMode;
  highlightedPinIds?: string[];
  highlightRadius?: { center: [number, number]; radiusKm: number; label?: string } | null;
  analysisCenter?: [number, number] | null;
  analysisRadiusKm?: number;
  onAnalyzePoint?: (coords: [number, number]) => void;
  chokepoints?: Array<{ id: string; name: string; kindLabel: string; coordinates: [number, number] }>;
  onSelectChokepoint?: (id: string) => void;
  onSelectFeature: (feature: StrategicFeature) => void;
  onSelectCountry?: (country: { code: string; name: string }) => void;
  onViewChange: (center: [number, number], zoom: number) => void;
  onFocusDefault?: () => void;
  /** Draw-a-Zone */
  zones?: SavedZone[];
  zoneDrawMode?: DrawMode | null;
  onZoneDrawn?: (shape: ZoneShape) => void;
  onZoneDrawCancel?: () => void;
  zonesPanelOpen?: boolean;
  onToggleZonesPanel?: () => void;
}

export const MapComponent: React.FC<MapComponentProps> = React.memo(({
  center,
  zoom,
  activeLayers,
  hotspots,
  conflicts,
  features,
  theme = 'dark',
  highlightedPinIds,
  highlightRadius,
  analysisCenter,
  analysisRadiusKm = 250,
  onAnalyzePoint,
  chokepoints,
  onSelectChokepoint,
  onSelectFeature,
  onSelectCountry,
  onViewChange,
  onFocusDefault,
  zones = EMPTY_ZONES,
  zoneDrawMode = null,
  onZoneDrawn,
  onZoneDrawCancel,
  zonesPanelOpen = false,
  onToggleZonesPanel
}) => {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const cameraTargetRef = useRef<{ center: [number, number]; zoom: number } | null>(null);
  const [analyzeMode, setAnalyzeMode] = useState(false);
  const analyzeModeRef = useRef(false);
  analyzeModeRef.current = analyzeMode;
  const lastHoveredCountryRef = useRef<string>('');
  const [mapLoaded, setMapLoaded] = useState(false);
  const [is3D, setIs3D] = useState(false);
  // Draw-a-Zone: while true, every other map click handler stands down.
  const drawingRef = useRef(false);
  const zoneLayer = useZoneMapLayer({
    mapRef,
    mapLoaded,
    zones,
    drawMode: zoneDrawMode,
    drawingRef,
    onDrawn: (shape) => onZoneDrawn?.(shape),
    onCancel: () => onZoneDrawCancel?.()
  });

  // Tactical Warm Light Blueprint / Daylight Cartographic Palette for Light Mode ONLY
  const applyLightModeBasemapStyling = (map: maplibregl.Map) => {
    // Defensive Helper: checks layer existence and layer.type, and catches errors individually
    const safeSetPaint = (
      layerId: string,
      expectedType: 'background' | 'fill' | 'line' | 'symbol' | null,
      property: string,
      value: any
    ) => {
      try {
        const layer = map.getLayer(layerId);
        if (!layer) return;
        if (expectedType && layer.type !== expectedType) {
          console.warn(`[BasemapStyle] Layer "${layerId}" has type "${layer.type}", expected "${expectedType}". Skipping "${property}".`);
          return;
        }
        map.setPaintProperty(layerId, property, value);
      } catch (err) {
        console.warn(`[BasemapStyle] Error setting paint property "${property}" on "${layerId}":`, err);
      }
    };

    const safeSetLayout = (
      layerId: string,
      expectedType: string | null,
      property: string,
      value: any
    ) => {
      try {
        const layer = map.getLayer(layerId);
        if (!layer) return;
        if (expectedType && layer.type !== expectedType) return;
        map.setLayoutProperty(layerId, property, value);
      } catch (err) {
        console.warn(`[BasemapStyle] Error setting layout property "${property}" on "${layerId}":`, err);
      }
    };

    // 1. Land / Background & Built-up Landuse
    try {
      safeSetPaint('background', 'background', 'background-color', '#F3F1EA');
      safeSetPaint('landuse_residential', 'fill', 'fill-color', '#F3F1EA');
      safeSetPaint('building', 'fill', 'fill-color', '#EAE7DC');
      safeSetPaint('building-top', 'fill', 'fill-color', '#E6E3D7');
    } catch (e) {
      console.warn('[BasemapStyle] Group 1 (Background & Buildings) error:', e);
    }

    // 2. Parks & Landcover (FILL LAYERS ONLY)
    try {
      const parkFillLayers = [
        'landcover',
        'park_national_park',
        'park_nature_reserve',
        'landuse'
      ];
      parkFillLayers.forEach((layerId) => {
        safeSetPaint(layerId, 'fill', 'fill-color', '#EAECDD');
      });
      // Park POI label text styling (symbol layer, NOT fill)
      safeSetPaint('poi_park', 'symbol', 'text-color', '#557A60');
      safeSetPaint('poi_park', 'symbol', 'text-halo-color', '#F3F1EA');
      safeSetPaint('poi_park', 'symbol', 'text-halo-width', 1.0);
    } catch (e) {
      console.warn('[BasemapStyle] Group 2 (Parks & Landcover) error:', e);
    }

    // 3. Water & Waterways
    try {
      safeSetPaint('water', 'fill', 'fill-color', '#D4E0E6');
      safeSetPaint('waterway', 'line', 'line-color', '#D4E0E6');
      safeSetLayout('water_shadow', 'fill', 'visibility', 'none');
    } catch (e) {
      console.warn('[BasemapStyle] Group 3 (Water) error:', e);
    }

    // 4. Roads, Bridges, Tunnels, Rails & Aeroways (Hidden or faint #E6E3D7 at low zoom)
    try {
      const roadLineLayers = [
        'tunnel_service_case', 'tunnel_minor_case', 'tunnel_sec_case', 'tunnel_pri_case',
        'tunnel_trunk_case', 'tunnel_mot_case', 'tunnel_path',
        'tunnel_service_fill', 'tunnel_minor_fill', 'tunnel_sec_fill', 'tunnel_pri_fill',
        'tunnel_trunk_fill', 'tunnel_mot_fill', 'tunnel_rail', 'tunnel_rail_dash',
        'road_service_case', 'road_minor_case', 'road_pri_case_ramp', 'road_trunk_case_ramp',
        'road_mot_case_ramp', 'road_sec_case_noramp', 'road_pri_case_noramp',
        'road_trunk_case_noramp', 'road_mot_case_noramp', 'road_path', 'road_path_areas',
        'road_service_fill', 'road_minor_fill', 'road_pri_fill_ramp', 'road_trunk_fill_ramp',
        'road_mot_fill_ramp', 'road_sec_fill_noramp', 'road_pri_fill_noramp',
        'road_trunk_fill_noramp', 'road_mot_fill_noramp',
        'rail', 'rail_dash',
        'bridge_service_case', 'bridge_minor_case', 'bridge_sec_case', 'bridge_pri_case',
        'bridge_trunk_case', 'bridge_mot_case', 'bridge_path',
        'bridge_service_fill', 'bridge_minor_fill', 'bridge_sec_fill', 'bridge_pri_fill',
        'bridge_trunk_fill', 'bridge_mot_fill',
        'aeroway-runway', 'aeroway-taxiway'
      ];
      roadLineLayers.forEach((layerId) => {
        safeSetPaint(layerId, 'line', 'line-color', '#E6E3D7');
        safeSetPaint(layerId, 'line', 'line-opacity', [
          'interpolate', ['linear'], ['zoom'],
          4, 0.0,
          7, 0.45,
          12, 0.95
        ]);
      });
    } catch (e) {
      console.warn('[BasemapStyle] Group 4 (Roads) error:', e);
    }

    // 5. Country Boundaries (#9C968A, width 0.8 low zoom to 1.3 z5+)
    try {
      safeSetPaint('boundary_country_inner', 'line', 'line-color', '#9C968A');
      safeSetPaint('boundary_country_inner', 'line', 'line-width', [
        'interpolate', ['linear'], ['zoom'],
        2, 0.8,
        5, 1.3
      ]);
      safeSetLayout('boundary_country_outline', 'line', 'visibility', 'none');
    } catch (e) {
      console.warn('[BasemapStyle] Group 5 (Country Boundaries) error:', e);
    }

    // 6. Other / Disputed Boundaries (dashed #B0A99B, width 0.5)
    try {
      safeSetPaint('boundary_county', 'line', 'line-color', '#B0A99B');
      safeSetPaint('boundary_county', 'line', 'line-dasharray', [3, 2]);
      safeSetPaint('boundary_county', 'line', 'line-width', 0.5);
    } catch (e) {
      console.warn('[BasemapStyle] Group 6 (County/Disputed Boundaries) error:', e);
    }

    // 7. Admin-1 / State Boundaries (#D3CEBF, width 0.5, visible from zoom 4 only)
    try {
      safeSetPaint('boundary_state', 'line', 'line-color', '#D3CEBF');
      safeSetPaint('boundary_state', 'line', 'line-width', 0.5);
      safeSetLayout('boundary_state', 'line', 'visibility', 'visible');
    } catch (e) {
      console.warn('[BasemapStyle] Group 7 (State Boundaries) error:', e);
    }

    // 8. Country & Continent Labels (#6F6A5E with 1.5px halo #F3F1EA)
    try {
      const countryLabelLayers = ['place_country_1', 'place_country_2', 'place_continent'];
      countryLabelLayers.forEach((layerId) => {
        safeSetPaint(layerId, 'symbol', 'text-color', '#6F6A5E');
        safeSetPaint(layerId, 'symbol', 'text-halo-color', '#F3F1EA');
        safeSetPaint(layerId, 'symbol', 'text-halo-width', 1.5);
      });
      safeSetPaint('place_state', 'symbol', 'text-color', '#75746E');
      safeSetPaint('place_state', 'symbol', 'text-halo-color', '#F3F1EA');
      safeSetPaint('place_state', 'symbol', 'text-halo-width', 1.5);
    } catch (e) {
      console.warn('[BasemapStyle] Group 8 (Country Labels) error:', e);
    }

    // 9. City & Settlement Labels (#4A463E with 1.5px halo #F3F1EA)
    try {
      const cityLabelLayers = [
        'place_city_r6', 'place_city_r5', 'place_city_dot_r7', 'place_city_dot_r4',
        'place_city_dot_r2', 'place_city_dot_z7', 'place_capital_dot_z7',
        'place_town', 'place_villages', 'place_suburbs', 'place_hamlet'
      ];
      cityLabelLayers.forEach((layerId) => {
        safeSetPaint(layerId, 'symbol', 'text-color', '#4A463E');
        safeSetPaint(layerId, 'symbol', 'text-halo-color', '#F3F1EA');
        safeSetPaint(layerId, 'symbol', 'text-halo-width', 1.5);
        safeSetPaint(layerId, 'symbol', 'icon-color', '#4A463E');
      });
    } catch (e) {
      console.warn('[BasemapStyle] Group 9 (City Labels) error:', e);
    }

    // 10. Water Labels (#7F9AA6 italic, halo #D4E0E6 1.0) & Road Name Labels (#75746E, halo #F3F1EA 1.0)
    try {
      const waterLabelLayers = [
        'watername_ocean', 'watername_sea', 'watername_lake',
        'watername_lake_pois', 'watername_lake_line', 'waterway_label'
      ];
      waterLabelLayers.forEach((layerId) => {
        safeSetPaint(layerId, 'symbol', 'text-color', '#7F9AA6');
        safeSetPaint(layerId, 'symbol', 'text-halo-color', '#D4E0E6');
        safeSetPaint(layerId, 'symbol', 'text-halo-width', 1.0);
      });

      const roadNameLayers = ['roadname_minor', 'roadname_sec', 'roadname_pri', 'roadname_major'];
      roadNameLayers.forEach((layerId) => {
        safeSetPaint(layerId, 'symbol', 'text-color', '#75746E');
        safeSetPaint(layerId, 'symbol', 'text-halo-color', '#F3F1EA');
        safeSetPaint(layerId, 'symbol', 'text-halo-width', 1.0);
      });
    } catch (e) {
      console.warn('[BasemapStyle] Group 10 (Water & Road Labels) error:', e);
    }
  };


  // Initialize Map
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const initialStyle = theme === 'light'
      ? 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json'
      : 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: initialStyle,
      center: center,
      zoom: zoom,
      pitch: 25,
      bearing: 0,
      maxZoom: 18,
      minZoom: 1.5,
      attributionControl: false
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');

    const popup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 12
    });
    popupRef.current = popup;

    map.on('load', () => {
      if (theme === 'light') {
        applyLightModeBasemapStyling(map);
      }
      setMapLoaded(true);
      map.resize();
    });

    const resizeObserver = new ResizeObserver(() => {
      map.resize();
    });
    if (mapContainerRef.current) {
      resizeObserver.observe(mapContainerRef.current);
    }

    map.on('moveend', () => {
      cameraTargetRef.current = null;
      const c = map.getCenter();
      const z = map.getZoom();
      onViewChange([c.lng, c.lat], z);
    });

    mapRef.current = map;

    return () => {
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Center / Zoom sync
  useEffect(() => {
    if (!mapRef.current) return;
    const currentCenter = mapRef.current.getCenter();
    const currentZoom = mapRef.current.getZoom();

    // If camera is already flying to this exact coordinate target, don't interrupt
    if (cameraTargetRef.current) {
      const targetDist = Math.hypot(
        cameraTargetRef.current.center[0] - center[0],
        cameraTargetRef.current.center[1] - center[1]
      );
      const targetZoomDiff = Math.abs(cameraTargetRef.current.zoom - zoom);
      if (targetDist < 0.001 && targetZoomDiff < 0.05) {
        return;
      }
    }

    const dist = Math.hypot(currentCenter.lng - center[0], currentCenter.lat - center[1]);
    const zoomDiff = Math.abs(currentZoom - zoom);

    if (dist > 0.001 || zoomDiff > 0.05) {
      cameraTargetRef.current = { center: [center[0], center[1]], zoom };
      mapRef.current.flyTo({
        center: center,
        zoom: zoom,
        speed: 1.2,
        curve: 1.4,
        essential: true
      });
    }
  }, [center, zoom]);

  // Theme Switching (Carto Dark Matter vs Positron)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const targetStyle = theme === 'light'
      ? 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json'
      : 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';

    setMapLoaded(false);
    map.setStyle(targetStyle);
    map.once('style.load', () => {
      if (theme === 'light') {
        applyLightModeBasemapStyling(map);
      }
      setMapLoaded(true);
    });
  }, [theme]);

  // Floating Control Handlers
  const handleToggle3D = () => {
    if (!mapRef.current) return;
    const nextPitch = is3D ? 0 : 45;
    mapRef.current.easeTo({ pitch: nextPitch, duration: 800 });
    setIs3D(!is3D);
  };

  const handleZoomIn = () => {
    mapRef.current?.zoomIn();
  };

  const handleZoomOut = () => {
    mapRef.current?.zoomOut();
  };

  const handleResetNorth = () => {
    mapRef.current?.resetNorthPitch({ duration: 600 });
    setIs3D(false);
  };

  const handleFocusIndia = (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const map = mapRef.current;
    if (!map) return;

    setIs3D(false);
    popupRef.current?.remove();

    cameraTargetRef.current = { center: [86.35, 25.06], zoom: 3.5 };
    map.flyTo({
      center: [86.35, 25.06],
      zoom: 3.5,
      pitch: 25,
      bearing: 0,
      speed: 1.2,
      curve: 1.4,
      essential: true
    });

    onFocusDefault?.();
    onViewChange([86.35, 25.06], 3.5);
  };

  // Update GeoJSON Sources and Layers
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;

    // Global Interactive Country Boundaries (Every Country Clickable & Hoverable)
    if (!map.getSource('country-boundaries')) {
      map.addSource('country-boundaries', {
        type: 'geojson',
        data: '/data/countries.geojson'
      });

      // Transparent interactive polygon layer to detect clicks and hovers across all nations
      map.addLayer({
        id: 'country-interactive',
        type: 'fill',
        source: 'country-boundaries',
        paint: {
          'fill-color': '#38bdf8',
          'fill-opacity': 0.001
        }
      });

      // Hover fill
      map.addLayer({
        id: 'country-hover-fill',
        type: 'fill',
        source: 'country-boundaries',
        paint: {
          'fill-color': '#38bdf8',
          'fill-opacity': 0.09
        },
        filter: ['==', ['get', 'ISO3166-1-Alpha-2'], '']
      });

      // Hover border highlight
      map.addLayer({
        id: 'country-hover-border',
        type: 'line',
        source: 'country-boundaries',
        paint: {
          'line-color': theme === 'light' ? '#C6613F' : '#38bdf8',
          'line-width': 1.6,
          'line-opacity': 0.85
        },
        filter: ['==', ['get', 'ISO3166-1-Alpha-2'], '']
      });
    }

    const isLight = theme === 'light';

    // Official Sovereign Boundary of India (Survey of India)
    // Depicting Jammu & Kashmir, Ladakh (including PoK, Gilgit-Baltistan & Aksai Chin) as integral sovereign parts of India
    if (!map.getSource('india-soi-source')) {
      map.addSource('india-soi-source', {
        type: 'geojson',
        data: INDIA_OFFICIAL_BOUNDARY
      });

      // Subtle sovereign territory fill
      map.addLayer({
        id: 'india-soi-fill',
        type: 'fill',
        source: 'india-soi-source',
        paint: {
          'fill-color': isLight ? '#2F6F8F' : '#0ea5e9',
          'fill-opacity': isLight ? 0.06 : 0.05
        }
      });

      // Outer boundary glow
      map.addLayer({
        id: 'india-soi-glow',
        type: 'line',
        source: 'india-soi-source',
        paint: {
          'line-color': isLight ? '#2F6F8F' : '#38bdf8',
          'line-width': isLight ? 2 : 5,
          'line-blur': isLight ? 1 : 3,
          'line-opacity': isLight ? 0.15 : 0.6
        }
      });

      // Crisp solid sovereign border line
      map.addLayer({
        id: 'india-soi-line',
        type: 'line',
        source: 'india-soi-source',
        paint: {
          'line-color': isLight ? '#2F6F8F' : '#38bdf8',
          'line-width': isLight ? 1.5 : 2.2,
          'line-opacity': 0.95
        }
      });

      // Official Northern Territory Labels (J&K, Ladakh, Aksai Chin)
      const northernTerritoriesGeoJson: GeoJSON.FeatureCollection = {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [75.1, 33.9] },
            properties: { label: 'JAMMU & KASHMIR' }
          },
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [77.5, 34.2] },
            properties: { label: 'LADAKH' }
          },
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [79.2, 35.1] },
            properties: { label: 'AKSAI CHIN (LADAKH)' }
          },
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [77.1, 35.5] },
            properties: { label: 'SIACHEN GLACIER' }
          }
        ]
      };

      map.addSource('india-territories-source', {
        type: 'geojson',
        data: northernTerritoriesGeoJson
      });

      map.addLayer({
        id: 'india-territories-labels',
        type: 'symbol',
        source: 'india-territories-source',
        minzoom: 3.5,
        layout: {
          'text-field': ['get', 'label'],
          'text-font': ['Open Sans Semibold'],
          'text-size': 11,
          'text-letter-spacing': 0.08,
          'text-transform': 'uppercase'
        },
        paint: {
          'text-color': isLight ? '#2F6F8F' : '#7dd3fc',
          'text-halo-color': isLight ? '#F3F1EA' : '#020617',
          'text-halo-width': isLight ? 1.5 : 2
        }
      });
    }


    // 1. Conflict Polygons Source
    const conflictGeoJson: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: conflicts.map((c) => ({
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: [c.coords]
        },
        properties: {
          id: c.id,
          name: c.name,
          intensity: c.intensity,
          parties: c.parties.join(', '),
          casualties: c.casualties || '',
          description: c.description
        }
      }))
    };

    if (map.getSource('conflicts-source')) {
      (map.getSource('conflicts-source') as maplibregl.GeoJSONSource).setData(conflictGeoJson);
    } else {
      map.addSource('conflicts-source', {
        type: 'geojson',
        data: conflictGeoJson
      });

      map.addLayer({
        id: 'conflicts-fill',
        type: 'fill',
        source: 'conflicts-source',
        paint: {
          'fill-color': isLight ? '#B42318' : '#dc2626',
          'fill-opacity': isLight ? 0.10 : 0.18
        }
      });

      map.addLayer({
        id: 'conflicts-outline',
        type: 'line',
        source: 'conflicts-source',
        paint: isLight
          ? {
              'line-color': '#B42318',
              'line-width': 1.25,
              'line-dasharray': [2, 2],
              'line-opacity': 0.75
            }
          : {
              'line-color': '#ef4444',
              'line-width': 2,
              'line-dasharray': [2, 2]
            }
      });
    }


    // 1b. Air Defense Identification Zones (ADIZ)
    const adizGeoJson: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: ADIZ_ZONES.map((a) => ({
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: [a.coords]
        },
        properties: {
          id: a.id,
          name: a.name,
          country: a.country,
          authority: a.authority,
          alertLevel: a.alertLevel,
          rules: a.rules,
          description: a.description,
          color: a.color
        }
      }))
    };

    if (map.getSource('adiz-source')) {
      (map.getSource('adiz-source') as maplibregl.GeoJSONSource).setData(adizGeoJson);
    } else {
      map.addSource('adiz-source', {
        type: 'geojson',
        data: adizGeoJson
      });

      map.addLayer({
        id: 'adiz-fill',
        type: 'fill',
        source: 'adiz-source',
        paint: {
          'fill-color': isLight ? '#5B5BA6' : ['get', 'color'],
          'fill-opacity': 0.08
        }
      });

      map.addLayer({
        id: 'adiz-line',
        type: 'line',
        source: 'adiz-source',
        paint: {
          'line-color': isLight ? '#5B5BA6' : ['get', 'color'],
          'line-width': isLight ? 1.25 : 2,
          'line-dasharray': [4, 2],
          'line-opacity': isLight ? 0.75 : 0.85
        }
      });
    }


    const adizVis = activeLayers.adizZones ? 'visible' : 'none';
    if (map.getLayer('adiz-fill')) map.setLayoutProperty('adiz-fill', 'visibility', adizVis);
    if (map.getLayer('adiz-line')) map.setLayoutProperty('adiz-line', 'visibility', adizVis);

    // 1d. Fortified Frontlines & Border Demarcations
    const fortifiedBordersGeoJson: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: FORTIFIED_BORDERS.map((b) => ({
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: b.coords
        },
        properties: {
          id: b.id,
          name: b.name,
          theater: b.theater,
          lengthKm: b.lengthKm,
          status: b.status,
          forces: b.forces.join(', '),
          description: b.description,
          color: b.color
        }
      }))
    };

    if (map.getSource('fortified-borders-source')) {
      (map.getSource('fortified-borders-source') as maplibregl.GeoJSONSource).setData(fortifiedBordersGeoJson);
    } else {
      map.addSource('fortified-borders-source', {
        type: 'geojson',
        data: fortifiedBordersGeoJson
      });

      map.addLayer({
        id: 'fortified-borders-glow',
        type: 'line',
        source: 'fortified-borders-source',
        paint: {
          'line-color': isLight ? '#9F1D35' : ['get', 'color'],
          'line-width': isLight ? 3 : 5,
          'line-blur': isLight ? 1.5 : 2.5,
          'line-opacity': isLight ? 0.25 : 0.5
        }
      });

      map.addLayer({
        id: 'fortified-borders-line',
        type: 'line',
        source: 'fortified-borders-source',
        paint: {
          'line-color': isLight ? '#9F1D35' : ['get', 'color'],
          'line-width': isLight ? 1.5 : 2.4,
          'line-dasharray': [3, 1.5],
          'line-opacity': isLight ? 0.85 : 0.95
        }
      });
    }


    const bordersVis = activeLayers.fortifiedBorders ? 'visible' : 'none';
    if (map.getLayer('fortified-borders-glow')) map.setLayoutProperty('fortified-borders-glow', 'visibility', bordersVis);
    if (map.getLayer('fortified-borders-line')) map.setLayoutProperty('fortified-borders-line', 'visibility', bordersVis);

    // Ensure Survey of India Sovereign Boundary stays topmost
    const beforePointsLayer = map.getLayer('points-halo') ? 'points-halo' : undefined;
    if (map.getLayer('india-soi-fill')) map.moveLayer('india-soi-fill', beforePointsLayer);
    if (map.getLayer('india-soi-glow')) map.moveLayer('india-soi-glow', beforePointsLayer);
    if (map.getLayer('india-soi-line')) map.moveLayer('india-soi-line', beforePointsLayer);


    // 2. Point Features Source (Hotspots + other 12 layers)
    const allPointFeatures: GeoJSON.Feature[] = [];

    // Add hotspots
    if (activeLayers.hotspots) {
      hotspots.forEach((h) => {
        let hotColor = isLight
          ? getHotspotEscalationColor(h.escalationScore, 'light')
          : (h.escalationScore >= 5 ? '#ef4444' : h.escalationScore >= 4 ? '#f97316' : '#eab308');

        allPointFeatures.push({
          type: 'Feature',
          geometry: {
            type: 'Point',
            coordinates: h.coordinates
          },
          properties: {
            id: h.id,
            layer: 'hotspots',
            name: h.name,
            score: h.escalationScore,
            trend: h.escalationTrend,
            description: h.description,
            whyItMatters: h.whyItMatters,
            color: hotColor
          }
        });
      });
    }

    // Add features from other active layers
    features.forEach((feat) => {
      if (!activeLayers[feat.layer]) return;
      if (isLight && feat.layer === 'natural') {
        // Natural features handled via dedicated natural-source in light mode
        return;
      }

      let color = isLight ? getLayerColor(feat.layer, 'light') : '#38bdf8';
      if (feat.layer === 'iranAttacks') color = isLight ? getLayerColor('iranAttacks', 'light') : '#ef4444';
      else if (feat.layer === 'bases') color = isLight ? getLayerColor('bases', 'light') : '#3b82f6';
      else if (feat.layer === 'nuclear') color = isLight ? getLayerColor('nuclear', 'light') : '#eab308';
      else if (feat.layer === 'weather') color = isLight ? getLayerColor('weather', 'light') : '#60a5fa';
      else if (feat.layer === 'natural') color = isLight ? getLayerColor('natural', 'light') : '#ea580c';
      else if (feat.layer === 'waterways') color = isLight ? getLayerColor('waterways', 'light') : '#14b8a6';
      else if (feat.layer === 'economic') color = isLight ? getLayerColor('economic', 'light') : '#10b981';
      else if (feat.layer === 'sanctions') color = isLight ? getLayerColor('sanctions', 'light') : '#ec4899';

      allPointFeatures.push({
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: feat.coordinates
        },
        properties: {
          id: feat.id,
          layer: feat.layer,
          name: feat.name,
          category: feat.category || '',
          severity: feat.severity || 'info',
          status: feat.status || '',
          description: feat.description,
          color: color,
          details: JSON.stringify(feat.details || {})
        }
      });
    });

    // Severity Z-Ordering: critical severity renders above low severity
    const SEVERITY_ORDER: Record<string, number> = {
      info: 1,
      low: 1,
      medium: 2,
      high: 3,
      critical: 4
    };
    allPointFeatures.sort((a, b) => {
      const sevA = SEVERITY_ORDER[(a.properties?.severity as string) || 'info'] || 1;
      const sevB = SEVERITY_ORDER[(b.properties?.severity as string) || 'info'] || 1;
      const scoreA = (a.properties?.score as number) || sevA;
      const scoreB = (b.properties?.score as number) || sevB;
      return scoreA - scoreB;
    });

    const pointsGeoJson: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: allPointFeatures
    };

    if (map.getSource('points-source')) {
      (map.getSource('points-source') as maplibregl.GeoJSONSource).setData(pointsGeoJson);
    } else {
      map.addSource('points-source', {
        type: 'geojson',
        data: pointsGeoJson
      });

      // Outer glowing halo (soft shadow in light mode, halo in dark mode)
      map.addLayer({
        id: 'points-halo',
        type: 'circle',
        source: 'points-source',
        paint: isLight
          ? {
              'circle-radius': [
                'case',
                ['boolean', ['feature-state', 'selected'], false], 11,
                ['boolean', ['feature-state', 'hover'], false], 10,
                7
              ],
              'circle-color': 'rgba(31, 30, 29, 0.30)',
              'circle-opacity': [
                'step',
                ['zoom'],
                [
                  'case',
                  ['in', ['get', 'layer'], ['literal', ['weather', 'outages', 'canadaAlerts', 'economic', 'sanctions']]],
                  0.0,
                  0.8
                ],
                3.0,
                0.8
              ],
              'circle-stroke-width': 0,
              'circle-stroke-color': ['get', 'color'],
              'circle-stroke-opacity': 0
            }
          : {
              'circle-radius': [
                'interpolate', ['linear'], ['zoom'],
                2, 6,
                8, 14
              ],
              'circle-color': ['get', 'color'],
              'circle-opacity': 0.25,
              'circle-stroke-width': 1,
              'circle-stroke-color': ['get', 'color'],
              'circle-stroke-opacity': 0.5
            }
      });

      // Inner solid tactical dot (2px white ring, radius 5 default / 8 hover / 9 selected in light mode)
      map.addLayer({
        id: 'points-core',
        type: 'circle',
        source: 'points-source',
        paint: isLight
          ? {
              'circle-radius': [
                'case',
                ['boolean', ['feature-state', 'selected'], false], 9,
                ['boolean', ['feature-state', 'hover'], false], 8,
                5
              ],
              'circle-color': ['get', 'color'],
              'circle-stroke-width': 2,
              'circle-stroke-color': '#FFFFFF',
              'circle-opacity': [
                'step',
                ['zoom'],
                [
                  'case',
                  ['in', ['get', 'layer'], ['literal', ['weather', 'outages', 'canadaAlerts', 'economic', 'sanctions']]],
                  0.0,
                  1.0
                ],
                3.0,
                1.0
              ],
              'circle-stroke-opacity': [
                'step',
                ['zoom'],
                [
                  'case',
                  ['in', ['get', 'layer'], ['literal', ['weather', 'outages', 'canadaAlerts', 'economic', 'sanctions']]],
                  0.0,
                  1.0
                ],
                3.0,
                1.0
              ]
            }
          : {
              'circle-radius': [
                'interpolate', ['linear'], ['zoom'],
                2, 3.5,
                8, 6.5
              ],
              'circle-color': ['get', 'color'],
              'circle-stroke-width': 1.5,
              'circle-stroke-color': '#0c1017'
            }
      });

      // Marker labels on zoom >= 4
      map.addLayer({
        id: 'points-label',
        type: 'symbol',
        source: 'points-source',
        minzoom: 4,
        layout: {
          'text-field': ['get', 'name'],
          'text-font': ['Open Sans Semibold'],
          'text-size': 11,
          'text-offset': [0, 1.2],
          'text-anchor': 'top',
          'text-max-width': 14
        },
        paint: {
          'text-color': isLight ? '#1F1E1D' : '#f8fafc',
          'text-halo-color': isLight ? '#F3F1EA' : '#020617',
          'text-halo-width': 1.5
        }
      });

      // Mouse interactions
      const handleMouseEnter = (e: maplibregl.MapMouseEvent & { features?: maplibregl.MapGeoJSONFeature[] }) => {
        map.getCanvas().style.cursor = 'pointer';
        if (!e.features || e.features.length === 0 || !popupRef.current) return;

        const f = e.features[0];
        const geom = f.geometry as GeoJSON.Point;
        const p = f.properties;

        const html = isLight
          ? `
            <div style="font-family: 'Inter', -apple-system, sans-serif; font-size: 11px; padding: 2px;">
              <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; border-bottom: 1px solid #E8E6DC; padding-bottom: 4px;">
                <span style="color: ${p.color}; font-weight: 700; text-transform: uppercase; font-size: 10px; letter-spacing: 0.05em;">
                  ${p.layer}
                </span>
                ${p.score ? `<span style="background: #F6E3DA; color: #A6492A; border: 1px solid rgba(198,97,63,0.3); padding: 1px 5px; border-radius: 4px; font-weight: 700; font-size: 9.5px;">LEVEL ${p.score}</span>` : ''}
              </div>
              <div style="font-family: 'Source Serif 4', Georgia, serif; font-weight: 600; color: #1F1E1D; font-size: 13px; margin-bottom: 4px; line-height: 1.3;">
                ${p.name}
              </div>
              <div style="color: #5E5D59; font-size: 11px; line-height: 1.4;">
                ${p.description ? p.description.slice(0, 115) + '...' : ''}
              </div>
            </div>
          `
          : `
            <div style="font-family: 'JetBrains Mono', monospace; font-size: 11px; padding: 2px;">
              <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 5px; border-bottom: 1px solid rgba(255,255,255,0.08); padding-bottom: 4px;">
                <span style="color: ${p.color}; font-weight: 700; text-transform: uppercase; font-size: 10px; letter-spacing: 0.05em;">
                  ${p.layer}
                </span>
                ${p.score ? `<span style="background: rgba(244,63,94,0.15); color: #f43f5e; border: 1px solid rgba(244,63,94,0.3); padding: 1px 5px; border-radius: 3px; font-weight: 700; font-size: 9.5px;">LEVEL ${p.score}</span>` : ''}
              </div>
              <div style="font-weight: 700; color: #f8fafc; font-size: 12px; margin-bottom: 4px; line-height: 1.3;">
                ${p.name}
              </div>
              <div style="color: #94a3b8; font-size: 10px; line-height: 1.4; font-family: 'Inter', sans-serif;">
                ${p.description ? p.description.slice(0, 115) + '...' : ''}
              </div>
            </div>
          `;

        popupRef.current.setLngLat(geom.coordinates as [number, number]).setHTML(html).addTo(map);
      };


      const handleMouseLeave = () => {
        map.getCanvas().style.cursor = '';
        if (popupRef.current) popupRef.current.remove();
      };

      map.on('mouseenter', 'points-core', handleMouseEnter);
      map.on('mouseleave', 'points-core', handleMouseLeave);

      // Click on point
      map.on('click', 'points-core', (e) => {
        if (drawingRef.current) return; // Draw-a-Zone is active: clicks belong to the drawing
        if (!e.features || e.features.length === 0) return;
        const p = e.features[0].properties;

        // Find the original item
        if (p.layer === 'hotspots') {
          const match = hotspots.find((h) => h.id === p.id);
          if (match) onSelectFeature(match);
        } else {
          const match = features.find((f) => f.id === p.id);
          if (match) onSelectFeature(match);
        }
      });

      // Click on conflict polygons
      map.on('click', 'conflicts-fill', (e) => {
        if (drawingRef.current) return; // Draw-a-Zone is active: clicks belong to the drawing
        if (!e.features || e.features.length === 0) return;
        const p = e.features[0].properties;
        const match = conflicts.find((c) => c.id === p.id);
        if (match) onSelectFeature(match);
      });

      // Click on ADIZ polygons
      map.on('click', 'adiz-fill', (e) => {
        if (drawingRef.current) return; // Draw-a-Zone is active: clicks belong to the drawing
        if (!e.features || e.features.length === 0) return;
        const p = e.features[0].properties;
        const match = ADIZ_ZONES.find((a) => a.id === p.id);
        if (match) onSelectFeature(match);
      });

      // Click on Fortified Borders
      map.on('click', 'fortified-borders-line', (e) => {
        if (drawingRef.current) return; // Draw-a-Zone is active: clicks belong to the drawing
        if (!e.features || e.features.length === 0) return;
        const p = e.features[0].properties;
        const match = FORTIFIED_BORDERS.find((b) => b.id === p.id);
        if (match) onSelectFeature(match);
      });

      // Pointer cursor on tactical defense layers
      ['adiz-fill', 'fortified-borders-line'].forEach((layerId) => {
        map.on('mouseenter', layerId, () => {
          map.getCanvas().style.cursor = 'pointer';
        });
        map.on('mouseleave', layerId, () => {
          map.getCanvas().style.cursor = '';
        });
      });

      // Hover on Country
      map.on('mousemove', 'country-interactive', (e) => {
        // If hovering over a point marker or conflict, don't show country hover
        const pointHover = map.queryRenderedFeatures(e.point, { layers: ['points-core'] });
        if (pointHover && pointHover.length > 0) {
          if (lastHoveredCountryRef.current !== '') {
            lastHoveredCountryRef.current = '';
            map.setFilter('country-hover-fill', ['==', ['get', 'ISO3166-1-Alpha-2'], '']);
            map.setFilter('country-hover-border', ['==', ['get', 'ISO3166-1-Alpha-2'], '']);
          }
          return;
        }

        if (!e.features || e.features.length === 0) return;
        const props = e.features[0].properties;
        const code = props['ISO3166-1-Alpha-2'];
        const name = props['name'];

        if (code) {
          if (lastHoveredCountryRef.current !== code) {
            lastHoveredCountryRef.current = code;
            map.setFilter('country-hover-fill', ['==', ['get', 'ISO3166-1-Alpha-2'], code]);
            map.setFilter('country-hover-border', ['==', ['get', 'ISO3166-1-Alpha-2'], code]);
            map.getCanvas().style.cursor = 'pointer';

            const flag = getFlagEmoji(code);
            const html = isLight
              ? `
                <div style="font-family: 'Inter', -apple-system, sans-serif; font-size: 11px;">
                  <div style="display: flex; align-items: center; gap: 6px; font-family: 'Source Serif 4', Georgia, serif; font-weight: 600; color: #1F1E1D; font-size: 13px;">
                    <span>${flag}</span> <span>${name}</span> <span style="font-size: 10px; color: #A6492A; background: #F6E3DA; padding: 1px 4px; border-radius: 3px; font-family: 'Inter', sans-serif; font-weight: 600;">${code}</span>
                  </div>
                  <div style="color: #5E5D59; font-size: 10px; margin-top: 3px;">
                    Click for Country Dossier · Alt+Click to Analyze Point
                  </div>
                </div>
              `
              : `
                <div style="font-family: 'JetBrains Mono', monospace; font-size: 11px;">
                  <div style="display: flex; align-items: center; gap: 6px; font-weight: 700; color: #f1f5f9; font-size: 13px;">
                    <span>${flag}</span> <span>${name}</span> <span style="font-size: 10px; color: #38bdf8; background: rgba(56,189,248,0.15); padding: 1px 4px; border-radius: 3px;">${code}</span>
                  </div>
                  <div style="color: #94a3b8; font-size: 10px; margin-top: 3px;">
                    Click for Country Dossier · Alt+Click to Analyze Point
                  </div>
                </div>
              `;

            if (popupRef.current) {
              popupRef.current.setLngLat(e.lngLat).setHTML(html).addTo(map);
            }
          } else if (popupRef.current) {
            popupRef.current.setLngLat(e.lngLat);
          }
        }
      });

      map.on('mouseleave', 'country-interactive', () => {
        if (lastHoveredCountryRef.current !== '') {
          lastHoveredCountryRef.current = '';
          map.setFilter('country-hover-fill', ['==', ['get', 'ISO3166-1-Alpha-2'], '']);
          map.setFilter('country-hover-border', ['==', ['get', 'ISO3166-1-Alpha-2'], '']);
        }
        map.getCanvas().style.cursor = '';
        if (popupRef.current) popupRef.current.remove();
      });

      // Click on Country (Opens World Monitor Country Intelligence Dossier unless Point Analysis Mode / Alt+Click)
      map.on('click', 'country-interactive', (e) => {
        if (drawingRef.current) return; // Draw-a-Zone is active: clicks belong to the drawing
        if (analyzeModeRef.current || e.originalEvent.altKey) return;
        const hitLayers = ['points-core', 'conflicts-fill', 'adiz-fill', 'gps-jamming-fill', 'fortified-borders-line', 'chokepoints-impact-ring', 'chokepoints-impact-core'].filter((id) =>
          Boolean(map.getLayer(id))
        );
        const pointFeatures = map.queryRenderedFeatures(e.point, { layers: hitLayers });
        if (pointFeatures && pointFeatures.length > 0) return;

        if (!e.features || e.features.length === 0) return;
        const props = e.features[0].properties;
        const code = props['ISO3166-1-Alpha-2'];
        const name = props['name'];
        if (code && onSelectCountry) {
          onSelectCountry({ code, name });
        }
      });
    }

    // 2b. Clustered Earthquakes & Volcanoes in Light Mode
    if (isLight) {
      const naturalFeatures: GeoJSON.Feature[] = [];
      if (activeLayers.natural) {
        features.forEach((feat) => {
          if (feat.layer !== 'natural') return;
          const mag = Number(feat.details?.magnitude || 4.5);
          naturalFeatures.push({
            type: 'Feature',
            geometry: {
              type: 'Point',
              coordinates: feat.coordinates
            },
            properties: {
              id: feat.id,
              layer: 'natural',
              name: feat.name,
              category: feat.category || 'Seismic / Natural Event',
              severity: feat.severity || 'info',
              magnitude: mag,
              color: '#8A6D3B',
              description: feat.description,
              details: JSON.stringify(feat.details || {})
            }
          });
        });
      }

      const naturalGeoJson: GeoJSON.FeatureCollection = {
        type: 'FeatureCollection',
        features: naturalFeatures
      };

      if (map.getSource('natural-source')) {
        (map.getSource('natural-source') as maplibregl.GeoJSONSource).setData(naturalGeoJson);
      } else {
        map.addSource('natural-source', {
          type: 'geojson',
          data: naturalGeoJson,
          cluster: true,
          clusterMaxZoom: 4,
          clusterRadius: 35
        });

        map.addLayer({
          id: 'natural-clusters',
          type: 'circle',
          source: 'natural-source',
          filter: ['has', 'point_count'],
          paint: {
            'circle-color': '#8A6D3B',
            'circle-opacity': 0.35,
            'circle-radius': [
              'step',
              ['get', 'point_count'],
              10,
              10, 14,
              50, 18
            ],
            'circle-stroke-width': 1.5,
            'circle-stroke-color': '#8A6D3B'
          }
        });

        map.addLayer({
          id: 'natural-cluster-count',
          type: 'symbol',
          source: 'natural-source',
          filter: ['has', 'point_count'],
          layout: {
            'text-field': '{point_count_abbreviated}',
            'text-font': ['Open Sans Semibold'],
            'text-size': 10
          },
          paint: {
            'text-color': '#1F1E1D'
          }
        });

        map.addLayer({
          id: 'natural-unclustered',
          type: 'circle',
          source: 'natural-source',
          filter: ['!', ['has', 'point_count']],
          paint: {
            'circle-color': '#8A6D3B',
            'circle-opacity': 0.7,
            'circle-stroke-width': 0.5,
            'circle-stroke-color': '#FFFFFF',
            'circle-radius': [
              'interpolate',
              ['linear'],
              ['coalesce', ['get', 'magnitude'], 4.5],
              4.0, 3.5,
              6.0, 6.0,
              8.0, 9.0
            ]
          }
        });

        map.on('mouseenter', 'natural-clusters', () => {
          map.getCanvas().style.cursor = 'pointer';
        });
        map.on('mouseleave', 'natural-clusters', () => {
          map.getCanvas().style.cursor = '';
        });
        map.on('click', 'natural-clusters', (e) => {
        if (drawingRef.current) return; // Draw-a-Zone is active: clicks belong to the drawing
          const f = map.queryRenderedFeatures(e.point, { layers: ['natural-clusters'] });
          if (!f.length) return;
          const clusterId = f[0].properties.cluster_id;
          const src = map.getSource('natural-source') as maplibregl.GeoJSONSource;
          src.getClusterExpansionZoom(clusterId).then((nextZoom) => {
            const geom = f[0].geometry as GeoJSON.Point;
            map.easeTo({
              center: geom.coordinates as [number, number],
              zoom: Math.min(nextZoom, 8)
            });
          }).catch(() => {});
        });

        map.on('mouseenter', 'natural-unclustered', (e) => {
          map.getCanvas().style.cursor = 'pointer';
          if (!e.features || e.features.length === 0 || !popupRef.current) return;
          const f = e.features[0];
          const geom = f.geometry as GeoJSON.Point;
          const p = f.properties;

          const html = `
            <div style="font-family: 'Inter', -apple-system, sans-serif; font-size: 11px; padding: 2px;">
              <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; border-bottom: 1px solid #E8E6DC; padding-bottom: 4px;">
                <span style="color: #8A6D3B; font-weight: 700; text-transform: uppercase; font-size: 10px; letter-spacing: 0.05em;">
                  EARTHQUAKES & VOLCANOES
                </span>
                ${p.magnitude ? `<span style="background: #FBF3D6; color: #8A6100; border: 1px solid rgba(138,97,0,0.3); padding: 1px 5px; border-radius: 4px; font-weight: 700; font-size: 9.5px;">M${Number(p.magnitude).toFixed(1)}</span>` : ''}
              </div>
              <div style="font-family: 'Source Serif 4', Georgia, serif; font-weight: 600; color: #1F1E1D; font-size: 13px; margin-bottom: 4px; line-height: 1.3;">
                ${p.name}
              </div>
              <div style="color: #5E5D59; font-size: 11px; line-height: 1.4;">
                ${p.description ? p.description.slice(0, 115) + '...' : ''}
              </div>
            </div>
          `;
          popupRef.current.setLngLat(geom.coordinates as [number, number]).setHTML(html).addTo(map);
        });
        map.on('mouseleave', 'natural-unclustered', () => {
          map.getCanvas().style.cursor = '';
          if (popupRef.current) popupRef.current.remove();
        });
        map.on('click', 'natural-unclustered', (e) => {
        if (drawingRef.current) return; // Draw-a-Zone is active: clicks belong to the drawing
          if (!e.features || e.features.length === 0) return;
          const p = e.features[0].properties;
          const orig = features.find((x) => x.id === p.id);
          if (orig) onSelectFeature(orig);
        });
      }

      const naturalVis = activeLayers.natural ? 'visible' : 'none';
      if (map.getLayer('natural-clusters')) map.setLayoutProperty('natural-clusters', 'visibility', naturalVis);
      if (map.getLayer('natural-cluster-count')) map.setLayoutProperty('natural-cluster-count', 'visibility', naturalVis);
      if (map.getLayer('natural-unclustered')) map.setLayoutProperty('natural-unclustered', 'visibility', naturalVis);
    }
  }, [mapLoaded, activeLayers, hotspots, conflicts, features, theme]);

  // Click-to-Analyze geodesic circle, dropped marker, and Chokepoint clickable markers
  const onAnalyzePointRef = useRef(onAnalyzePoint);
  const onSelectChokepointRef = useRef(onSelectChokepoint);
  onAnalyzePointRef.current = onAnalyzePoint;
  onSelectChokepointRef.current = onSelectChokepoint;

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;

    const cpGeoJson: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: (chokepoints || []).map((cp) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: cp.coordinates },
        properties: { id: cp.id, name: cp.name, kindLabel: cp.kindLabel },
      })),
    };

    if (map.getSource('chokepoints-impact-source')) {
      (map.getSource('chokepoints-impact-source') as maplibregl.GeoJSONSource).setData(cpGeoJson);
    } else {
      map.addSource('chokepoints-impact-source', { type: 'geojson', data: cpGeoJson });
      map.addLayer({
        id: 'chokepoints-impact-ring',
        type: 'circle',
        source: 'chokepoints-impact-source',
        paint: {
          'circle-radius': 10,
          'circle-color': '#10b981',
          'circle-opacity': 0.22,
          'circle-stroke-width': 1.5,
          'circle-stroke-color': '#10b981',
        },
      });
      map.addLayer({
        id: 'chokepoints-impact-core',
        type: 'circle',
        source: 'chokepoints-impact-source',
        paint: {
          'circle-radius': 4.5,
          'circle-color': '#10b981',
          'circle-stroke-width': 1.5,
          'circle-stroke-color': '#ffffff',
        },
      });
      map.on('mouseenter', 'chokepoints-impact-ring', () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', 'chokepoints-impact-ring', () => {
        map.getCanvas().style.cursor = '';
      });
    }
  }, [mapLoaded, chokepoints]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;

    const circleFeatures: GeoJSON.Feature[] = [];
    const pinFeatures: GeoJSON.Feature[] = [];
    if (analysisCenter) {
      const rings = buildGeodesicCircleRings(analysisCenter, analysisRadiusKm, 48);
      circleFeatures.push({
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: rings },
        properties: {},
      });
      pinFeatures.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: analysisCenter },
        properties: {},
      });
    }

    const circleGeoJson: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: circleFeatures };
    const pinGeoJson: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: pinFeatures };

    if (map.getSource('globe-analysis-circle-source')) {
      (map.getSource('globe-analysis-circle-source') as maplibregl.GeoJSONSource).setData(circleGeoJson);
    } else {
      map.addSource('globe-analysis-circle-source', { type: 'geojson', data: circleGeoJson });
      map.addLayer({
        id: 'globe-analysis-circle-fill',
        type: 'fill',
        source: 'globe-analysis-circle-source',
        paint: { 'fill-color': '#38bdf8', 'fill-opacity': 0.1 },
      });
      map.addLayer({
        id: 'globe-analysis-circle-line',
        type: 'line',
        source: 'globe-analysis-circle-source',
        paint: { 'line-color': '#38bdf8', 'line-width': 1.8, 'line-dasharray': [4, 2] },
      });
    }

    if (map.getSource('globe-analysis-pin-source')) {
      (map.getSource('globe-analysis-pin-source') as maplibregl.GeoJSONSource).setData(pinGeoJson);
    } else {
      map.addSource('globe-analysis-pin-source', { type: 'geojson', data: pinGeoJson });
      map.addLayer({
        id: 'globe-analysis-pin-core',
        type: 'circle',
        source: 'globe-analysis-pin-source',
        paint: {
          'circle-radius': 6,
          'circle-color': '#f59e0b',
          'circle-stroke-width': 2,
          'circle-stroke-color': '#ffffff',
        },
      });
    }
  }, [mapLoaded, analysisCenter, analysisRadiusKm]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;

    let pointerStart: { x: number; y: number } | null = null;
    const onPointerDown = (e: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent) => {
      pointerStart = { x: e.point.x, y: e.point.y };
    };
    const onMapClick = (e: maplibregl.MapMouseEvent) => {
      if (drawingRef.current) return; // Draw-a-Zone is active
      if (pointerStart) {
        const dx = e.point.x - pointerStart.x;
        const dy = e.point.y - pointerStart.y;
        if (dx * dx + dy * dy > 25) return; // Ignore drag/rotate gestures
      }

      const cpHits = map.queryRenderedFeatures(e.point, {
        layers: ['chokepoints-impact-ring', 'chokepoints-impact-core'].filter((id) => Boolean(map.getLayer(id))),
      });
      if (cpHits.length > 0 && onSelectChokepointRef.current) {
        const cpId = cpHits[0].properties?.id;
        if (cpId) {
          onSelectChokepointRef.current(String(cpId));
          return;
        }
      }

      const existingLayers = ['points-core', 'natural-unclustered', 'adiz-fill', 'fortified-borders-line'];
      if (!analyzeModeRef.current && !e.originalEvent.altKey) {
        existingLayers.push('country-interactive');
      }
      const existingHits = map.queryRenderedFeatures(e.point, {
        layers: existingLayers.filter((id) => Boolean(map.getLayer(id))),
      });
      if (existingHits.length > 0) return;

      if (onAnalyzePointRef.current) {
        onAnalyzePointRef.current([normalizeLon(e.lngLat.lng), clampLat(e.lngLat.lat)]);
      }
    };

    map.on('mousedown', onPointerDown);
    map.on('touchstart', onPointerDown);
    map.on('click', onMapClick);
    return () => {
      map.off('mousedown', onPointerDown);
      map.off('touchstart', onPointerDown);
      map.off('click', onMapClick);
    };
  }, [mapLoaded]);

  // Ask ManVis spatial radius & highlighted pins overlay
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;

    const radiusFeatures: GeoJSON.Feature[] = [];
    if (highlightRadius && highlightRadius.radiusKm > 0) {
      const [cLon, cLat] = highlightRadius.center;
      const steps = 64;
      const coords: [number, number][] = [];
      const latRad = (cLat * Math.PI) / 180;
      const dLat = highlightRadius.radiusKm / 111.32;
      const dLon = highlightRadius.radiusKm / (111.32 * Math.max(0.15, Math.cos(latRad)));
      for (let i = 0; i <= steps; i++) {
        const theta = (i / steps) * 2 * Math.PI;
        coords.push([cLon + dLon * Math.cos(theta), cLat + dLat * Math.sin(theta)]);
      }
      radiusFeatures.push({
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [coords] },
        properties: { label: highlightRadius.label || '' },
      });
    }

    const radiusGeoJson: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: radiusFeatures,
    };

    if (map.getSource('ask-highlight-radius-source')) {
      (map.getSource('ask-highlight-radius-source') as maplibregl.GeoJSONSource).setData(radiusGeoJson);
    } else {
      map.addSource('ask-highlight-radius-source', { type: 'geojson', data: radiusGeoJson });
      map.addLayer({
        id: 'ask-highlight-radius-fill',
        type: 'fill',
        source: 'ask-highlight-radius-source',
        paint: {
          'fill-color': '#38BDF8',
          'fill-opacity': 0.08,
        },
      });
      map.addLayer({
        id: 'ask-highlight-radius-line',
        type: 'line',
        source: 'ask-highlight-radius-source',
        paint: {
          'line-color': '#38BDF8',
          'line-width': 1.8,
          'line-dasharray': [4, 3],
          'line-opacity': 0.85,
        },
      });
    }

    const pinIdSet = new Set(highlightedPinIds || []);
    const pinFeatures: GeoJSON.Feature[] = [];
    if (pinIdSet.size > 0) {
      for (const f of features) {
        if (pinIdSet.has(f.id)) {
          pinFeatures.push({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: f.coordinates },
            properties: { id: f.id, name: f.name },
          });
        }
      }
      for (const h of hotspots) {
        if (pinIdSet.has(h.id)) {
          pinFeatures.push({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: h.coordinates },
            properties: { id: h.id, name: h.name },
          });
        }
      }
    }

    const pinsGeoJson: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: pinFeatures,
    };

    if (map.getSource('ask-highlight-pins-source')) {
      (map.getSource('ask-highlight-pins-source') as maplibregl.GeoJSONSource).setData(pinsGeoJson);
    } else {
      map.addSource('ask-highlight-pins-source', { type: 'geojson', data: pinsGeoJson });
      map.addLayer({
        id: 'ask-highlight-pins-outer',
        type: 'circle',
        source: 'ask-highlight-pins-source',
        paint: {
          'circle-radius': 14,
          'circle-color': '#38BDF8',
          'circle-opacity': 0.22,
          'circle-stroke-width': 2,
          'circle-stroke-color': '#38BDF8',
          'circle-stroke-opacity': 0.95,
        },
      });
      map.addLayer({
        id: 'ask-highlight-pins-inner',
        type: 'circle',
        source: 'ask-highlight-pins-source',
        paint: {
          'circle-radius': 6,
          'circle-color': '#38BDF8',
          'circle-opacity': 0.9,
          'circle-stroke-width': 2,
          'circle-stroke-color': '#FFFFFF',
        },
      });
    }
  }, [mapLoaded, highlightedPinIds, highlightRadius, features, hotspots]);


  return (
    <div data-map-rev="v2" className={`relative w-full h-full flex-1 overflow-hidden ${theme === 'light' ? 'bg-[#FAF9F5]' : 'bg-[#07090e]'}`}>

      <div ref={mapContainerRef} className="w-full h-full" />

      {/* Floating Tactical Map Controls (Offset below Header 44px + TabBar 32px) */}
      <div className="absolute top-[84px] left-3 z-10 flex flex-col gap-1 p-1 rounded-lg hud-panel shadow-2xl select-none">
        <button
          type="button"
          onClick={() => { if (zonesPanelOpen) onToggleZonesPanel?.(); handleZoomIn(); }}
          className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] font-bold text-sm transition-colors"
        >
          +
        </button>
        <button
          type="button"
          onClick={() => { if (zonesPanelOpen) onToggleZonesPanel?.(); handleZoomOut(); }}
          className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] font-bold text-sm transition-colors"
        >
          −
        </button>
        <div className="h-px w-5 bg-[var(--hud-border)] mx-auto my-0.5" />
        <button
          type="button"
          onClick={() => { if (zonesPanelOpen) onToggleZonesPanel?.(); handleToggle3D(); }}
          className={`w-7 h-7 rounded-md flex items-center justify-center text-[10px] font-mono font-bold transition-colors ${
            is3D
              ? (theme === 'light' ? 'bg-[var(--accent)] text-white shadow-xs' : 'bg-sky-500 text-slate-950 shadow-xs')
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
          }`}
        >
          3D
        </button>
        <button
          type="button"
          onClick={() => { if (zonesPanelOpen) onToggleZonesPanel?.(); handleResetNorth(); }}
          className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors"
        >
          <Compass size={13} />
        </button>
        <button
          type="button"
          onClick={() => { if (zonesPanelOpen) onToggleZonesPanel?.(); handleFocusIndia(); }}
          className={`w-7 h-7 rounded-md flex items-center justify-center font-mono font-bold text-[11px] hover:bg-[var(--bg-surface-hover)] hover:scale-110 transition-all cursor-pointer ${
            theme === 'light' ? 'text-[var(--accent)] hover:text-[var(--accent-hover)]' : 'text-orange-400 hover:text-sky-300'
          }`}
        >
          IN
        </button>
        <div className="h-px w-5 bg-[var(--hud-border)] mx-auto my-0.5" />
        <button
          type="button"
          onClick={() => { if (zonesPanelOpen) onToggleZonesPanel?.(); setAnalyzeMode((prev) => !prev); }}
          aria-pressed={analyzeMode}
          className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors ${
            analyzeMode
              ? (theme === 'light' ? 'bg-[var(--accent)] text-white shadow-xs' : 'bg-sky-500 text-slate-950 shadow-xs')
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
          }`}
          title={
            analyzeMode
              ? 'Point Analysis Mode ON (clicking countries analyzes coordinates instead of opening Country Dossier)'
              : 'Toggle Point Analysis Mode (or Alt+Click anywhere to analyze point)'
          }
        >
          <Crosshair size={13} />
        </button>
        <div className="h-px w-5 bg-[var(--hud-border)] mx-auto my-0.5" />
        <button
          type="button"
          onClick={() => onToggleZonesPanel?.()}
          aria-pressed={zonesPanelOpen}
          className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors ${
            zonesPanelOpen
              ? (theme === 'light' ? 'bg-[var(--accent)] text-white shadow-xs' : 'bg-amber-400 text-slate-950 shadow-xs')
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
          }`}
          title="Alert Zones: draw an area and get notified about earthquakes, conflict events and GPS interference inside it"
          aria-label="Alert Zones"
        >
          <Hexagon size={13} />
        </button>
      </div>

      {zoneLayer.draw && (
        <div
          className={`absolute top-[84px] left-[52px] right-3 md:right-auto md:w-fit z-50 flex flex-wrap items-center gap-2 rounded-md border border-[var(--hud-border)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-[11px] font-mono text-[var(--text-primary)] shadow-lg ${
            zonesPanelOpen
              ? 'md:left-[416px] md:translate-x-0 md:max-w-[calc(100%-432px)]'
              : 'md:left-1/2 md:-translate-x-1/2 md:max-w-[92%]'
          }`}
          role="status"
          aria-live="polite"
        >
          <Hexagon size={13} className="shrink-0 text-amber-400" />
          <span className={zoneLayer.draw.error ? 'text-red-400' : ''}>{zoneLayer.status}</span>
          {zoneLayer.canUndo && (
            <button type="button" onClick={zoneLayer.undo} className="ml-1 inline-flex items-center gap-1 rounded border border-[var(--hud-border)] min-h-[40px] md:min-h-0 px-2.5 md:px-1.5 py-1.5 md:py-0.5 hover:bg-[var(--bg-surface-hover)]" title="Undo last point (Backspace)">
              <Undo2 size={11} /> Undo
            </button>
          )}
          {zoneLayer.canFinish && (
            <button type="button" onClick={zoneLayer.finish} className="inline-flex items-center gap-1 rounded border border-amber-400/60 bg-amber-400/15 min-h-[40px] md:min-h-0 px-2.5 md:px-1.5 py-1.5 md:py-0.5 text-amber-500 hover:bg-amber-400/25" title="Close the zone (Enter)">
              <Check size={11} /> Finish
            </button>
          )}
          <button type="button" onClick={() => onZoneDrawCancel?.()} className="inline-flex items-center gap-1 rounded border border-[var(--hud-border)] min-h-[40px] md:min-h-0 px-2.5 md:px-1.5 py-1.5 md:py-0.5 hover:bg-[var(--bg-surface-hover)]" title="Cancel (Esc)">
            <X size={11} /> Cancel
          </button>
        </div>
      )}

    </div>
  );
});
