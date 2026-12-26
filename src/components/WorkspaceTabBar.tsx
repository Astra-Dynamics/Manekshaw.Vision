import React, { useState, useRef, useEffect } from 'react';
import { Plus, X } from 'lucide-react';
import { WorkspaceTab, ThemeMode } from '../types';

interface WorkspaceTabBarProps {
  tabs: WorkspaceTab[];
  activeTabId: string;
  onSelectTab: (tabId: string) => void;
  onNewTab: () => void;
  onCloseTab: (tabId: string) => void;
  onRenameTab: (tabId: string, newTitle: string) => void;
  theme: ThemeMode;
}

export const WorkspaceTabBar: React.FC<WorkspaceTabBarProps> = ({
  tabs,
  activeTabId,
  onSelectTab,
  onNewTab,
  onCloseTab,
  onRenameTab,
  theme
}) => {
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState<string>('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (editingTabId && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editingTabId]);

  const handleStartRename = (e: React.MouseEvent, tab: WorkspaceTab) => {
    e.stopPropagation();
    setEditingTabId(tab.id);
    setEditingTitle(tab.title);
  };

  const handleSaveRename = (tabId: string) => {
    const trimmed = editingTitle.trim();
    if (trimmed) {
      onRenameTab(tabId, trimmed);
    }
    setEditingTabId(null);
  };

  const handleKeyDown = (e: React.KeyboardEvent, tabId: string) => {
    if (e.key === 'Enter') {
      handleSaveRename(tabId);
    } else if (e.key === 'Escape') {
      setEditingTabId(null);
    }
  };

  const isDark = theme === 'dark';

  return (
    <div
      className="w-full shrink-0 select-none overflow-x-auto relative transition-colors"
      style={{
        height: '32px',
        padding: '4px 10px 0 10px',
        display: 'flex',
        alignItems: 'flex-end',
        gap: '4px',
        zIndex: 30,
        background: isDark ? 'rgba(11, 14, 20, 0.94)' : 'var(--bg-panel)',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
        borderBottom: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid var(--border-subtle)',
        scrollbarWidth: 'none',
        msOverflowStyle: 'none'
      }}
    >
      {tabs.map((tab) => {
        const isActive = tab.id === activeTabId;
        const isEditing = editingTabId === tab.id;

        return (
          <div
            key={tab.id}
            onClick={() => onSelectTab(tab.id)}
            onDoubleClick={(e) => handleStartRename(e, tab)}
            className={`group relative transition-colors duration-150 ${
              isDark
                ? !isActive
                  ? 'hover:bg-white/[0.04]'
                  : ''
                : !isActive
                ? 'hover:bg-[var(--bg-sunken)]'
                : ''
            }`}
            style={{
              height: '26px',
              padding: '0 8px 0 10px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
              maxWidth: '180px',
              minWidth: '96px',
              justifyContent: 'space-between',
              cursor: 'pointer',
              userSelect: 'none',
              borderRadius: '6px 6px 0 0',
              borderTop: isActive
                ? isDark
                  ? '1px solid rgba(255, 255, 255, 0.14)'
                  : '1px solid var(--border-strong)'
                : '1px solid transparent',
              borderLeft: isActive
                ? isDark
                  ? '1px solid rgba(255, 255, 255, 0.10)'
                  : '1px solid var(--border-subtle)'
                : '1px solid transparent',
              borderRight: isActive
                ? isDark
                  ? '1px solid rgba(255, 255, 255, 0.10)'
                  : '1px solid var(--border-subtle)'
                : '1px solid transparent',
              borderBottom: isActive
                ? isDark
                  ? '2px solid #3B82F6'
                  : '2px solid var(--accent)'
                : 'none',
              background: isActive
                ? isDark
                  ? 'rgba(22, 27, 38, 0.96)'
                  : 'var(--surface)'
                : 'transparent',
              boxShadow: isActive && !isDark ? 'var(--shadow-sm)' : 'none'
            }}
          >
            {/* Left Cluster: Status dot + Title */}
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              {isActive && (
                <span
                  className="shrink-0"
                  style={{
                    width: '5px',
                    height: '5px',
                    borderRadius: '50%',
                    backgroundColor: isDark ? '#60A5FA' : 'var(--accent)'
                  }}
                />
              )}

              {isEditing ? (
                <input
                  ref={inputRef}
                  type="text"
                  value={editingTitle}
                  onChange={(e) => setEditingTitle(e.target.value)}
                  onBlur={() => handleSaveRename(tab.id)}
                  onKeyDown={(e) => handleKeyDown(e, tab.id)}
                  onClick={(e) => e.stopPropagation()}
                  className={`text-[11px] font-semibold bg-transparent outline-none w-full border-b px-0.5 ${
                    isDark ? 'font-mono border-blue-400 text-white' : 'font-sans border-[var(--accent)] text-[var(--text-primary)]'
                  }`}
                  style={{
                    color: isDark ? '#F1F5F9' : 'var(--accent-text)',
                    lineHeight: '14px'
                  }}
                />
              ) : (
                <span
                  className={`text-[11px] truncate tracking-wide ${isDark ? 'font-mono' : 'font-sans'}`}
                  style={{
                    fontWeight: isActive ? 600 : 500,
                    color: isActive
                      ? isDark
                        ? '#F1F5F9'
                        : 'var(--text-primary)'
                      : isDark
                      ? '#94A3B8'
                      : 'var(--text-secondary)'
                  }}
                >
                  {tab.title}
                </span>
              )}
            </div>

            {/* Right: Close Button (Hidden if only 1 tab) */}
            {tabs.length > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onCloseTab(tab.id);
                }}
                className="shrink-0 flex items-center justify-center transition-colors rounded-[3px]"
                style={{
                  width: '14px',
                  height: '14px',
                  color: isDark ? '#64748B' : 'var(--text-tertiary)'
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = isDark ? 'rgba(244, 63, 94, 0.2)' : 'var(--sev-critical-bg)';
                  e.currentTarget.style.color = isDark ? '#F43F5E' : 'var(--sev-critical)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = 'transparent';
                  e.currentTarget.style.color = isDark ? '#64748B' : 'var(--text-tertiary)';
                }}
              >
                <X size={10} strokeWidth={2.5} />
              </button>
            )}
          </div>
        );
      })}

      {/* '+' New Tab Button */}
      <button
        type="button"
        onClick={onNewTab}
        title="New workspace tab"
        aria-label="New workspace tab"
        className="shrink-0 transition-colors cursor-pointer"
        style={{
          width: '22px',
          height: '22px',
          marginBottom: '2px',
          marginLeft: '2px',
          borderRadius: '5px',
          border: isDark ? '1px solid rgba(255, 255, 255, 0.10)' : '1px solid var(--border-subtle)',
          background: isDark ? 'rgba(255, 255, 255, 0.03)' : 'var(--surface)',
          color: isDark ? '#94A3B8' : 'var(--text-secondary)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center'
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.borderColor = isDark ? 'rgba(96, 165, 250, 0.45)' : 'var(--border-strong)';
          e.currentTarget.style.color = isDark ? '#F1F5F9' : 'var(--text-primary)';
          e.currentTarget.style.background = isDark ? 'rgba(59, 130, 246, 0.14)' : 'var(--bg-sunken)';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.borderColor = isDark ? 'rgba(255, 255, 255, 0.10)' : 'var(--border-subtle)';
          e.currentTarget.style.color = isDark ? '#94A3B8' : 'var(--text-secondary)';
          e.currentTarget.style.background = isDark ? 'rgba(255, 255, 255, 0.03)' : 'var(--surface)';
        }}
      >
        <Plus size={12} strokeWidth={2.2} />
      </button>
    </div>
  );
};
