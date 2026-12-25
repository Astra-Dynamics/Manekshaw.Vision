export interface RectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface SizeLike {
  width: number;
  height: number;
}

export type TooltipSide = 'right' | 'left' | 'top' | 'bottom';

export interface TooltipPosition {
  left: number;
  top: number;
  side: TooltipSide;
}

export const TOOLTIP_SHOW_DELAY_MS = 200;
export const TOOLTIP_HIDE_DELAY_MS = 0;
export const TOOLTIP_GAP_PX = 8;
export const TOOLTIP_VIEWPORT_MARGIN_PX = 8;
export const TOOLTIP_TOUCH_LONG_PRESS_MS = 450;
export const TOOLTIP_TOUCH_HIDE_MS = 1400;

/**
 * Computes tooltip coordinates relative to the viewport.
 * Prefers `preferredSide` (default: 'right') with an 8px gap and flips
 * if there is insufficient room in the viewport.
 */
export function computeTooltipPosition(
  anchor: RectLike,
  tooltipSize: SizeLike,
  viewport: SizeLike,
  preferredSide: TooltipSide = 'right',
  gap: number = TOOLTIP_GAP_PX,
  margin: number = TOOLTIP_VIEWPORT_MARGIN_PX
): TooltipPosition {
  const fitsRight = anchor.right + gap + tooltipSize.width + margin <= viewport.width;
  const fitsLeft = anchor.left - gap - tooltipSize.width - margin >= 0;
  const fitsTop = anchor.top - gap - tooltipSize.height - margin >= 0;
  const fitsBottom = anchor.bottom + gap + tooltipSize.height + margin <= viewport.height;

  const order: TooltipSide[] =
    preferredSide === 'right'
      ? ['right', 'left', 'top', 'bottom']
      : preferredSide === 'left'
      ? ['left', 'right', 'top', 'bottom']
      : preferredSide === 'top'
      ? ['top', 'bottom', 'right', 'left']
      : ['bottom', 'top', 'right', 'left'];

  const canFit: Record<TooltipSide, boolean> = {
    right: fitsRight,
    left: fitsLeft,
    top: fitsTop,
    bottom: fitsBottom,
  };

  const side = order.find((s) => canFit[s]) ?? preferredSide;

  let left = 0;
  let top = 0;

  if (side === 'right') {
    left = anchor.right + gap;
    top = anchor.top + (anchor.height - tooltipSize.height) / 2;
  } else if (side === 'left') {
    left = anchor.left - gap - tooltipSize.width;
    top = anchor.top + (anchor.height - tooltipSize.height) / 2;
  } else if (side === 'top') {
    left = anchor.left + (anchor.width - tooltipSize.width) / 2;
    top = anchor.top - gap - tooltipSize.height;
  } else {
    left = anchor.left + (anchor.width - tooltipSize.width) / 2;
    top = anchor.bottom + gap;
  }

  const maxLeft = Math.max(margin, viewport.width - tooltipSize.width - margin);
  const maxTop = Math.max(margin, viewport.height - tooltipSize.height - margin);

  return {
    left: Math.round(Math.min(Math.max(margin, left), maxLeft)),
    top: Math.round(Math.min(Math.max(margin, top), maxTop)),
    side,
  };
}

export type TooltipEvent =
  | 'pointerenter'
  | 'pointerleave'
  | 'focus-visible'
  | 'blur'
  | 'escape'
  | 'click'
  | 'longpress';

export interface TooltipTimingDecision {
  visible: boolean;
  delayMs: number;
  autoHideAfterMs?: number;
}

/**
 * Pure state-transition helper for tooltip show/hide timing.
 */
export function resolveTooltipTiming(event: TooltipEvent): TooltipTimingDecision {
  switch (event) {
    case 'pointerenter':
      return { visible: true, delayMs: TOOLTIP_SHOW_DELAY_MS };
    case 'focus-visible':
      return { visible: true, delayMs: 0 };
    case 'longpress':
      return { visible: true, delayMs: 0, autoHideAfterMs: TOOLTIP_TOUCH_HIDE_MS };
    case 'pointerleave':
    case 'blur':
    case 'escape':
    case 'click':
    default:
      return { visible: false, delayMs: TOOLTIP_HIDE_DELAY_MS };
  }
}
