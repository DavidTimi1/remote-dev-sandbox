import type { FileEntry, GitStatusCode, TreeNode } from '../types/ide';

interface MutableFolder {
  name: string;
  path: string;
  type: 'folder';
  childrenMap: Map<string, MutableFolder | TreeNode>;
  hasModifiedDescendant: boolean;
}

export function buildHierarchicalTree(files: FileEntry[] = []): TreeNode[] {
  const root: MutableFolder = {
    name: '',
    path: '',
    type: 'folder',
    childrenMap: new Map(),
    hasModifiedDescendant: false,
  };

  for (const file of files) {
    const parts = file.path.split('/').filter(Boolean);
    let current = root;

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const isFile = i === parts.length - 1;
      const nodePath = parts.slice(0, i + 1).join('/');

      if (!current.childrenMap.has(part)) {
        if (isFile) {
          current.childrenMap.set(part, {
            name: part,
            path: nodePath,
            type: 'file',
            size: file.size || 0,
            gitStatus: file.git_status || null,
          });
        } else {
          current.childrenMap.set(part, {
            name: part,
            path: nodePath,
            type: 'folder',
            childrenMap: new Map(),
            hasModifiedDescendant: false,
          });
        }
      }

      const next = current.childrenMap.get(part)!;
      if (!isFile && next.type === 'folder' && 'childrenMap' in next) {
        if (file.git_status) {
          next.hasModifiedDescendant = true;
        }
        current = next;
      }
    }
  }

  function finalize(node: MutableFolder | TreeNode): TreeNode {
    if (node.type === 'file') return node;
    const rawChildren = 'childrenMap' in node ? Array.from(node.childrenMap.values()) : node.children;
    const children = rawChildren.map(finalize);
    children.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    return {
      name: node.name,
      path: node.path,
      type: 'folder',
      hasModifiedDescendant: Boolean(node.hasModifiedDescendant),
      children,
    };
  }

  const finalized = finalize(root);
  return finalized.type === 'folder' ? finalized.children : [];
}

export function getFileIconMeta(fileName = ''): { icon: string; color: string } {
  const ext = fileName.split('.').pop()?.toLowerCase() || '';
  switch (ext) {
    case 'py':
      return { icon: 'codicon-symbol-method', color: '#4B8BBE' };
    case 'js':
    case 'mjs':
    case 'cjs':
      return { icon: 'codicon-file-code', color: '#F1E05A' };
    case 'jsx':
    case 'tsx':
      return { icon: 'codicon-file-code', color: '#61DAFB' };
    case 'ts':
      return { icon: 'codicon-file-code', color: '#3178C6' };
    case 'json':
      return { icon: 'codicon-json', color: '#CBCB41' };
    case 'css':
    case 'scss':
      return { icon: 'codicon-symbol-color', color: '#569CD6' };
    case 'html':
      return { icon: 'codicon-code', color: '#E34C26' };
    case 'md':
    case 'txt':
      return { icon: 'codicon-markdown', color: '#519ABA' };
    case 'sh':
    case 'bash':
      return { icon: 'codicon-terminal', color: '#89E051' };
    case 'yml':
    case 'yaml':
    case 'toml':
      return { icon: 'codicon-settings-gear', color: '#CB171E' };
    default:
      return { icon: 'codicon-file', color: '#9D9D9D' };
  }
}

export function getMonacoLanguage(filePath = ''): string {
  const ext = filePath.split('.').pop()?.toLowerCase() || '';
  switch (ext) {
    case 'py':
      return 'python';
    case 'js':
    case 'mjs':
    case 'jsx':
      return 'javascript';
    case 'ts':
    case 'tsx':
      return 'typescript';
    case 'json':
      return 'json';
    case 'css':
      return 'css';
    case 'scss':
      return 'scss';
    case 'html':
      return 'html';
    case 'md':
      return 'markdown';
    case 'sh':
    case 'bash':
      return 'shell';
    case 'yml':
    case 'yaml':
      return 'yaml';
    case 'sql':
      return 'sql';
    default:
      return 'plaintext';
  }
}

export function getGitStatusColor(status: GitStatusCode | undefined): string {
  switch (status) {
    case 'M':
      return 'var(--vscode-git-modified)';
    case 'A':
    case 'U':
    case 'R':
      return 'var(--vscode-git-untracked)';
    case 'D':
      return 'var(--vscode-git-deleted)';
    default:
      return 'var(--vscode-fg)';
  }
}

