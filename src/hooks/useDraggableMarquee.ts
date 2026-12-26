import { useEffect, useRef, useState } from 'react';

function wrapOffset(offset: number, halfWidth: number): number {
  if (halfWidth <= 0) return 0;
  let next = offset % halfWidth;
  if (next > 0) next -= halfWidth;
  return next;
}

/**
 * Shared drag-to-scrub + pause-on-hover infinite marquee hook.
 * Expects the track element to contain two identical halves for seamless looping.
 */
export function useDraggableMarquee(durationSeconds: number, enabled = true) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const offsetRef = useRef(0);
  const hoveredRef = useRef(false);
  const draggingRef = useRef(false);
  const startXRef = useRef(0);
  const startOffsetRef = useRef(0);
  const didDragRef = useRef(false);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    let rafId = 0;
    let lastTime = performance.now();

    const step = (now: number) => {
      const dt = Math.min(now - lastTime, 100) / 1000;
      lastTime = now;

      const el = trackRef.current;
      if (el && !hoveredRef.current && !draggingRef.current && durationSeconds > 0) {
        const halfWidth = el.scrollWidth / 2;
        if (halfWidth > 0) {
          const pxPerSec = halfWidth / durationSeconds;
          offsetRef.current = wrapOffset(offsetRef.current - pxPerSec * dt, halfWidth);
          el.style.transform = `translate3d(${offsetRef.current}px, 0, 0)`;
        }
      }
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [durationSeconds, enabled]);

  const onPointerEnter = () => {
    hoveredRef.current = true;
  };

  const onPointerLeave = () => {
    hoveredRef.current = false;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    draggingRef.current = true;
    didDragRef.current = false;
    startXRef.current = e.clientX;
    startOffsetRef.current = offsetRef.current;
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    const dx = e.clientX - startXRef.current;
    if (Math.abs(dx) > 4) didDragRef.current = true;

    const el = trackRef.current;
    if (!el) return;
    const halfWidth = el.scrollWidth / 2;
    offsetRef.current = wrapOffset(startOffsetRef.current + dx, halfWidth);
    el.style.transform = `translate3d(${offsetRef.current}px, 0, 0)`;
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setIsDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if capture already released
    }
  };

  const onClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (didDragRef.current) {
      e.preventDefault();
      e.stopPropagation();
      didDragRef.current = false;
    }
  };

  return {
    trackRef,
    isDragging,
    trackHandlers: {
      onPointerEnter,
      onPointerLeave,
      onPointerDown,
      onPointerMove,
      onPointerUp: endDrag,
      onPointerCancel: endDrag,
      onClickCapture,
    },
  };
}
