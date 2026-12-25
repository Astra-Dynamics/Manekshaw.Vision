import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  computeTooltipPosition,
  resolveTooltipTiming,
  TOOLTIP_TOUCH_LONG_PRESS_MS,
  type TooltipPosition,
  type TooltipSide,
} from '../lib/tooltipUtils';

export interface PillTooltipProps {
  label: string;
  shortcut?: string;
  side?: TooltipSide;
  /** Allow wrapping to up to 2 lines (max width 240px) — used for LayerDock info buttons. */
  wrap?: boolean;
  children: React.ReactElement;
}

export const PillTooltip: React.FC<PillTooltipProps> = ({
  label,
  shortcut,
  side = 'right',
  wrap = false,
  children,
}) => {
  const tooltipId = useId();
  const anchorRef = useRef<HTMLElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const showTimerRef = useRef<number | null>(null);
  const touchPressTimerRef = useRef<number | null>(null);
  const autoHideTimerRef = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<TooltipPosition>({ left: -9999, top: -9999, side });

  const clearTimers = useCallback(() => {
    if (showTimerRef.current !== null) {
      window.clearTimeout(showTimerRef.current);
      showTimerRef.current = null;
    }
    if (touchPressTimerRef.current !== null) {
      window.clearTimeout(touchPressTimerRef.current);
      touchPressTimerRef.current = null;
    }
    if (autoHideTimerRef.current !== null) {
      window.clearTimeout(autoHideTimerRef.current);
      autoHideTimerRef.current = null;
    }
  }, []);

  const hideNow = useCallback(() => {
    clearTimers();
    setOpen(false);
  }, [clearTimers]);

  const scheduleEvent = useCallback(
    (event: Parameters<typeof resolveTooltipTiming>[0]) => {
      clearTimers();
      const decision = resolveTooltipTiming(event);
      if (!decision.visible) {
        setOpen(false);
        return;
      }
      if (decision.delayMs > 0) {
        showTimerRef.current = window.setTimeout(() => {
          setOpen(true);
        }, decision.delayMs);
      } else {
        setOpen(true);
      }
      if (decision.autoHideAfterMs) {
        autoHideTimerRef.current = window.setTimeout(() => {
          setOpen(false);
        }, decision.autoHideAfterMs);
      }
    },
    [clearTimers]
  );

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hideNow();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, hideNow]);

  useEffect(() => () => clearTimers(), [clearTimers]);

  useLayoutEffect(() => {
    if (!open || !anchorRef.current || !tooltipRef.current) return;
    const anchorRect = anchorRef.current.getBoundingClientRect();
    const ttRect = tooltipRef.current.getBoundingClientRect();
    const next = computeTooltipPosition(
      anchorRect,
      { width: ttRect.width, height: ttRect.height },
      { width: window.innerWidth, height: window.innerHeight },
      side
    );
    setPos(next);
  }, [open, side, label, shortcut]);

  const childProps = children.props as Record<string, any>;
  const mergedDescribedBy = [childProps['aria-describedby'], open ? tooltipId : undefined]
    .filter(Boolean)
    .join(' ') || undefined;

  const cloned = React.cloneElement(children, {
    ref: (node: HTMLElement | null) => {
      anchorRef.current = node;
      const origRef = (children as any).ref;
      if (typeof origRef === 'function') origRef(node);
      else if (origRef && typeof origRef === 'object') origRef.current = node;
    },
    'aria-describedby': mergedDescribedBy,
    onPointerEnter: (e: React.PointerEvent) => {
      childProps.onPointerEnter?.(e);
      if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
        scheduleEvent('pointerenter');
      }
    },
    onPointerLeave: (e: React.PointerEvent) => {
      childProps.onPointerLeave?.(e);
      scheduleEvent('pointerleave');
    },
    onFocus: (e: React.FocusEvent) => {
      childProps.onFocus?.(e);
      if (e.target.matches(':focus-visible')) {
        scheduleEvent('focus-visible');
      }
    },
    onBlur: (e: React.FocusEvent) => {
      childProps.onBlur?.(e);
      scheduleEvent('blur');
    },
    onClick: (e: React.MouseEvent) => {
      childProps.onClick?.(e);
      scheduleEvent('click');
    },
    onTouchStart: (e: React.TouchEvent) => {
      childProps.onTouchStart?.(e);
      clearTimers();
      touchPressTimerRef.current = window.setTimeout(() => {
        scheduleEvent('longpress');
      }, TOOLTIP_TOUCH_LONG_PRESS_MS);
    },
    onTouchEnd: (e: React.TouchEvent) => {
      childProps.onTouchEnd?.(e);
      if (touchPressTimerRef.current !== null) {
        window.clearTimeout(touchPressTimerRef.current);
        touchPressTimerRef.current = null;
      }
    },
    onTouchCancel: (e: React.TouchEvent) => {
      childProps.onTouchCancel?.(e);
      hideNow();
    },
  });

  const portal =
    open && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={tooltipRef}
            id={tooltipId}
            role="tooltip"
            data-side={pos.side}
            className={`pill-tooltip ${wrap ? 'pill-tooltip-wrap' : ''}`}
            style={{
              left: `${pos.left}px`,
              top: `${pos.top}px`,
              maxWidth: wrap ? '240px' : '220px',
            }}
          >
            <span className="pill-tooltip-label">{label}</span>
            {shortcut && <kbd className="pill-tooltip-kbd">{shortcut}</kbd>}
          </div>,
          document.body
        )
      : null;

  return (
    <>
      {cloned}
      {portal}
    </>
  );
};

export default PillTooltip;
