import React, { useEffect } from 'react';
import IconButton from './IconButton';

/**
 * Reusable VS Code Quick-Pick / Dialog shell (#252526, 1px solid #454545, 5px radius).
 * Views pass only their body content and optional footer actions.
 */
export default function QuickModal({
  open,
  onClose,
  title,
  icon,
  variant = 'dialog', // 'quick-pick' | 'dialog'
  widthClass = 'max-w-[540px]',
  children,
  footer,
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const isQuickPick = variant === 'quick-pick';

  return (
    <div
      className={`fixed inset-0 z-50 flex items-start justify-center px-4 ${
        isQuickPick ? 'pt-[38px] bg-black/20' : 'pt-[10vh] bg-black/35'
      }`}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${widthClass} bg-[#252526] border border-[var(--vscode-border-widget)] rounded-[5px] ${
          isQuickPick
            ? 'shadow-[0_4px_16px_rgba(0,0,0,0.45)]'
            : 'shadow-[0_8px_28px_rgba(0,0,0,0.55)]'
        } overflow-hidden flex flex-col max-h-[78vh] text-[13px] text-[var(--vscode-fg)]`}
      >
        {title && (
          <div
            className={`${
              isQuickPick ? 'h-[30px]' : 'h-[32px]'
            } px-3 bg-[var(--vscode-bg-chrome)] border-b border-[var(--vscode-border)] flex items-center justify-between flex-shrink-0 select-none`}
          >
            <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--vscode-fg-active)]">
              {icon && (
                <i className={`codicon ${icon} text-[14px] text-[var(--vscode-accent)]`} />
              )}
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
