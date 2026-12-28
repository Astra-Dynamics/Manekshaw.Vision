import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  clampPosition,
  DEFAULT_DRAG_MARGIN,
  DRAG_THRESHOLD_PX,
  fromFractions,
  loadPosition,
  toFractions,
  type Bounds,
  type Fractions,
  type Point,
  type Size,
} from '../lib/draggableUtils';

export interface UseDraggableOptions {
  storageKey: string;
  getBounds: () => Bounds;
  getDefaultPosition: (bounds: Bounds, elSize: Size) => Point;
  margin?: number;
  /** External deps (e.g. theme, desk open, 3D) that trigger re-clamping. */
  reclampDeps?: unknown[];
}

export interface UseDraggableResult {
  ref: React.RefObject<HTMLButtonElement>;
  position: Point;
  isDragging: boolean;
  announcement: string;
  wasDraggedRef: React.MutableRefObject<boolean>;
  handlers: {
    onPointerDown: (e: React.PointerEvent) => void;
    onPointerMove: (e: React.PointerEvent) => void;
    onPointerUp: (e: React.PointerEvent) => void;
    onPointerCancel: (e: React.PointerEvent) => void;
    onKeyDown: (e: React.KeyboardEvent) => void;
  };
  resetToDefault: () => void;
}

export function useDraggable({
  storageKey,
  getBounds,
  getDefaultPosition,
  margin = DEFAULT_DRAG_MARGIN,
  reclampDeps = [],
}: UseDraggableOptions): UseDraggableResult {
  const ref = useRef<HTMLButtonElement>(null);
  const fracRef = useRef<Fractions | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    active: boolean;
  } | null>(null);
  const wasDraggedRef = useRef(false);

  const [position, setPosition] = useState<Point>({ x: 12, y: 700 });
  const [isDragging, setIsDragging] = useState(false);
  const [announcement, setAnnouncement] = useState('');

  const getElSize = useCallback((): Size => {
    const el = ref.current;
    if (!el) return { width: 132, height: 32 };
    const rect = el.getBoundingClientRect();
    return {
      width: rect.width || 132,
      height: rect.height || 32,
    };
  }, []);

  const persist = useCallback(
    (pos: Point, elSize: Size, bounds: Bounds) => {
      const frac = toFractions(pos, elSize, bounds, margin);
      fracRef.current = frac;
      try {
        localStorage.setItem(storageKey, JSON.stringify(frac));
      } catch {}
    },
    [storageKey, margin]
  );

  const syncFromBounds = useCallback(() => {
    const bounds = getBounds();
    const elSize = getElSize();
    const defaultPos = getDefaultPosition(bounds, elSize);
    if (fracRef.current) {
      setPosition(fromFractions(fracRef.current, elSize, bounds, margin));
    } else {
      const storage = typeof window !== 'undefined' ? window.localStorage : null;
      const loaded = loadPosition(storageKey, defaultPos, elSize, bounds, margin, storage);
      fracRef.current = toFractions(loaded, elSize, bounds, margin);
      setPosition(loaded);
    }
  }, [getBounds, getElSize, getDefaultPosition, storageKey, margin]);

  useEffect(() => {
    syncFromBounds();
    const onResize = () => syncFromBounds();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
    // reclampDeps is a caller-supplied dependency array spread
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncFromBounds, ...reclampDeps]);

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      wasDraggedRef.current = false;
      dragStateRef.current = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        originX: position.x,
        originY: position.y,
        active: false,
      };
      try {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      } catch {}
    },
    [position]
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      const st = dragStateRef.current;
      if (!st || st.pointerId !== e.pointerId) return;
      const dx = e.clientX - st.startClientX;
      const dy = e.clientY - st.startClientY;

      if (!st.active) {
        if (dx * dx + dy * dy < DRAG_THRESHOLD_PX * DRAG_THRESHOLD_PX) return;
        st.active = true;
        wasDraggedRef.current = true;
        setIsDragging(true);
      }

      const bounds = getBounds();
      const elSize = getElSize();
      const clamped = clampPosition(
        { x: st.originX + dx, y: st.originY + dy },
        elSize,
        bounds,
        margin
      );
      setPosition(clamped);
    },
    [getBounds, getElSize, margin]
  );

  const finishDrag = useCallback(
    (e: React.PointerEvent) => {
      const st = dragStateRef.current;
      if (!st || st.pointerId !== e.pointerId) return;
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {}
      dragStateRef.current = null;
      if (st.active) {
        setIsDragging(false);
        const bounds = getBounds();
        const elSize = getElSize();
        setPosition((curr) => {
          const clamped = clampPosition(curr, elSize, bounds, margin);
          persist(clamped, elSize, bounds);
          return clamped;
        });
        setAnnouncement('Chokepoints button moved');
      }
    },
    [getBounds, getElSize, margin, persist]
  );

  const resetToDefault = useCallback(() => {
    const bounds = getBounds();
    const elSize = getElSize();
    const def = clampPosition(getDefaultPosition(bounds, elSize), elSize, bounds, margin);
    setPosition(def);
    persist(def, elSize, bounds);
    setAnnouncement('Chokepoints button reset to default position');
  }, [getBounds, getElSize, getDefaultPosition, margin, persist]);

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const step = e.shiftKey ? 40 : 10;
      let dx = 0;
      let dy = 0;
      if (e.key === 'ArrowLeft') dx = -step;
      else if (e.key === 'ArrowRight') dx = step;
      else if (e.key === 'ArrowUp') dy = -step;
      else if (e.key === 'ArrowDown') dy = step;
      else if (e.key === 'Home') {
        e.preventDefault();
        resetToDefault();
        return;
      } else {
        return;
      }

      e.preventDefault();
      const bounds = getBounds();
      const elSize = getElSize();
      const next = clampPosition({ x: position.x + dx, y: position.y + dy }, elSize, bounds, margin);
      setPosition(next);
      persist(next, elSize, bounds);
      setAnnouncement(`Chokepoints button moved to ${next.x}, ${next.y}`);
    },
    [position, getBounds, getElSize, margin, persist, resetToDefault]
  );

  return {
    ref,
    position,
    isDragging,
    announcement,
    wasDraggedRef,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: finishDrag,
      onPointerCancel: finishDrag,
      onKeyDown,
    },
    resetToDefault,
  };
}
