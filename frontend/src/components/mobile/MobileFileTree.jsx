import React, { useMemo, useState } from 'react';
import {
  buildHierarchicalTree,
  getFileIconMeta,
  getGitStatusColor,
} from '../../utils/treeBuilder';

const COLLAPSED_BY_DEFAULT_DIRS = new Set([
  'node_modules',
  'dist',
  'build',
  '.venv',
  'venv',
  '__pycache__',
  '.next',
  'coverage',
  '.git',
]);

// Smart mobile default: expand top 2 levels unless folder is noisy/git-ignored
function isDefaultExpanded(node, depth) {
  if (depth >= 2) return false;
  if (COLLAPSED_BY_DEFAULT_DIRS.has(node.name) || node.name.startsWith('.')) return false;
  return true;
}

function MobileTreeNode({ node, depth, toggleMap, onToggle, onOpenFile }) {
  const isFolder = node.type === 'folder';
  const isOpen =
    node.path in toggleMap ? toggleMap[node.path] : isDefaultExpanded(node, depth);
  const paddingLeft = 10 + depth * 14;

  if (isFolder) {
    return (
      <div>
        <div
          onClick={() => onToggle(node.path, !isOpen)}
          style={{ paddingLeft }}
          className="h-[30px] pr-3 flex items-center gap-1.5 cursor-pointer hover:bg-[var(--vscode-bg-hover)] text-[12.5px] select-none relative"
        >
          {depth > 0 && (
            <span
              style={{ left: 10 + (depth - 1) * 14 + 7 }}
              className="absolute top-0 bottom-0 w-[1px] bg-[var(--vscode-border-indent)] opacity-40"
            />
          )}
          <i
            className={`codicon ${
              isOpen ? 'codicon-chevron-down' : 'codicon-chevron-right'
            } text-[14px] text-[var(--vscode-fg-muted)] flex-shrink-0`}
          />
          <span
            className="truncate font-medium"
            style={{
              color: node.hasModifiedDescendant
                ? 'var(--vscode-git-modified)'
                : 'var(--vscode-fg)',
            }}
          >
            {node.name}
          </span>
        </div>
        {isOpen &&
          node.children.map((child) => (
            <MobileTreeNode
              key={child.path}
              node={child}
              depth={depth + 1}
              toggleMap={toggleMap}
              onToggle={onToggle}
              onOpenFile={onOpenFile}
            />
          ))}
      </div>
    );
  }

  const iconMeta = getFileIconMeta(node.name);
  return (
    <div
      onClick={() => onOpenFile(node.path)}
      style={{ paddingLeft: paddingLeft + 14 }}
      className="h-[30px] pr-3 flex items-center justify-between gap-2 cursor-pointer hover:bg-[var(--vscode-bg-hover)] text-[12.5px] select-none relative"
    >
      {depth > 0 && (
        <span
          style={{ left: 10 + (depth - 1) * 14 + 7 }}
          className="absolute top-0 bottom-0 w-[1px] bg-[var(--vscode-border-indent)] opacity-40"
        />
      )}
      <div className="flex items-center gap-1.5 min-w-0">
        <i
          className={`codicon ${iconMeta.icon} text-[14px] flex-shrink-0`}
          style={{ color: iconMeta.color }}
        />
        <span className="truncate" style={{ color: getGitStatusColor(node.gitStatus) }}>
          {node.name}
        </span>
      </div>
      {node.gitStatus && (
        <span
          className="text-[11px] font-semibold flex-shrink-0"
          style={{ color: getGitStatusColor(node.gitStatus) }}
        >
          {node.gitStatus}
        </span>
      )}
    </div>
  );
}

export default function MobileFileTree({ fileTree = [], searchQuery = '', onOpenFile }) {
  const tree = useMemo(() => buildHierarchicalTree(fileTree), [fileTree]);
  const [toggleMap, setToggleMap] = useState({});

  function handleToggle(path, nextOpen) {
    setToggleMap((prev) => ({ ...prev, [path]: nextOpen }));
  }

  // Flat filtered list when actively searching
  if (searchQuery.trim()) {
    const q = searchQuery.toLowerCase();
    const matches = fileTree.filter((f) => f.path.toLowerCase().includes(q));
    return (
      <div className="flex-1 overflow-y-auto py-1 font-mono text-[12px]">
        {matches.map((file) => {
          const iconMeta = getFileIconMeta(file.name);
          return (
            <div
              key={file.path}
              onClick={() => onOpenFile(file.path)}
              className="h-[32px] px-3 hover:bg-[var(--vscode-bg-hover)] cursor-pointer flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2 min-w-0">
                <i
                  className={`codicon ${iconMeta.icon} text-[14px] flex-shrink-0`}
                  style={{ color: iconMeta.color }}
                />
                <span className="truncate" style={{ color: getGitStatusColor(file.git_status) }}>
                  {file.path}
                </span>
              </div>
              {file.git_status && (
                <span
                  className="text-[11px] font-semibold flex-shrink-0"
                  style={{ color: getGitStatusColor(file.git_status) }}
                >
                  {file.git_status}
                </span>
              )}
            </div>
          );
        })}
        {matches.length === 0 && (
          <div className="text-center text-[var(--vscode-fg-muted)] py-8 text-[12px]">
            No matching files
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto py-1 font-mono">
      {tree.map((node) => (
        <MobileTreeNode
          key={node.path}
          node={node}
          depth={0}
          toggleMap={toggleMap}
          onToggle={handleToggle}
          onOpenFile={onOpenFile}
        />
      ))}
      {tree.length === 0 && (
        <div className="text-center text-[var(--vscode-fg-muted)] py-8 text-[12px]">
          No files in workspace
        </div>
      )}
    </div>
  );
}

