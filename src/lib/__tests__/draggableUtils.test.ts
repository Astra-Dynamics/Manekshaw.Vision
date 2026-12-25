import { describe, expect, it } from 'vitest';
import {
  clampPosition,
  fromFractions,
  loadPosition,
  toFractions,
} from '../draggableUtils';

function mockStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
  };
}

describe('draggableUtils', () => {
  const el = { width: 132, height: 32 };
  const bounds = { left: 0, top: 84, width: 1000, height: 716 };

  it('clamps positions strictly inside bounds with 8px margin', () => {
    expect(clampPosition({ x: -50, y: 10 }, el, bounds, 8)).toEqual({ x: 8, y: 92 });
    expect(clampPosition({ x: 1200, y: 950 }, el, bounds, 8)).toEqual({
      x: 1000 - 132 - 8,
      y: 84 + 716 - 32 - 8,
    });
  });

  it('handles tiny map bounds without producing negative or NaN coordinates', () => {
    const tiny = { left: 0, top: 0, width: 80, height: 20 };
    expect(clampPosition({ x: 50, y: 50 }, el, tiny, 8)).toEqual({ x: 8, y: 8 });
    const frac = toFractions({ x: 8, y: 8 }, el, tiny, 8);
    expect(frac).toEqual({ fx: 0, fy: 0 });
    expect(fromFractions(frac, el, tiny, 8)).toEqual({ x: 8, y: 8 });
  });

  it('round-trips positions across resize via fractions', () => {
    const start = { x: 434, y: 426 };
    const frac = toFractions(start, el, bounds, 8);
    expect(fromFractions(frac, el, bounds, 8)).toEqual(start);

    const smaller = { left: 0, top: 84, width: 400, height: 500 };
    const resized = fromFractions(frac, el, smaller, 8);
    expect(resized.x).toBeGreaterThanOrEqual(8);
    expect(resized.x + el.width).toBeLessThanOrEqual(smaller.width - 8);
    expect(resized.y).toBeGreaterThanOrEqual(84 + 8);
    expect(resized.y + el.height).toBeLessThanOrEqual(84 + 500 - 8);
  });

  it('falls back to clamped default on missing or corrupt stored data', () => {
    const def = { x: 12, y: 740 };
    expect(loadPosition('mv.chokepointsBtn.v1', def, el, bounds, 8, mockStorage())).toEqual(def);
    expect(loadPosition('mv.chokepointsBtn.v1', def, el, bounds, 8, mockStorage({ 'mv.chokepointsBtn.v1': '{bad json' }))).toEqual(def);
    expect(loadPosition('mv.chokepointsBtn.v1', def, el, bounds, 8, mockStorage({ 'mv.chokepointsBtn.v1': JSON.stringify({ fx: 2, fy: 0.5 }) }))).toEqual(def);
    expect(loadPosition('mv.chokepointsBtn.v1', def, el, bounds, 8, mockStorage({ 'mv.chokepointsBtn.v1': JSON.stringify({ fx: 1, fy: 0 }) }))).toEqual({
      x: 1000 - 132 - 8,
      y: 84 + 8,
    });
  });
});
