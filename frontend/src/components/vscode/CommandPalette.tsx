import React, { useMemo, useState } from 'react';
import { getFileIconMeta } from '../../utils/treeBuilder';
import type { FileEntry, PaletteCommand } from '../../types/ide';

interface CommandPaletteProps {
  open: boolean;
  initialMode?: 'files' | 'commands';
  onClose: () => void;
  fileTree: FileEntry[];
  onOpenFile: (path: string) => void;
  commands: PaletteCommand[];
}

interface PaletteItem {
  id: string;
  label: string;
  description?: string;
  icon?: string;
  shortcut?: string;
  kind: 'file' | 'command';
  action?: () => void;
}

function CommandPaletteInner({
  initialMode = 'files',
  onClose,
  fileTree = [],
  onOpenFile,
  commands = [],
}: Omit<CommandPaletteProps, 'open'>) {
  const [query, setQuery] = useState(initialMode === 'commands' ? '>' : '');
  const [selectedIdx, setSelectedIdx] = useState(0);

  const isCommandMode = query.startsWith('>');
  const cleanQuery = (isCommandMode ? query.slice(1) : query).trim().toLowerCase();

  const items: PaletteItem[] = useMemo(() => {
    if (isCommandMode) {
      return commands
        .filter((c) => c.label.toLowerCase().includes(cleanQuery))
        .map((c) => ({ ...c, kind: 'command' as const }));
    }
    return fileTree
      .filter((f) => f.path.toLowerCase().includes(cleanQuery))
      .slice(0, 40)
      .map((f) => ({
        id: f.path,
        label: f.name,
        description: f.path,
        kind: 'file' as const,
      }));
  }, [isCommandMode, cleanQuery, commands, fileTree]);

  const safeIdx = Math.min(selectedIdx, Math.max(0, items.length - 1));

  function runSelected(item?: PaletteItem) {
    if (!item) return;
    onClose();
    if (item.kind === 'file') {
      onOpenFile(item.id);
    } else {
      item.action?.();
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIdx((i) => Math.min(i + 1, Math.max(0, items.length - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      runSelected(items[safeIdx]);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[42px] px-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[600px] bg-[var(--vscode-bg-elevated)] border border-[var(--vscode-border-widget)] rounded-[6px] shadow-[0_8px_32px_rgba(0,0,0,0.7)] overflow-hidden"
      >
        <div className="p-2 border-b border-[var(--vscode-border)]">
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIdx(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Search files by name (type > for commands)"
            className="w-full h-[26px] px-2 text-[13px] bg-[var(--vscode-bg-input)] border border-[var(--vscode-focus-border)] text-white placeholder-[var(--vscode-fg-placeholder)] outline-none rounded-[2px]"
          />
        </div>

        <div className="max-h-[340px] overflow-y-auto py-1">
          {items.map((item, idx) => {
            const selected = idx === safeIdx;
            const iconMeta =
              item.kind === 'file'
                ? getFileIconMeta(item.label)
                : { icon: item.icon || 'codicon-symbol-event', color: '#CCCCCC' };

            return (
              <div
                key={item.id}
                onMouseEnter={() => setSelectedIdx(idx)}
                onClick={() => runSelected(item)}
                className={`h-[26px] px-3 flex items-center justify-between gap-3 text-[13px] cursor-pointer ${
                  selected
                    ? 'bg-[var(--vscode-bg-selection)] text-white'
                    : 'text-[var(--vscode-fg)] hover:bg-[var(--vscode-bg-hover)]'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <i
                    className={`codicon ${iconMeta.icon} text-[14px] flex-shrink-0`}
                    style={{ color: selected ? '#ffffff' : iconMeta.color }}
                  />
                  <span className="truncate">{item.label}</span>
                  {item.description && (
                    <span className="text-[11px] text-[var(--vscode-fg-muted)] truncate">
                      {item.description}
                    </span>
                  )}
                </div>
                {item.shortcut && (
                  <span className="text-[11px] font-mono text-[var(--vscode-fg-muted)] flex-shrink-0">
                    {item.shortcut}
                  </span>
                )}
              </div>
            );
          })}

          {items.length === 0 && (
            <div className="px-4 py-4 text-[12px] text-[var(--vscode-fg-muted)] text-center">
              No matching results
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function CommandPalette({ open, initialMode = 'files', ...rest }: CommandPaletteProps) {
  if (!open) return null;
  return <CommandPaletteInner key={initialMode} initialMode={initialMode} {...rest} />;
}

