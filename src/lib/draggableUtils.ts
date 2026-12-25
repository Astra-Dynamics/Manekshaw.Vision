export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Bounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Fractions {
  fx: number;
  fy: number;
}

export const DEFAULT_DRAG_MARGIN = 8;
export const DRAG_THRESHOLD_PX = 5;

/**
 * Clamps a floating element's top-left position inside `bounds` with `margin`.
 * Handles tiny maps gracefully by pinning inside the top-left margin.
 */
export function clampPosition(
  pos: Point,
  elSize: Size,
  bounds: Bounds,
  margin: number = DEFAULT_DRAG_MARGIN
): Point {
  const minX = bounds.left + margin;
  const minY = bounds.top + margin;
  const maxX = Math.max(minX, bounds.left + bounds.width - elSize.width - margin);
  const maxY = Math.max(minY, bounds.top + bounds.height - elSize.height - margin);

  return {
    x: Math.round(Math.min(Math.max(minX, pos.x), maxX)),
    y: Math.round(Math.min(Math.max(minY, pos.y), maxY)),
  };
}

/**
 * Converts a clamped pixel position to [0, 1] fractions of the movable area.
 */
export function toFractions(
  pos: Point,
  elSize: Size,
  bounds: Bounds,
  margin: number = DEFAULT_DRAG_MARGIN
): Fractions {
  const minX = bounds.left + margin;
  const minY = bounds.top + margin;
  const spanX = Math.max(0, bounds.width - elSize.width - margin * 2);
  const spanY = Math.max(0, bounds.height - elSize.height - margin * 2);

  const fx = spanX === 0 ? 0 : Math.min(1, Math.max(0, (pos.x - minX) / spanX));
  const fy = spanY === 0 ? 0 : Math.min(1, Math.max(0, (pos.y - minY) / spanY));

  return {
    fx: Number(fx.toFixed(4)),
    fy: Number(fy.toFixed(4)),
  };
}

/**
 * Converts [0, 1] fractions back into a clamped pixel position within `bounds`.
 */
export function fromFractions(
  frac: Fractions,
  elSize: Size,
  bounds: Bounds,
  margin: number = DEFAULT_DRAG_MARGIN
): Point {
  const minX = bounds.left + margin;
  const minY = bounds.top + margin;
  const spanX = Math.max(0, bounds.width - elSize.width - margin * 2);
  const spanY = Math.max(0, bounds.height - elSize.height - margin * 2);

  const safeFx = Number.isFinite(frac.fx) ? Math.min(1, Math.max(0, frac.fx)) : 0;
  const safeFy = Number.isFinite(frac.fy) ? Math.min(1, Math.max(0, frac.fy)) : 1;

  return clampPosition(
    {
      x: minX + safeFx * spanX,
      y: minY + safeFy * spanY,
    },
    elSize,
    bounds,
    margin
  );
}

/**
 * Loads a saved fractional position from storage, validating shape and bounds.
 * Falls back to `defaultPos` (clamped) if missing, corrupt, or invalid.
 */
export function loadPosition(
  storageKey: string,
  defaultPos: Point,
  elSize: Size,
  bounds: Bounds,
  margin: number = DEFAULT_DRAG_MARGIN,
  storage?: Pick<Storage, 'getItem'> | null
): Point {
  const fallback = clampPosition(defaultPos, elSize, bounds, margin);
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(storageKey);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<Fractions> | null;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.fx !== 'number' ||
      typeof parsed.fy !== 'number' ||
      !Number.isFinite(parsed.fx) ||
      !Number.isFinite(parsed.fy) ||
      parsed.fx < 0 ||
      parsed.fx > 1 ||
      parsed.fy < 0 ||
      parsed.fy > 1
    ) {
      return fallback;
    }
    return fromFractions({ fx: parsed.fx, fy: parsed.fy }, elSize, bounds, margin);
  } catch {
    return fallback;
  }
}
