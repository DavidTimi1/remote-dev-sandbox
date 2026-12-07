import React from 'react';
import { getFileIconMeta } from '../../utils/treeBuilder';

interface BreadcrumbsProps {
  filePath?: string | null;
}

export default function Breadcrumbs({ filePath }: BreadcrumbsProps) {
  if (!filePath) return null;
  const segments = filePath.split('/').filter(Boolean);
  const fileName = segments[segments.length - 1] || '';
  const iconMeta = getFileIconMeta(fileName);

  return (
    <div className="h-[22px] bg-[var(--vscode-bg-editor)] px-3 flex items-center gap-1 text-[12px] text-[var(--vscode-fg-subtle)] flex-shrink-0 select-none overflow-x-auto">
      {segments.map((seg, idx) => {
        const isLast = idx === segments.length - 1;
        return (
          <React.Fragment key={`${seg}-${idx}`}>
            {idx > 0 && (
              <i className="codicon codicon-chevron-right text-[12px] text-[var(--vscode-fg-muted)] flex-shrink-0" />
            )}
            <span
              className={`flex items-center gap-1 whitespace-nowrap ${
                isLast ? 'text-[var(--vscode-fg)]' : 'hover:text-[var(--vscode-fg)]'
              }`}
            >
              {isLast && (
                <i
                  className={`codicon ${iconMeta.icon} text-[13px]`}
                  style={{ color: iconMeta.color }}
                />
              )}
              {seg}
            </span>
          </React.Fragment>
        );
      })}
    </div>
  );
}

