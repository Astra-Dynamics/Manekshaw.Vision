import { describe, expect, it } from 'vitest';
import {
  computeTooltipPosition,
  resolveTooltipTiming,
  TOOLTIP_GAP_PX,
  TOOLTIP_SHOW_DELAY_MS,
  TOOLTIP_TOUCH_HIDE_MS,
} from '../tooltipUtils';

describe('tooltipUtils', () => {
  const viewport = { width: 1000, height: 700 };
  const tipSize = { width: 120, height: 32 };

  it('places tooltip to the right with 8px gap when room is available', () => {
    const anchor = { left: 16, top: 200, right: 44, bottom: 228, width: 28, height: 28 };
    const pos = computeTooltipPosition(anchor, tipSize, viewport, 'right');
    expect(pos.side).toBe('right');
    expect(pos.left).toBe(anchor.right + TOOLTIP_GAP_PX);
    expect(pos.top).toBe(198);
  });

  it('flips to the left when there is no room on the right', () => {
    const anchor = { left: 940, top: 200, right: 968, bottom: 228, width: 28, height: 28 };
    const pos = computeTooltipPosition(anchor, tipSize, viewport, 'right');
    expect(pos.side).toBe('left');
    expect(pos.left).toBe(anchor.left - TOOLTIP_GAP_PX - tipSize.width);
  });

  it('flips to top or bottom on very narrow viewports and stays clamped', () => {
    const narrow = { width: 140, height: 200 };
    const anchor = { left: 50, top: 100, right: 78, bottom: 128, width: 28, height: 28 };
    const pos = computeTooltipPosition(anchor, tipSize, narrow, 'right');
    expect(['top', 'bottom']).toContain(pos.side);
    expect(pos.left).toBeGreaterThanOrEqual(8);
    expect(pos.left + tipSize.width).toBeLessThanOrEqual(narrow.width - 8);
  });

  it('returns correct show/hide timing decisions', () => {
    expect(resolveTooltipTiming('pointerenter')).toEqual({
      visible: true,
      delayMs: TOOLTIP_SHOW_DELAY_MS,
    });
    expect(resolveTooltipTiming('focus-visible')).toEqual({
      visible: true,
      delayMs: 0,
    });
    expect(resolveTooltipTiming('longpress')).toEqual({
      visible: true,
      delayMs: 0,
      autoHideAfterMs: TOOLTIP_TOUCH_HIDE_MS,
    });
    for (const ev of ['pointerleave', 'blur', 'escape', 'click'] as const) {
      expect(resolveTooltipTiming(ev)).toEqual({ visible: false, delayMs: 0 });
    }
  });
});
