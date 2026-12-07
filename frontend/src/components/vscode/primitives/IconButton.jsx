import React from 'react';

/**
 * Crisp VS Code toolbar icon button (22x22 default, 4px radius, #2A2D2E hover).
 */
export default function IconButton({
  icon,
  title,
  onClick,
  active = false,
  disabled = false,
  size = 'sm', // 'sm' (22px) | 'md' (26px)
  className = '',
  children,
}) {
  const dim = size === 'md' ? 'h-[26px] min-w-[26px] px-1' : 'h-[22px] min-w-[22px] px-0.5';
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex items-center justify-center rounded-[4px] transition-colors select-none cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${dim} ${
        active
          ? 'bg-[var(--vscode-bg-hover)] text-[var(--vscode-fg-active)]'
          : 'text-[var(--vscode-fg)] hover:bg-[var(--vscode-bg-hover)] hover:text-[var(--vscode-fg-active)]'
      } ${className}`}
    >
      {icon && <i className={`codicon ${icon} text-[14px] leading-none`} />}
      {children}
    </button>
  );
}

