import React, { useMemo, useState } from 'react';
import IconButton from './primitives/IconButton';
import {
  buildHierarchicalTree,
  getFileIconMeta,
  getGitStatusColor,
} from '../../utils/treeBuilder';
import type { FileEntry, TreeNode as TreeNodeType } from '../../types/ide';

interface TreeNodeProps {
  node: TreeNodeType;
  depth: number;
  expanded: Record<string, boolean>;
  onToggleFolder: (path: string) => void;
  activePath?: string | null;
  onOpenFile: (path: string) => void;
}

function TreeNode({
  node,
  depth,
  expanded,
  onToggleFolder,
  activePath,
  onOpenFile,
}: TreeNodeProps) {
  const isFolder = node.type === 'folder';
  const isOpen = Boolean(expanded[node.path]);
  const isActive = !isFolder && activePath === node.path;
  const paddingLeft = 8 + depth * 12;

  if (node.type === 'folder') {
    return (
      <div>
        <div
          onClick={() => onToggleFolder(node.path)}
          style={{ paddingLeft }}
          className="h-[22px] pr-2 flex items-center gap-1 cursor-pointer hover:bg-[var(--vscode-bg-hover)] text-[13px] select-none relative group"
        >
          {depth > 0 && (
            <span
              style={{ left: 8 + (depth - 1) * 12 + 7 }}
              className="absolute top-0 bottom-0 w-[1px] bg-[var(--vscode-border-indent)] opacity-40"
            />
          )}
          <i
            className={`codicon ${
              isOpen ? 'codicon-chevron-down' : 'codicon-chevron-right'
            } text-[14px] text-[var(--vscode-fg)] flex-shrink-0`}
          />
          <span
            className="truncate"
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
            <TreeNode
              key={child.path}
              node={child}
              depth={depth + 1}
              expanded={expanded}
              onToggleFolder={onToggleFolder}
              activePath={activePath}
              onOpenFile={onOpenFile}
            />
          ))}
      </div>
    );
  }

  const iconMeta = getFileIconMeta(node.name);
  const nameColor = isActive ? '#ffffff' : getGitStatusColor(node.gitStatus);

  return (
    <div
      onClick={() => onOpenFile(node.path)}
      style={{ paddingLeft: paddingLeft + 14 }}
      className={`h-[22px] pr-2 flex items-center justify-between gap-1.5 cursor-pointer text-[13px] select-none relative ${
        isActive
          ? 'bg-[var(--vscode-bg-selection)] text-white outline outline-1 -outline-offset-1 outline-[var(--vscode-focus-border)]'
          : 'hover:bg-[var(--vscode-bg-hover)]'
      }`}
    >
      {depth > 0 && (
        <span
          style={{ left: 8 + (depth - 1) * 12 + 7 }}
          className="absolute top-0 bottom-0 w-[1px] bg-[var(--vscode-border-indent)] opacity-40"
        />
      )}
      <div className="flex items-center gap-1.5 min-w-0">
        <i
          className={`codicon ${iconMeta.icon} text-[14px] flex-shrink-0`}
          style={{ color: iconMeta.color }}
        />
        <span className="truncate" style={{ color: nameColor }}>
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

interface FileTreeProps {
  fileTree: FileEntry[];
  repoName?: string;
  activePath?: string | null;
  onOpenFile: (path: string) => void;
  onRefresh: () => void;
  onCreateFile?: (path: string, isDir: boolean) => Promise<void> | void;
}

export default function FileTree({
  fileTree = [],
  repoName = 'WORKSPACE',
  activePath,
  onOpenFile,
  onRefresh,
  onCreateFile,
}: FileTreeProps) {
  const tree = useMemo(() => buildHierarchicalTree(fileTree), [fileTree]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    frontend: true,
    backend: true,
    src: true,
  });
  const [creating, setCreating] = useState(false);
  const [newPath, setNewPath] = useState('');

  function toggleFolder(folderPath: string) {
    setExpanded((prev) => ({ ...prev, [folderPath]: !prev[folderPath] }));
  }

  async function submitNewFile(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const cleaned = newPath.trim();
    if (!cleaned) {
      setCreating(false);
      return;
    }
    await onCreateFile?.(cleaned, cleaned.endsWith('/'));
    setNewPath('');
    setCreating(false);
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="h-[35px] px-4 flex items-center justify-between flex-shrink-0 select-none">
        <span className="text-[11px] font-normal tracking-[0.04em] uppercase text-[var(--vscode-fg)]">
          Explorer
        </span>
      </div>

      <div className="h-[22px] px-1.5 bg-[var(--vscode-bg-chrome)] border-t border-[var(--vscode-border)] flex items-center justify-between flex-shrink-0 select-none">
        <div className="flex items-center gap-1 min-w-0">
          <i className="codicon codicon-chevron-down text-[14px] text-[var(--vscode-fg)]" />
          <span className="text-[11px] font-bold uppercase tracking-[0.03em] text-[var(--vscode-fg)] truncate">
            {repoName}
          </span>
        </div>
        <div className="flex items-center gap-0.5">
          {onCreateFile && (
            <IconButton
              icon="codicon-new-file"
              title="New File (end with / for folder)"
              onClick={() => setCreating((v) => !v)}
            />
          )}
          <IconButton icon="codicon-refresh" title="Refresh Explorer" onClick={onRefresh} />
          <IconButton icon="codicon-collapse-all" title="Collapse Folders" onClick={() => setExpanded({})} />
        </div>
      </div>

      {creating && (
        <form onSubmit={submitNewFile} className="px-2 py-1.5 border-b border-[var(--vscode-border)]">
          <input
            autoFocus
            type="text"
            value={newPath}
            onChange={(e) => setNewPath(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setCreating(false)}
            placeholder="path/to/file.py (or dir/)"
            className="w-full h-[24px] px-2 text-[12px] bg-[var(--vscode-bg-input)] border border-[var(--vscode-focus-border)] text-white outline-none rounded-[2px]"
          />
        </form>
      )}

      <div className="flex-1 overflow-y-auto py-0.5">
        {tree.map((node) => (
          <TreeNode
            key={node.path}
            node={node}
            depth={0}
            expanded={expanded}
            onToggleFolder={toggleFolder}
            activePath={activePath}
            onOpenFile={onOpenFile}
          />
        ))}
        {tree.length === 0 && (
          <div className="px-4 py-6 text-[12px] text-[var(--vscode-fg-muted)]">
            No files found in workspace.
          </div>
        )}
      </div>
    </div>
  );
}

