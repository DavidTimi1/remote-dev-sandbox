import React, { useEffect } from 'react';
import IconButton from './IconButton';

interface QuickModalProps {
  open: boolean;
  onClose?: () => void;
  title?: string;
  icon?: string;
  widthClass?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export default function QuickModal({
  open,
  onClose,
  title,
  icon,
  widthClass = 'max-w-[540px]',
  children,
  footer,
}: QuickModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] px-4 bg-black/55"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${widthClass} bg-[var(--vscode-bg-elevated)] border border-[var(--vscode-border-widget)] rounded-[6px] shadow-[0_8px_32px_rgba(0,0,0,0.65)] overflow-hidden flex flex-col max-h-[78vh] text-[13px] text-[var(--vscode-fg)]`}
      >
        {title && (
          <div className="h-[35px] px-3 bg-[var(--vscode-bg-chrome)] border-b border-[var(--vscode-border)] flex items-center justify-between flex-shrink-0">
            <div className="flex items-center gap-2 font-medium text-[var(--vscode-fg-active)]">
              {icon && <i className={`codicon ${icon} text-[14px] text-[var(--vscode-accent)]`} />}
              <span>{title}</span>
            </div>
            <IconButton icon="codicon-close" title="Close (Esc)" onClick={onClose} />
          </div>
        )}
        <div className="flex-1 overflow-auto">{children}</div>
        {footer && (
          <div className="px-3 py-2 bg-[var(--vscode-bg-chrome)] border-t border-[var(--vscode-border)] flex items-center justify-between gap-2 flex-shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

