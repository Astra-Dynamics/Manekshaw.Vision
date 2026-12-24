import { useCallback, useEffect, useRef, useState } from 'react';
import type { Map as MapLibreMap, MapMouseEvent } from 'maplibre-gl';
import { circleToRing, shapeToGeoJsonRing, unwrapRing, type LonLat, type ZoneShape } from '../../lib/geofence';
import { draftGeometry, drawStatus, initialDrawState, reduceDraw, type DrawEvent, type DrawMode, type DrawState } from '../../lib/zoneDrawing';
import type { SavedZone } from '../../services/zones';

const SAVED = 'zones-saved';
const DRAFT = 'zones-draft';
const EMPTY = { type: 'FeatureCollection', features: [] as any[] } as const;
const NEAR_FIRST_PX = 10;
const NEAR_LAST_PX = 5;
const wrapLon = (lon: number): number => ((((lon + 180) % 360) + 360) % 360) - 180;

function ensureLayers(map: MapLibreMap) {
  if (!map.getSource(SAVED)) map.addSource(SAVED, { type: 'geojson', data: EMPTY as any });
  if (!map.getSource(DRAFT)) map.addSource(DRAFT, { type: 'geojson', data: EMPTY as any });
  const add = (layer: any) => { if (!map.getLayer(layer.id)) map.addLayer(layer); };
  add({ id: 'zones-saved-fill', type: 'fill', source: SAVED, filter: ['==', ['get', 'enabled'], true], paint: { 'fill-color': '#f59e0b', 'fill-opacity': 0.12 } });
  add({ id: 'zones-saved-line', type: 'line', source: SAVED, filter: ['==', ['get', 'enabled'], true], paint: { 'line-color': '#f59e0b', 'line-width': 2 } });
  add({ id: 'zones-saved-line-off', type: 'line', source: SAVED, filter: ['!=', ['get', 'enabled'], true], paint: { 'line-color': '#94a3b8', 'line-width': 1.5, 'line-dasharray': [3, 3], 'line-opacity': 0.7 } });
  add({ id: 'zones-draft-fill', type: 'fill', source: DRAFT, filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#38bdf8', 'fill-opacity': 0.16 } });
  add({ id: 'zones-draft-line', type: 'line', source: DRAFT, filter: ['in', ['geometry-type'], ['literal', ['LineString', 'Polygon']]], paint: { 'line-color': '#38bdf8', 'line-width': 2, 'line-dasharray': [2, 2] } });
  add({ id: 'zones-draft-pts', type: 'circle', source: DRAFT, filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': ['case', ['==', ['get', 'first'], true], 6, 4], 'circle-color': '#ffffff', 'circle-stroke-color': '#0284c7', 'circle-stroke-width': 2 } });
}

function savedCollection(zones: SavedZone[]) {
  return {
    type: 'FeatureCollection',
    features: zones.map((z) => ({
      type: 'Feature',
      properties: { id: z.id, name: z.name, enabled: z.enabled },
      geometry: { type: 'Polygon', coordinates: [shapeToGeoJsonRing(z.shape)] },
    })),
  };
}

function draftCollection(s: DrawState | null) {
  if (!s) return EMPTY;
  const g = draftGeometry(s, circleToRing);
  const features: any[] = [];
  if (g.fill) features.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [unwrapRing(g.fill)] } });
  else if (g.line) features.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: unwrapRing(g.line) } });
  g.points.forEach((p, i) => features.push({ type: 'Feature', properties: { first: i === 0 }, geometry: { type: 'Point', coordinates: p } }));
  return { type: 'FeatureCollection', features };
}

export interface ZoneMapLayerOptions {
  mapRef: React.MutableRefObject<MapLibreMap | null>;
  mapLoaded: boolean;
  zones: SavedZone[];
  drawMode: DrawMode | null;
  /** Other map click handlers check this and stand down while the user is drawing. */
  drawingRef: React.MutableRefObject<boolean>;
  onDrawn: (shape: ZoneShape) => void;
  onCancel: () => void;
}

export function useZoneMapLayer(opts: ZoneMapLayerOptions) {
  const { mapRef, mapLoaded, zones, drawMode, drawingRef } = opts;
  const [draw, setDraw] = useState<DrawState | null>(null);
  const drawRef = useRef<DrawState | null>(null);
  const zonesRef = useRef(zones);
  zonesRef.current = zones;
  const cb = useRef({ onDrawn: opts.onDrawn, onCancel: opts.onCancel });
  cb.current = { onDrawn: opts.onDrawn, onCancel: opts.onCancel };
  const dispatchRef = useRef<(e: DrawEvent) => void>(() => {});

  const paint = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    try {
      ensureLayers(map);
      (map.getSource(SAVED) as any)?.setData(savedCollection(zonesRef.current));
      (map.getSource(DRAFT) as any)?.setData(draftCollection(drawRef.current));
    } catch {
      /* style is mid-reload; the next mapLoaded flip repaints */
    }
  }, [mapRef]);

  // Layers exist whenever the style is loaded (the theme switch reloads the style and flips mapLoaded).
  useEffect(() => {
    if (mapLoaded) paint();
  }, [mapLoaded, zones, paint]);

  // Drawing session
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded || !drawMode) return;

    drawRef.current = initialDrawState(drawMode);
    setDraw(drawRef.current);
    drawingRef.current = true;
    const canvas = map.getCanvas();
    canvas.style.cursor = 'crosshair';
    map.doubleClickZoom.disable();
    paint();

    const stop = () => {
      map.off('click', onClick);
      map.off('mousemove', onMove);
      map.off('dblclick', onDbl);
      window.removeEventListener('keydown', onKey);
      canvas.style.cursor = '';
      map.doubleClickZoom.enable();
      drawRef.current = null;
      setDraw(null);
      paint();
      // Release after the current click has been dispatched to every handler, so the finishing click is not also a feature click.
      setTimeout(() => { drawingRef.current = false; }, 0);
    };

    const dispatch = (ev: DrawEvent) => {
      if (!drawRef.current) return;
      const r = reduceDraw(drawRef.current, ev);
      drawRef.current = r.state;
      setDraw(r.state);
      paint();
      if (r.done) {
        stop();
        cb.current.onDrawn(r.done);
      }
    };
    dispatchRef.current = dispatch;

    const px = (a: LonLat, b: { x: number; y: number }) => {
      const p = map.project(a);
      return Math.hypot(p.x - b.x, p.y - b.y);
    };
    function onClick(e: MapMouseEvent) {
      const at: LonLat = [wrapLon(e.lngLat.lng), e.lngLat.lat];
      const pts = drawRef.current?.points ?? [];
      dispatch({
        type: 'click',
        at,
        nearFirst: pts.length > 0 && px(pts[0], e.point) <= NEAR_FIRST_PX,
        tooCloseToLast: pts.length > 0 && px(pts[pts.length - 1], e.point) <= NEAR_LAST_PX,
      });
    }
    function onMove(e: MapMouseEvent) {
      dispatch({ type: 'move', at: [wrapLon(e.lngLat.lng), e.lngLat.lat] });
    }
    function onDbl(e: MapMouseEvent) {
      e.preventDefault(); // no zoom
      if (drawRef.current?.mode === 'polygon') dispatch({ type: 'dblclick' });
    }
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.key === 'Escape') { stop(); cb.current.onCancel(); }
      else if (e.key === 'Enter') dispatch({ type: 'finish' });
      else if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); dispatch({ type: 'undo' }); }
    }

    map.on('click', onClick);
    map.on('mousemove', onMove);
    map.on('dblclick', onDbl);
    window.addEventListener('keydown', onKey);
    return stop;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawMode, mapLoaded]);

  return {
    draw,
    status: draw ? drawStatus(draw) : null,
    canFinish: Boolean(draw && draw.mode === 'polygon' && draw.points.length >= 3),
    canUndo: Boolean(draw && ((draw.mode === 'polygon' && draw.points.length > 0) || (draw.mode === 'circle' && draw.center))),
    finish: () => dispatchRef.current({ type: 'finish' }),
    undo: () => dispatchRef.current({ type: 'undo' }),
  };
}
