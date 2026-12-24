import { describe, expect, it } from 'vitest';
import { draftGeometry, drawStatus, initialDrawState, reduceDraw, type DrawEvent, type DrawState } from '../zoneDrawing';
import { circleToRing, haversineKm, ZONE_LIMITS, type LonLat } from '../geofence';

const run = (s: DrawState, ...evs: DrawEvent[]) => {
  let state = s;
  let done;
  for (const e of evs) {
    const r = reduceDraw(state, e);
    state = r.state;
    if (r.done) done = r.done;
  }
  return { state, done };
};
const click = (lon: number, lat: number, extra: Partial<Extract<DrawEvent, { type: 'click' }>> = {}): DrawEvent => ({ type: 'click', at: [lon, lat], ...extra });

describe('circle drawing', () => {
  it('centre, then radius from the second click', () => {
    const { done, state } = run(initialDrawState('circle'), click(56.3, 26.5), { type: 'move', at: [56.9, 26.5] }, click(56.9, 26.5));
    expect(state.center).toEqual([56.3, 26.5]);
    expect(done?.type).toBe('circle');
    if (done?.type === 'circle') expect(Math.abs(done.radiusKm - haversineKm([56.3, 26.5], [56.9, 26.5]))).toBeLessThan(1);
  });
  it('refuses a circle that is too small or too big and keeps drawing', () => {
    const tiny = run(initialDrawState('circle'), click(0, 0), click(0.001, 0));
    expect(tiny.done).toBeUndefined();
    expect(tiny.state.error).toMatch(/at least/);
    const huge = run(initialDrawState('circle'), click(0, 0), click(40, 0));
    expect(huge.done).toBeUndefined();
    expect(huge.state.error).toMatch(/at most/);
  });
  it('undo removes the centre', () => {
    expect(run(initialDrawState('circle'), click(1, 1), { type: 'undo' }).state.center).toBeNull();
  });
});

describe('polygon drawing', () => {
  const square: LonLat[] = [[55.5, 25.5], [57.5, 25.5], [57.5, 27.2], [55.5, 27.2]];
  it('places points then finishes with Finish, double-click or clicking the first point', () => {
    const pts = square.map(([x, y]) => click(x, y));
    expect(run(initialDrawState('polygon'), ...pts, { type: 'finish' }).done).toEqual({ type: 'polygon', ring: square });
    expect(run(initialDrawState('polygon'), ...pts, { type: 'dblclick' }).done?.type).toBe('polygon');
    expect(run(initialDrawState('polygon'), ...pts, click(55.5, 25.5, { nearFirst: true })).done?.type).toBe('polygon');
  });
  it('needs three points', () => {
    const r = run(initialDrawState('polygon'), click(0, 0), click(1, 0), { type: 'finish' });
    expect(r.done).toBeUndefined();
    expect(r.state.error).toMatch(/at least 3/);
    // clicking the first point with fewer than 3 points just adds a point
    expect(run(initialDrawState('polygon'), click(0, 0), click(1, 0), click(0, 0, { nearFirst: true })).state.points).toHaveLength(3);
  });
  it('a crossing outline is rejected with a helpful message and the user can undo and fix it', () => {
    const r = run(initialDrawState('polygon'), click(0, 0), click(2, 2), click(2, 0), click(0, 2), { type: 'finish' });
    expect(r.done).toBeUndefined();
    expect(r.state.error).toMatch(/crosses itself/);
    const fixed = run(r.state, { type: 'undo' }, click(0, 2), { type: 'finish' });
    expect(fixed.state.points).toHaveLength(4);
  });
  it('ignores the duplicate click of a double-click and caps the vertex count', () => {
    const r = run(initialDrawState('polygon'), click(0, 0), click(1, 0), click(1, 0, { tooCloseToLast: true }));
    expect(r.state.points).toHaveLength(2);
    let s = initialDrawState('polygon');
    for (let i = 0; i < ZONE_LIMITS.polygonMaxVertices + 3; i++) s = reduceDraw(s, click(i / 100, Math.sin(i) / 100)).state;
    expect(s.points).toHaveLength(ZONE_LIMITS.polygonMaxVertices);
    expect(s.error).toMatch(/at most/);
  });
  it('undo removes the last point', () => {
    expect(run(initialDrawState('polygon'), click(0, 0), click(1, 0), { type: 'undo' }).state.points).toEqual([[0, 0]]);
  });
});

describe('draft rendering and status text', () => {
  it('polygon draft includes the rubber band to the cursor', () => {
    const s = run(initialDrawState('polygon'), click(0, 0), click(1, 0), { type: 'move', at: [1, 1] }).state;
    const g = draftGeometry(s, circleToRing);
    expect(g.line).toEqual([[0, 0], [1, 0], [1, 1]]);
    expect(g.fill).toHaveLength(4);
    expect(g.points).toHaveLength(2);
  });
  it('circle draft previews the radius under the cursor', () => {
    const s = run(initialDrawState('circle'), click(56.3, 26.5), { type: 'move', at: [56.9, 26.5] }).state;
    const g = draftGeometry(s, circleToRing);
    expect(g.fill!.length).toBeGreaterThan(30);
    expect(drawStatus(s)).toMatch(/radius: \d+(\.\d)? km/);
  });
  it('guides the user at every step', () => {
    expect(drawStatus(initialDrawState('circle'))).toMatch(/centre/);
    expect(drawStatus(initialDrawState('polygon'))).toMatch(/first corner/);
    const s3 = run(initialDrawState('polygon'), click(0, 0), click(1, 0), click(1, 1)).state;
    expect(drawStatus(s3)).toMatch(/Double-click/);
  });
});
