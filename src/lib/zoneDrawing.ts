import { haversineKm, validateShape, ZONE_LIMITS, type LonLat, type ZoneShape } from './geofence';

export type DrawMode = 'circle' | 'polygon';

export interface DrawState {
  mode: DrawMode;
  points: LonLat[]; // polygon vertices placed so far
  center: LonLat | null; // circle centre once placed
  cursor: LonLat | null; // where the mouse is now (for the rubber band)
  error: string | null;
}

export type DrawEvent =
  | { type: 'click'; at: LonLat; nearFirst?: boolean; tooCloseToLast?: boolean }
  | { type: 'move'; at: LonLat }
  | { type: 'dblclick' }
  | { type: 'finish' }
  | { type: 'undo' };

export interface DrawResult {
  state: DrawState;
  /** Set when the shape is complete and valid. */
  done?: ZoneShape;
}

export const initialDrawState = (mode: DrawMode): DrawState => ({ mode, points: [], center: null, cursor: null, error: null });

const roundRadius = (km: number) => (km < 100 ? Math.round(km * 10) / 10 : Math.round(km));

export function reduceDraw(state: DrawState, ev: DrawEvent): DrawResult {
  if (state.mode === 'circle') {
    if (ev.type === 'move') return { state: { ...state, cursor: ev.at } };
    if (ev.type === 'undo') return { state: { ...state, center: null, error: null } };
    if (ev.type === 'click') {
      if (!state.center) return { state: { ...state, center: ev.at, cursor: ev.at, error: null } };
      const radiusKm = roundRadius(haversineKm(state.center, ev.at));
      const shape: ZoneShape = { type: 'circle', center: state.center, radiusKm };
      const check = validateShape(shape);
      if (!check.ok) return { state: { ...state, error: check.error } };
      return { state, done: shape };
    }
    return { state };
  }

  // polygon
  if (ev.type === 'move') return { state: { ...state, cursor: ev.at } };
  if (ev.type === 'undo') return { state: { ...state, points: state.points.slice(0, -1), error: null } };

  const finish = (): DrawResult => {
    const shape: ZoneShape = { type: 'polygon', ring: state.points };
    const check = validateShape(shape);
    if (!check.ok) return { state: { ...state, error: check.error } };
    return { state, done: shape };
  };

  if (ev.type === 'finish' || ev.type === 'dblclick') {
    if (state.points.length < ZONE_LIMITS.polygonMinVertices) return { state: { ...state, error: `Place at least ${ZONE_LIMITS.polygonMinVertices} points first.` } };
    return finish();
  }
  if (ev.type === 'click') {
    if (ev.nearFirst && state.points.length >= ZONE_LIMITS.polygonMinVertices) return finish(); // clicking the first point closes the outline
    if (ev.tooCloseToLast) return { state }; // the second click of a double click
    if (state.points.length >= ZONE_LIMITS.polygonMaxVertices) return { state: { ...state, error: `A zone can have at most ${ZONE_LIMITS.polygonMaxVertices} points. Press Finish.` } };
    return { state: { ...state, points: [...state.points, ev.at], error: null } };
  }
  return { state };
}

export interface DraftGeometry {
  fill: LonLat[] | null; // closed ring
  line: LonLat[] | null; // open polyline (rubber band included)
  points: LonLat[];
}

/** What to draw while the user is still drawing. */
export function draftGeometry(s: DrawState, circleRing: (c: LonLat, km: number) => LonLat[]): DraftGeometry {
  if (s.mode === 'circle') {
    if (!s.center) return { fill: null, line: null, points: [] };
    const km = s.cursor ? Math.max(0.1, haversineKm(s.center, s.cursor)) : 0.1;
    const ring = circleRing(s.center, Math.min(km, ZONE_LIMITS.circleMaxKm));
    return { fill: ring, line: ring, points: [s.center] };
  }
  const pts = s.cursor && s.points.length ? [...s.points, s.cursor] : [...s.points];
  return {
    fill: pts.length >= 3 ? [...pts, pts[0]] : null,
    line: pts.length >= 2 ? pts : null,
    points: s.points,
  };
}

export function drawStatus(s: DrawState): string {
  if (s.error) return s.error;
  if (s.mode === 'circle') {
    if (!s.center) return 'Click the centre of your zone.';
    const km = s.cursor ? haversineKm(s.center, s.cursor) : 0;
    return `Move out and click to set the radius: ${km < 100 ? km.toFixed(1) : Math.round(km)} km. Esc to cancel.`;
  }
  const n = s.points.length;
  if (n === 0) return 'Click to place the first corner of your zone.';
  if (n < 3) return `${n} point${n === 1 ? '' : 's'} placed. Keep clicking to outline the zone.`;
  return `${n} points. Double-click, click the first point, or press Finish to close the zone.`;
}
