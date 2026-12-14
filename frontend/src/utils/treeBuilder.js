/**
 * Converts a flat sorted file list [{ path, name, size, git_status }]
 * into a hierarchical folder/file tree matching VS Code Explorer sorting
 * (folders first alphabetically, then files alphabetically).
 */

export function buildHierarchicalTree(files = []) {
  const root = { name: '', path: '', type: 'folder', childrenMap: new Map() };

  for (const file of files) {
    const parts = file.path.split('/').filter(Boolean);
    let current = root;

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const isFile = i === parts.length - 1;
      const nodePath = parts.slice(0, i + 1).join('/');

      if (!current.childrenMap.has(part)) {
        current.childrenMap.set(
          part,
          isFile
            ? {
                name: part,
                path: nodePath,
                type: 'file',
                size: file.size || 0,
                gitStatus: file.git_status || null,
                ignored: Boolean(file.ignored),
              }
            : {
                name: part,
                path: nodePath,
                type: 'folder',
                childrenMap: new Map(),
                hasModifiedDescendant: false,
              }
        );
      }

      const next = current.childrenMap.get(part);
      if (!isFile && file.git_status) {
        next.hasModifiedDescendant = true;
      }
      current = next;
    }
  }

  function finalize(node) {
    if (node.type === 'file') return node;
    const children = Array.from(node.childrenMap.values()).map(finalize);
    children.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    const isIgnored = children.length > 0 && children.every((c) => c.ignored);
    return {
      name: node.name,
      path: node.path,
      type: 'folder',
      hasModifiedDescendant: Boolean(node.hasModifiedDescendant),
      ignored: isIgnored,
      children,
    };
  }

  return finalize(root).children;
}

export function getFileIconMeta(fileName = '') {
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

export function getMonacoLanguage(filePath = '') {
  const ext = filePath.split('.').pop()?.toLowerCase() || '';
  switch (ext) {
    case 'py': return 'python';
    case 'js':
    case 'mjs':
    case 'jsx': return 'javascript';
    case 'ts':
    case 'tsx': return 'typescript';
    case 'json': return 'json';
    case 'css': return 'css';
    case 'scss': return 'scss';
    case 'html': return 'html';
    case 'md': return 'markdown';
    case 'sh':
    case 'bash': return 'shell';
    case 'yml':
    case 'yaml': return 'yaml';
    case 'sql': return 'sql';
    default: return 'plaintext';
  }
}

export function getGitStatusColor(status) {
  switch (status) {
    case 'M': return 'var(--vscode-git-modified)';
    case 'A':
    case 'U':
    case 'R': return 'var(--vscode-git-untracked)';
    case 'D': return 'var(--vscode-git-deleted)';
    default: return 'var(--vscode-fg)';
  }
}

