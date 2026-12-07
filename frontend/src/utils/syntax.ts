import Prism from 'prismjs';

import 'prismjs/components/prism-javascript';
import 'prismjs/components/prism-jsx';
import 'prismjs/components/prism-typescript';
import 'prismjs/components/prism-python';
import 'prismjs/components/prism-bash';
import 'prismjs/components/prism-json';
import 'prismjs/components/prism-markdown';
import 'prismjs/components/prism-css';

export function getLanguageFromPath(filePath?: string | null): string {
  if (!filePath) return 'javascript';
  const ext = filePath.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'py':
      return 'python';
    case 'js':
    case 'mjs':
      return 'javascript';
    case 'jsx':
      return 'jsx';
    case 'ts':
    case 'tsx':
      return 'typescript';
    case 'sh':
    case 'bash':
      return 'bash';
    case 'json':
      return 'json';
    case 'md':
      return 'markdown';
    case 'css':
      return 'css';
    case 'html':
      return 'html';
    default:
      return 'javascript';
  }
}

export function highlightCode(code: string, filePath?: string | null): string {
  if (!code) return '';
  const lang = getLanguageFromPath(filePath);
  const grammar = Prism.languages[lang] || Prism.languages.javascript;
  try {
    return Prism.highlight(code, grammar, lang);
  } catch (err) {
    console.warn('Prism highlight fallback:', err);
    return code;
  }
}

