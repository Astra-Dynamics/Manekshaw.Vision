import type React from 'react';

// Canva-style compact tactical drag ghost token (DOM-safe: no innerHTML)
export const createCanvaDragGhost = (
  e: React.DragEvent,
  tokenType: string,
  label: string,
  isLight = typeof document !== 'undefined' && document.body.classList.contains('light-theme')
) => {
  const ghost = document.createElement('div');
  ghost.style.position = 'absolute';
  ghost.style.top = '-1000px';
  ghost.style.left = '-1000px';
  ghost.style.width = '140px';
  ghost.style.height = '36px';
  ghost.style.background = isLight ? '#C6613F' : '#0EA5E9';
  ghost.style.color = isLight ? '#FFFFFF' : '#080C14';
  ghost.style.border = isLight ? '1px solid #FAF9F5' : '1px solid #F8FAFC';
  ghost.style.borderRadius = '4px';
  ghost.style.boxShadow = isLight
    ? '0 8px 20px rgba(31, 30, 29, 0.25)'
    : '0 12px 24px rgba(0, 0, 0, 0.7)';
  ghost.style.fontFamily = 'monospace';
  ghost.style.fontSize = '11px';
  ghost.style.fontWeight = '700';
  ghost.style.display = 'flex';
  ghost.style.alignItems = 'center';
  ghost.style.gap = '6px';
  ghost.style.padding = '0 10px';
  ghost.style.zIndex = '99999';
  ghost.style.pointerEvents = 'none';

  const badge = document.createElement('span');
  badge.style.background = isLight ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.25)';
  badge.style.padding = '2px 4px';
  badge.style.borderRadius = '2px';
  badge.style.fontSize = '10px';
  badge.textContent = tokenType;

  const text = document.createElement('span');
  text.style.overflow = 'hidden';
  text.style.textOverflow = 'ellipsis';
  text.style.whiteSpace = 'nowrap';
  text.style.maxWidth = '80px';
  text.textContent = label;

  ghost.replaceChildren(badge, text);
  document.body.appendChild(ghost);
  e.dataTransfer.setDragImage(ghost, 70, 18);
  setTimeout(() => {
    if (document.body.contains(ghost)) {
      document.body.removeChild(ghost);
    }
  }, 0);
};
