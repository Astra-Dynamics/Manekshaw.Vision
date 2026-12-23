import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  PenTool,
  MessageSquare,
  Inbox,
  ToggleLeft,
  UserPlus,
  Accessibility,
  Timer,
  PanelRight,
  Globe,
  GitBranch,
  Settings,
  List,
  Scan
} from 'lucide-react';
import './ManVisToolbar.css';

export interface ManVisToolbarProps {
  isOpen: boolean;
  onClose: () => void;
  activeViewLabel?: string;
  onAction?: (actionId: string) => void;
}

interface ToolbarItem {
  id: string;
  group: 'Collaboration' | 'Development';
  label: string;
  shortcut?: string;
  icon: React.ReactNode;
}

interface ShortcutItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  badge?: string;
  badgeTone?: 'red' | 'blue';
}

const SHORTCUTS: ShortcutItem[] = [
  { id: 'draw-a-zone', label: 'Draw-a-Zone', icon: <PenTool size={17} /> },
  { id: 'comment', label: 'Comment', icon: <MessageSquare size={17} /> },
  { id: 'inbox', label: 'Inbox', icon: <Inbox size={17} /> },
  { id: 'flags-explorer', label: 'Flags Explorer', icon: <ToggleLeft size={17} /> },
  { id: 'share', label: 'Share', icon: <UserPlus size={17} /> },
  { id: 'accessibility', label: 'Accessibility', icon: <Accessibility size={17} />, badge: '28', badgeTone: 'red' },
  { id: 'performance', label: 'Performance', icon: <Timer size={17} /> },
  { id: 'layout', label: 'Layout', icon: <PanelRight size={17} />, badge: '6', badgeTone: 'blue' },
  { id: 'global-view', label: 'Global View', icon: <Globe size={17} /> },
  { id: 'switch-branch', label: 'Switch Branch', icon: <GitBranch size={17} /> },
  { id: 'settings', label: 'Settings', icon: <Settings size={17} /> }
];

const COMMAND_ITEMS: ToolbarItem[] = [
  {
    id: 'draw-a-zone',
    group: 'Collaboration',
    label: 'Draw-a-Zone',
    shortcut: 'Z',
    icon: <PenTool size={16} className="mv-vt-item-icon" />
  },
  {
    id: 'comment',
    group: 'Collaboration',
    label: 'Comment',
    shortcut: 'C',
    icon: <MessageSquare size={16} className="mv-vt-item-icon" />
  },
  {
    id: 'inbox',
    group: 'Collaboration',
    label: 'Inbox',
    icon: <Inbox size={16} className="mv-vt-item-icon" />
  },
  {
    id: 'flags-explorer',
    group: 'Collaboration',
    label: 'Flags Explorer...',
    icon: <ToggleLeft size={16} className="mv-vt-item-icon" />
  },
  {
    id: 'share',
    group: 'Collaboration',
    label: 'Share',
    icon: <UserPlus size={16} className="mv-vt-item-icon" />
  },
  {
    id: 'switch-branch',
    group: 'Collaboration',
    label: 'Switch Branch...',
    icon: <GitBranch size={16} className="mv-vt-item-icon" />
  },
  {
    id: 'my-logs',
    group: 'Development',
    label: 'My Logs',
    icon: <List size={16} className="mv-vt-item-icon" />
  },
  {
    id: 'tracing',
    group: 'Development',
    label: 'Tracing...',
    icon: <Scan size={16} className="mv-vt-item-icon" />
  }
];

export const ManVisToolbar: React.FC<ManVisToolbarProps> = ({
  isOpen,
  onClose,
  activeViewLabel = 'feat/manvis-toolbar',
  onAction
}) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [activeFeedback, setActiveFeedback] = useState<string | null>(null);
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);

  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dragStateRef = useRef<{
    dragging: boolean;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  }>({ dragging: false, startX: 0, startY: 0, originX: 0, originY: 0 });

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return COMMAND_ITEMS;
    return COMMAND_ITEMS.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q)
    );
  }, [query]);

  const collaborationItems = useMemo(
    () => filteredItems.filter((item) => item.group === 'Collaboration'),
    [filteredItems]
  );

  const developmentItems = useMemo(
    () => filteredItems.filter((item) => item.group === 'Development'),
    [filteredItems]
  );

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setSelectedIndex(0);
    setActiveFeedback(null);
    // Center on open
    const width = Math.min(640, window.innerWidth - 24);
    const height = Math.min(520, window.innerHeight - 32);
    setPosition({
      x: Math.max(12, Math.round((window.innerWidth - width) / 2)),
      y: Math.max(16, Math.round((window.innerHeight - height) / 2))
    });
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 10);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      if (!dragStateRef.current.dragging) return;
      const rect = panelRef.current?.getBoundingClientRect();
      const width = rect?.width ?? 640;
      const height = rect?.height ?? 520;
      const nextX = dragStateRef.current.originX + (e.clientX - dragStateRef.current.startX);
      const nextY = dragStateRef.current.originY + (e.clientY - dragStateRef.current.startY);
      setPosition({
        x: Math.min(Math.max(8, nextX), Math.max(8, window.innerWidth - width - 8)),
        y: Math.min(Math.max(8, nextY), Math.max(8, window.innerHeight - height - 8))
      });
    };

    const onPointerUp = () => {
      dragStateRef.current.dragging = false;
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  const triggerAction = (id: string, label: string) => {
    setActiveFeedback(label);
    onAction?.(id);
  };

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, input')) return;
    const rect = panelRef.current?.getBoundingClientRect();
    const currentX = position?.x ?? rect?.left ?? 0;
    const currentY = position?.y ?? rect?.top ?? 0;
    dragStateRef.current = {
      dragging: true,
      startX: e.clientX,
      startY: e.clientY,
      originX: currentX,
      originY: currentY
    };
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (filteredItems.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % filteredItems.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + filteredItems.length) % filteredItems.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filteredItems[selectedIndex];
      if (target) triggerAction(target.id, target.label);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="mv-vercel-toolbar-backdrop" aria-hidden={!isOpen}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="false"
        aria-label="ManVis Toolbar"
        className="mv-vercel-toolbar"
        style={
          position
            ? { left: `${position.x}px`, top: `${position.y}px` }
            : { left: '50%', top: '50%', transform: 'translate(-50%, -50%)' }
        }
        onKeyDown={handleKeyDown}
      >
        <div className="mv-vt-header" onPointerDown={handleHeaderPointerDown}>
          <div className="mv-vt-drag-bar">
            <span className="mv-vt-badge">ManVis Toolbar</span>
            {activeFeedback && (
              <span className="mv-vt-status-toast">Selected: {activeFeedback}</span>
            )}
          </div>

          <div className="mv-vt-input-row">
            <input
              ref={inputRef}
              type="text"
              className="mv-vt-input"
              placeholder="What do you need?"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Toolbar command search"
            />
            <button
              type="button"
              className="mv-vt-kbd"
              onClick={onClose}
              title="Close (Esc or Alt+/)"
            >
              Esc
            </button>
          </div>
        </div>

        <div className="mv-vt-body">
          {!query.trim() && (
            <>
              <div className="mv-vt-context-row">
                <div className="mv-vt-context-left">
                  <span className="mv-vt-green-dot" aria-hidden="true" />
                  <div>
                    <div className="mv-vt-context-title">View Branch</div>
                    <div className="mv-vt-context-sub">{activeViewLabel}</div>
                  </div>
                </div>
                <div className="mv-vt-avatars" aria-hidden="true">
                  <span className="mv-vt-avatar">
                    <img src="/logo.webp" alt="" />
                  </span>
                  <span className="mv-vt-avatar">MV</span>
                </div>
              </div>

              <div className="mv-vt-section-label">Shortcuts</div>
              <div className="mv-vt-shortcuts" role="toolbar" aria-label="Toolbar shortcuts">
                {SHORTCUTS.map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    className="mv-vt-shortcut-btn"
                    title={sc.label}
                    aria-label={sc.label}
                    onClick={() => triggerAction(sc.id, sc.label)}
                  >
                    {sc.icon}
                    {sc.badge && (
                      <span
                        className={`mv-vt-shortcut-pill ${
                          sc.badgeTone === 'red'
                            ? 'mv-vt-shortcut-pill--red'
                            : 'mv-vt-shortcut-pill--blue'
                        }`}
                      >
                        {sc.badge}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </>
          )}

          {collaborationItems.length > 0 && (
            <>
              <div className="mv-vt-section-label">Collaboration</div>
              {collaborationItems.map((item) => {
                const flatIdx = filteredItems.indexOf(item);
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`mv-vt-item${flatIdx === selectedIndex ? ' is-selected' : ''}`}
                    onMouseEnter={() => setSelectedIndex(flatIdx)}
                    onClick={() => triggerAction(item.id, item.label)}
                  >
                    <span className="mv-vt-item-left">
                      {item.icon}
                      <span>{item.label}</span>
                    </span>
                    {item.shortcut && <span className="mv-vt-kbd">{item.shortcut}</span>}
                  </button>
                );
              })}
            </>
          )}

          {developmentItems.length > 0 && (
            <>
              <div className="mv-vt-section-label">Development</div>
              {developmentItems.map((item) => {
                const flatIdx = filteredItems.indexOf(item);
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`mv-vt-item${flatIdx === selectedIndex ? ' is-selected' : ''}`}
                    onMouseEnter={() => setSelectedIndex(flatIdx)}
                    onClick={() => triggerAction(item.id, item.label)}
                  >
                    <span className="mv-vt-item-left">
                      {item.icon}
                      <span>{item.label}</span>
                    </span>
                    {item.shortcut && <span className="mv-vt-kbd">{item.shortcut}</span>}
                  </button>
                );
              })}
            </>
          )}

          {filteredItems.length === 0 && (
            <div className="mv-vt-empty">No matching toolbar commands.</div>
          )}
        </div>
      </div>
    </div>
  );
};
